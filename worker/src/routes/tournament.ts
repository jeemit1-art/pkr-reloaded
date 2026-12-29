import {financialBatch,financialWrite} from '../financial-audit';
import {reviewedOfflineClock,offlineClockSQL,offlineClockBindings,offlineClockAuditSQL} from '../offline-clock';
import {requiredRouteParam} from '../route-params';
import { Hono } from 'hono';
import { Env } from '../types';
import { authMiddleware, requireEventRole, generateId, getPlanStatus } from '../middleware';
import {calculateTournamentPayouts,TournamentPayoutError} from '../tournament-payouts';

const tournament = new Hono<{ Bindings: Env }>();

async function checkProHost(c:any, eventId:string):Promise<boolean>{
  const group=await c.env.DB.prepare('SELECT host_id FROM events WHERE id=?')
    .bind(eventId).first() as {host_id:string}|null;
  if(!group?.host_id)return false;
  const status=await getPlanStatus(c.env.DB,group.host_id);
  return status.is_active&&(status.plan==='pro'||status.plan==='lifetime');
}

async function getGameAndVerify(c: any, gameId: string) {
  const game = await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first();
  if (!game) return null;
  if (!await requireEventRole(c, game.event_id, 'cohost')) return null;
  return game;
}

tournament.get('/games/:id/tournament', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({ error: 'Not found' }, 404);
  if (!await requireEventRole(c, game.event_id, 'member')) return c.json({ error: 'Forbidden' }, 403);
  const state   = await c.env.DB.prepare('SELECT * FROM tournament_state WHERE game_id=?').bind(gameId).first<any>();
  const levels  = await c.env.DB.prepare('SELECT * FROM tournament_levels WHERE game_id=? ORDER BY level_num ASC').bind(gameId).all<any>();
  const rebuys  = await c.env.DB.prepare('SELECT * FROM tournament_rebuys WHERE game_id=? ORDER BY created_at DESC').bind(gameId).all<any>();
  const eliminations=await c.env.DB.prepare('SELECT * FROM tournament_eliminations WHERE game_id=? ORDER BY finishing_position DESC').bind(gameId).all<any>();
  let pool:number|null=null,payouts:any[]=[];
  let errorMessage:string|null=null;
  if(state){
    const registered=await c.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM game_players WHERE game_id=? AND buy_ins>0'
    ).bind(gameId).first<{cnt:number}>();
    try{
      const prize=calculateTournamentPayouts(
        registered?.cnt||0,state.buy_in_amount||0,
        rebuys.results.map((r:any)=>r.amount_paid),
        JSON.parse(state.payout_structure||'[]'),
      );
      pool=prize.prize_pool_cents;
      payouts=prize.payouts;
    }catch(error){
      errorMessage=error instanceof TournamentPayoutError?
        error.message:'Payout configuration needs review.';
    }
  }
  const registration=c.env.PKR_TOURNAMENT_LATE_POLICY_V1==='1'?await c.env.DB.prepare('SELECT cutoff_level FROM tournament_registration_policy WHERE game_id=?').bind(gameId).first<{cutoff_level:number}>():null;
  return c.json({
    ...(c.env.PKR_TOURNAMENT_LATE_POLICY_V1==='1'?{late_registration_cutoff:registration?.cutoff_level??1}:{}),state:state||null,levels:levels.results,rebuys:rebuys.results,
    eliminations:eliminations.results,
    prize_pool_cents:pool,payouts,payout_error:errorMessage,
  });
});

tournament.get('/games/:id/tournament/registration-policy',authMiddleware,async c=>{
 const gameId=requiredRouteParam(c.req.param('id')),game=await getGameAndVerify(c,gameId);
 if(!game)return c.json({error:'Forbidden'},403);
 if(c.env.PKR_TOURNAMENT_LATE_POLICY_V1!=='1')return c.json({enabled:false,cutoff:1,editable:false,max_level:0});
 const row=await c.env.DB.prepare('SELECT t.status,COALESCE(p.cutoff_level,1) AS cutoff,(SELECT COALESCE(MAX(level_num),0) FROM tournament_levels WHERE game_id=t.game_id) AS max_level FROM tournament_state t LEFT JOIN tournament_registration_policy p ON p.game_id=t.game_id WHERE t.game_id=?').bind(gameId).first<{status:string;cutoff:number;max_level:number}>();
 return c.json({enabled:true,cutoff:row?.cutoff??1,editable:row?.status==='setup',max_level:row?.max_level??0});
});
tournament.post('/games/:id/tournament/registration-policy',authMiddleware,async c=>{
 const gameId=requiredRouteParam(c.req.param('id')),game=await getGameAndVerify(c,gameId);
 if(!game)return c.json({error:'Forbidden'},403);
 if(c.env.PKR_TOURNAMENT_LATE_POLICY_V1!=='1'||c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1')return c.json({error:'Registration settings are not enabled'},503);
 const raw=await c.req.json().catch(()=>null),cutoff=raw?.cutoff;
 if(!Number.isSafeInteger(cutoff)||cutoff<0||cutoff>100)return c.json({error:'Select a configured playing stage or 0.'},400);
 try{
  const result=await financialBatch(c,gameId,'tournament_registration_policy',[
   c.env.DB.prepare(`INSERT INTO tournament_registration_policy(game_id,cutoff_level,updated_by) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM tournament_state WHERE game_id=? AND status='setup') AND (?=0 OR EXISTS(SELECT 1 FROM tournament_levels WHERE game_id=? AND level_num=? AND is_break=0)) ON CONFLICT(game_id) DO UPDATE SET cutoff_level=excluded.cutoff_level,updated_by=excluded.updated_by,updated_at=unixepoch()`).bind(gameId,cutoff,c.get('userId'),gameId,cutoff,gameId,cutoff),
   c.env.DB.prepare(`INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,new_json) SELECT game_id,'tournament_registration_policy',game_id,CASE WHEN changes()=1 THEN 'update' ELSE 'conflict' END,actor_id,action,request_id,? FROM pkr_financial_write_context WHERE game_id=?`).bind(JSON.stringify({cutoff}),gameId)
  ]);
  if(result[0]?.meta?.changes!==1)throw Error('Not confirmed');
  return c.json({ok:true,cutoff});
 }catch{return c.json({error:'The tournament has started or the chosen playing stage is unavailable.'},409);}
});
tournament.post('/games/:id/tournament/setup', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(!await checkProHost(c,game.event_id))
    return c.json({error:'An active Pro subscription is required for new tournament sessions.',
      code:'UPGRADE_REQUIRED',feature:'tournament'},402);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const current=await c.env.DB.prepare(
    'SELECT status FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<{status:string}>();
  if(current&&current.status!=='setup')
    return c.json({error:'Cannot reconfigure a tournament already in progress.',
      code:'TOURNAMENT_STATE_CONFLICT'},409);
  const input=await c.req.json().catch(()=>null) as any;
  const starting=input?.starting_chips??10000;
  const fee=input?.buy_in_amount??0;
  const rebuyLevels=input?.rebuy_levels??4;
  const addonChips=input?.addon_chips??0;
  const levels=input?.levels;
  const payouts=input?.payout_structure??[
    {place:1,pct:50},{place:2,pct:30},{place:3,pct:20},
  ];
  if(!Number.isSafeInteger(starting)||starting<=0||
     !Number.isSafeInteger(fee)||fee<0||
     !Number.isSafeInteger(rebuyLevels)||rebuyLevels<1||
     !Number.isSafeInteger(addonChips)||addonChips<0||
     !Array.isArray(levels)||levels.length<1||levels.length>100||
     !Array.isArray(payouts)||payouts.length<1||payouts.length>20)
    return c.json({error:'Invalid tournament setup values'},400);
  if(input?.addon_allowed&&addonChips<=0)
    return c.json({error:'Configured add-ons require a positive chip amount'},400);
  if(payouts.some((row:any,i:number)=>
       !row||row.place!==i+1||typeof row.pct!=='number'||
       !Number.isFinite(row.pct)||row.pct<=0||row.pct>100||
       Math.abs(row.pct*100-Math.round(row.pct*100))>1e-7)||
     payouts.reduce((a:number,b:any)=>a+Math.round(b.pct*100),0)!==10000)
    return c.json({error:'Payout places must be ordered and total exactly 100%'},400);
  for(let i=0;i<levels.length;i++){
    const lv=levels[i],breakLevel=!!lv?.is_break;
    if(!lv||lv.level_num!==i+1||
       !Number.isSafeInteger(lv.duration_secs)||lv.duration_secs<30||lv.duration_secs>7200||
       !Number.isSafeInteger(lv.small_blind)||lv.small_blind<0||
       !Number.isSafeInteger(lv.big_blind)||lv.big_blind<0||
       !Number.isSafeInteger(lv.ante??0)||lv.ante<0||
       (!breakLevel&&(lv.small_blind<1||lv.big_blind<=lv.small_blind)))
      return c.json({error:'Blind levels must be consecutive with valid stacks and durations'},400);
  }
  const statements=[
    c.env.DB.prepare(`
      INSERT INTO tournament_state
      (game_id,status,current_level,starting_chips,buy_in_amount,rebuy_allowed,
       rebuy_levels,addon_allowed,addon_chips,payout_structure,total_chips_in_play)
      VALUES (?,?,?,?,?,?,?,?,?,?,0)
      ON CONFLICT(game_id) DO UPDATE SET
        status='setup',current_level=1,starting_chips=excluded.starting_chips,
        buy_in_amount=excluded.buy_in_amount,rebuy_allowed=excluded.rebuy_allowed,
        rebuy_levels=excluded.rebuy_levels,addon_allowed=excluded.addon_allowed,
        addon_chips=excluded.addon_chips,payout_structure=excluded.payout_structure
      WHERE tournament_state.status='setup'
    `).bind(gameId,'setup',1,starting,fee,input?.rebuy_allowed?1:0,
       rebuyLevels,input?.addon_allowed?1:0,addonChips,JSON.stringify(payouts)),
    c.env.DB.prepare(`
      DELETE FROM tournament_levels WHERE game_id=?
      AND EXISTS (SELECT 1 FROM tournament_state WHERE game_id=? AND status='setup')
    `).bind(gameId,gameId),
  ];
  for(const lv of levels){
    statements.push(c.env.DB.prepare(`
      INSERT INTO tournament_levels
      (id,game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break)
      SELECT ?,?,?,?,?,?,?,?
      WHERE EXISTS (SELECT 1 FROM tournament_state WHERE game_id=? AND status='setup')
    `).bind(generateId(),gameId,lv.level_num,lv.small_blind,lv.big_blind,
      lv.ante??0,lv.duration_secs,lv.is_break?1:0,gameId));
  }
  const result=await financialBatch(c,gameId,'tournament_setup',statements);
  if(!result[0]?.meta?.changes)return c.json({
    error:'Another host changed the tournament while it was being configured.',
    code:'TOURNAMENT_STATE_CONFLICT',
  },409);
  return c.json({ok:true,levels:levels.length});
});

tournament.post('/games/:id/tournament/start', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(!await checkProHost(c,game.event_id))
    return c.json({error:'An active Pro subscription is required to start tournaments.',
      code:'UPGRADE_REQUIRED',feature:'tournament'},402);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const state=await c.env.DB.prepare(
    'SELECT * FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<any>();
  if(!state)return c.json({error:'Tournament not set up'},400);
  if(state.status!=='setup')return c.json({
    error:'Tournament has already started or is no longer in setup.',
    code:'TOURNAMENT_STATE_CONFLICT',
  },409);
  const level=await c.env.DB.prepare(
    'SELECT * FROM tournament_levels WHERE game_id=? AND level_num=1'
  ).bind(gameId).first<any>();
  if(!level)return c.json({error:'Configure at least one initial level'},400);
  const playerCount=await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM game_players WHERE game_id=? AND buy_ins>0'
  ).bind(gameId).first<{cnt:number}>();
  const count=playerCount?.cnt||0;
  const chips=count*state.starting_chips;
  if(!Number.isSafeInteger(count)||count<2||
     !Number.isSafeInteger(chips)||chips<=0)
    return c.json({error:'At least two registered players and valid chip totals are required.'},400);
  const now=Math.floor(Date.now()/1000);
  const result=await c.env.DB.prepare(
    "UPDATE tournament_state SET status='running',started_at=?,level_started_at=?,current_level=1,total_chips_in_play=? WHERE game_id=? AND status='setup'"
  ).bind(now,now,chips,gameId).run();
  if(!result.meta.changes)return c.json({
    error:'Another host started the tournament first.',code:'TOURNAMENT_STATE_CONFLICT',
  },409);
  return c.json({ok:true,level,total_chips_in_play:chips,level_started_at:now});
});

tournament.post('/games/:id/tournament/next-level', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const state=await c.env.DB.prepare(
    'SELECT * FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<any>();
  if(!state||state.status!=='running')
    return c.json({error:'Tournament is not running'},409);
  const expected=await c.req.json().catch(()=>null) as {expected_status?:unknown;expected_level?:unknown;expected_started_at?:unknown}|null;
  if(expected&&(expected.expected_status!==undefined||expected.expected_level!==undefined||expected.expected_started_at!==undefined)&&
     (expected.expected_status!==state.status||expected.expected_level!==state.current_level||expected.expected_started_at!==(state.level_started_at??null)))
    return c.json({error:'Tournament clock changed. Refresh before acting.',code:'TOURNAMENT_STATE_CONFLICT'},409);
  const nextLevel=state.current_level+1;
  const level=await c.env.DB.prepare(
    'SELECT * FROM tournament_levels WHERE game_id=? AND level_num=?'
  ).bind(gameId,nextLevel).first<any>();
  if(!level)return c.json({error:'No more levels'},400);
  const now=Math.floor(Date.now()/1000);
  const result=await c.env.DB.prepare(
    "UPDATE tournament_state SET current_level=?,level_started_at=? "+
    "WHERE game_id=? AND status='running' AND current_level=? AND level_started_at IS ?"
  ).bind(nextLevel,now,gameId,state.current_level,state.level_started_at).run();
  if(!result.meta.changes)return c.json({
    error:'Another host has already changed the tournament level.',
    code:'TOURNAMENT_STATE_CONFLICT',
  },409);
  return c.json({ok:true,level,current_level:nextLevel,level_started_at:now});
});

/** Server-authoritative, idempotent automatic advance for an open host panel.
 * An expired local browser timer alone can never skip a level.
 */
tournament.post('/games/:id/tournament/advance-due',authMiddleware,async(c)=>{
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const state=await c.env.DB.prepare(
    'SELECT status,current_level,level_started_at FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<{status:string;current_level:number;level_started_at:number|null}>();
  if(!state||state.status!=='running')
    return c.json({ok:true,advanced:false,reason:'not-running'});
  const current=await c.env.DB.prepare(
    'SELECT duration_secs FROM tournament_levels WHERE game_id=? AND level_num=?'
  ).bind(gameId,state.current_level).first<{duration_secs:number}>();
  const startedAt=state.level_started_at;
  if(!current||typeof startedAt!=='number'||!Number.isSafeInteger(startedAt))
    return c.json({error:'Current blind stage is missing'},409);
  const now=Math.floor(Date.now()/1000);
  if(now<startedAt+current.duration_secs)
    return c.json({ok:true,advanced:false,seconds_remaining:startedAt+current.duration_secs-now});
  const next=await c.env.DB.prepare(
    'SELECT * FROM tournament_levels WHERE game_id=? AND level_num=?'
  ).bind(gameId,state.current_level+1).first<any>();
  if(!next)return c.json({ok:true,advanced:false,structure_complete:true});
  const result=await c.env.DB.prepare(
    "UPDATE tournament_state SET current_level=?,level_started_at=? WHERE game_id=? AND status='running' AND current_level=? AND level_started_at=?"
  ).bind(next.level_num,now,gameId,state.current_level,startedAt).run();
  return c.json({ok:true,advanced:!!result.meta.changes,
    current_level:result.meta.changes?next.level_num:state.current_level,
    level_started_at:result.meta.changes?now:startedAt,
    level:result.meta.changes?next:null});
});

// Record only an explicitly reviewed, paused local clock. No financial
// entries or payouts are changed and no client timestamp is used as server time.
tournament.put('/games/:id/tournament/clock-reconcile',authMiddleware,async c=>{
 const gameId=requiredRouteParam(c.req.param('id'));
 if(c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1'||c.env.PKR_SETTLEMENT_V2!=='1'||c.env.PKR_HISTORICAL_IMPORT_V1!=='1')
  return c.json({error:'Reviewed offline clock reconciliation is not enabled.'},503);
 const game=await getGameAndVerify(c,gameId);
 if(!game)return c.json({error:'Forbidden'},403);
 if(game.status!=='active')return c.json({error:'Tournament no longer active.'},409);
 const now=Math.floor(Date.now()/1000);
 let body:ReturnType<typeof reviewedOfflineClock>;
 try{body=reviewedOfflineClock(await c.req.json(),now)}catch(e){return c.json({error:e instanceof Error?e.message:'Invalid reviewed clock.'},422);}
 const [level,elapsed]=body.desired,started=now-elapsed;
 const old=JSON.stringify({status:body.base[0],current_level:body.base[1],level_started_at:body.base[2],paused_elapsed:body.base[3]});
 const next=JSON.stringify({status:'paused',current_level:level,level_started_at:started,paused_elapsed:elapsed});
 try{
  const result=await financialBatch(c,gameId,'native_offline_clock_sync',[
   c.env.DB.prepare(offlineClockSQL).bind(...offlineClockBindings(gameId,body,now)),
   c.env.DB.prepare(offlineClockAuditSQL).bind(old,next,gameId)
  ]);
  if(result[0]?.meta?.changes!==1||result[1]?.meta?.changes!==1)throw Error('Clock write not confirmed');
 }catch{
  return c.json({error:'Clock, entries, seats or blind structure changed. Reconcile manually; no update was confirmed.',code:'TOURNAMENT_STATE_CONFLICT'},409);
 }
 c.header('Cache-Control','private, no-store');
 return c.json({ok:true,current_level:level,paused_elapsed:elapsed,level_started_at:started});
});

tournament.post('/games/:id/tournament/pause', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const state=await c.env.DB.prepare(
    'SELECT * FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<any>();
  if(!state)return c.json({error:'Tournament not found'},404);
  const expected=await c.req.json().catch(()=>null) as {expected_status?:unknown;expected_level?:unknown;expected_started_at?:unknown}|null;
  if(expected&&(expected.expected_status!==undefined||expected.expected_level!==undefined||expected.expected_started_at!==undefined)&&
     (expected.expected_status!==state.status||expected.expected_level!==state.current_level||expected.expected_started_at!==(state.level_started_at??null)))
    return c.json({error:'Tournament clock changed. Refresh before acting.',code:'TOURNAMENT_STATE_CONFLICT'},409);
  const now=Math.floor(Date.now()/1000);
  if(state.status==='running'){
    // Never trust client-supplied elapsed time: use the Worker clock.
    const elapsed=Math.max(0,Math.min(86400,now-(state.level_started_at||now)));
    const result=await c.env.DB.prepare(
      "UPDATE tournament_state SET status='paused',paused_elapsed=? "+
      "WHERE game_id=? AND status='running' AND current_level=? AND level_started_at IS ?"
    ).bind(elapsed,gameId,state.current_level,state.level_started_at).run();
    if(!result.meta.changes)return c.json({
      error:'Tournament clock changed on another device.',code:'TOURNAMENT_STATE_CONFLICT',
    },409);
    return c.json({ok:true,status:'paused',paused_elapsed:elapsed});
  }
  if(state.status==='paused'){
    const newStart=now-Math.max(0,state.paused_elapsed||0);
    const result=await c.env.DB.prepare(
      "UPDATE tournament_state SET status='running',level_started_at=?,paused_elapsed=0 "+
      "WHERE game_id=? AND status='paused' AND current_level=?"
    ).bind(newStart,gameId,state.current_level).run();
    if(!result.meta.changes)return c.json({
      error:'Tournament clock changed on another device.',code:'TOURNAMENT_STATE_CONFLICT',
    },409);
    return c.json({ok:true,status:'running',level_started_at:newStart});
  }
  return c.json({error:'Tournament has not started'},409);
});

// The client's durable idempotency key prevents charging a player twice
// after an HTTP timeout or a simultaneous double-click. A D1 transaction
// credits chips only once, and inserts the receipt only if the credit occurred.
tournament.post('/games/:id/tournament/rebuy', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed',code:'TOURNAMENT_CLOSED'},409);
  const body=await c.req.json().catch(()=>null) as {
    idempotency_key?:unknown;player_name?:unknown;type?:unknown;
    chips?:unknown;amount_paid?:unknown
  }|null;
  const key=typeof body?.idempotency_key==='string'?body.idempotency_key.trim():'';
  if(!/^[A-Za-z0-9_-]{12,128}$/.test(key))
    return c.json({error:'A persistent rebuy request ID is required.',
      code:'PRECONDITION_REQUIRED'},428);
  const name=typeof body?.player_name==='string'?body.player_name.trim():'';
  const kind=body?.type==='addon'?'addon':body?.type==='rebuy'?'rebuy':'';
  const state=await c.env.DB.prepare(
    'SELECT * FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<any>();
  if(!state)return c.json({error:'Tournament not set up'},400);
  const expected=kind==='addon'?state.addon_chips:state.starting_chips;
  const chips=body?.chips===undefined?expected:body.chips;
  const cost=body?.amount_paid===undefined?state.buy_in_amount:body.amount_paid;
  if(!name||name.length>120||!kind||!Number.isSafeInteger(chips)||
     Number(chips)<=0||chips!==expected||
     !Number.isSafeInteger(cost)||Number(cost)<0)
    return c.json({error:'Invalid player, chips or payment.'},400);
  const existing=await c.env.DB.prepare(
    'SELECT * FROM tournament_rebuys WHERE id=?'
  ).bind(key).first<any>();
  const matches=(row:any)=>row&&row.game_id===gameId&&
    row.player_name===name&&row.type===kind&&
    row.chips===chips&&row.amount_paid===cost;
  if(existing){
    if(matches(existing))return c.json({ok:true,already_applied:true});
    return c.json({error:'Request ID belongs to a different transaction.',
      code:'REBUY_CONFLICT'},409);
  }
  const player=await c.env.DB.prepare(
    'SELECT user_id FROM game_players WHERE game_id=? AND display_name=? AND buy_ins>0'
  ).bind(gameId,name).first<{user_id:string}>();
  if(!player)return c.json({error:'Player has no recorded tournament buy-in.'},409);
  const blocked=await c.env.DB.prepare('SELECT 1 AS blocked WHERE EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id)) OR EXISTS(SELECT 1 FROM tournament_eliminations WHERE game_id=? AND player_name=?)').bind(gameId,gameId,name).first();
  if(blocked)return c.json({error:'Resolve the open hand and review eliminated players before recording additional entries.',code:'TOURNAMENT_BOUNDARY_REQUIRED'},409);
  if(state.status!=='running'||
     (kind==='rebuy'&&(!state.rebuy_allowed||state.current_level>state.rebuy_levels))||
     (kind==='addon'&&!state.addon_allowed))
    return c.json({error:'Rebuy or add-on is not allowed at this level.',
      code:'REBUY_NOT_ALLOWED'},409);
  const now=Math.floor(Date.now()/1000);
  const result=await financialBatch(c,gameId,'tournament_rebuy',[
    c.env.DB.prepare(`
      UPDATE tournament_state SET total_chips_in_play=total_chips_in_play+?
      WHERE game_id=? AND status='running'
      AND ((?='rebuy' AND rebuy_allowed=1 AND current_level<=rebuy_levels)
        OR (?='addon' AND addon_allowed=1))
      AND total_chips_in_play<=?
      AND NOT EXISTS (SELECT 1 FROM tournament_rebuys WHERE id=?)
      AND EXISTS(SELECT 1 FROM games g WHERE g.id=tournament_state.game_id AND g.status='active')
      AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=tournament_state.game_id AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
      AND (SELECT COUNT(*) FROM game_players p WHERE p.game_id=tournament_state.game_id AND p.display_name=? AND p.buy_ins>0 AND p.seat_number IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=p.game_id AND te.player_name=p.display_name))=1
    `).bind(chips,gameId,kind,kind,Number.MAX_SAFE_INTEGER-Number(chips),key,name),
    c.env.DB.prepare(`
      INSERT INTO tournament_rebuys(id,game_id,player_name,type,chips,amount_paid,created_at)
      SELECT ?,?,?,?,?,?,? WHERE changes()=1
    `).bind(key,gameId,name,kind,chips,cost,now),
  ]);
  if(!result[0]?.meta?.changes||!result[1]?.meta?.changes){
    const latest=await c.env.DB.prepare(
      'SELECT * FROM tournament_rebuys WHERE id=?'
    ).bind(key).first<any>();
    if(matches(latest))return c.json({ok:true,already_applied:true});
    return c.json({error:'Rebuy changed before recording. Reload the tournament.',
      code:'REBUY_CONFLICT'},409);
  }
  return c.json({ok:true,request_id:key,chips});
});

tournament.post('/games/:id/tournament/eliminate', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await getGameAndVerify(c,gameId);
  if(!game)return c.json({error:'Forbidden'},403);
  if(game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Game is closed'},409);
  const input=await c.req.json().catch(()=>null) as {player_name?:unknown}|null;
  const playerName=typeof input?.player_name==='string'?input.player_name.trim():'';
  if(!playerName||playerName.length>120)
    return c.json({error:'Valid player name required'},400);
  const state=await c.env.DB.prepare(
    'SELECT status FROM tournament_state WHERE game_id=?'
  ).bind(gameId).first<{status:string}>();
  if(!state||!['running','paused'].includes(state.status))
    return c.json({error:'Tournament must be in progress to eliminate a player.'},409);
  const player=await c.env.DB.prepare(
    'SELECT user_id FROM game_players WHERE game_id=? AND display_name=? AND buy_ins>0'
  ).bind(gameId,playerName).first<{user_id:string}>();
  if(!player)return c.json({error:'Registered player not found'},404);
  const previous=await c.env.DB.prepare(
    'SELECT finishing_position FROM tournament_eliminations WHERE game_id=? AND player_name=?'
  ).bind(gameId,playerName).first<{finishing_position:number}>();
  if(previous)return c.json({ok:true,already_applied:true,finishing_position:previous.finishing_position});
  if(await c.env.DB.prepare('SELECT id FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id) LIMIT 1').bind(gameId).first())return c.json({error:'Resolve the current hand before recording an elimination.',code:'TOURNAMENT_BOUNDARY_REQUIRED'},409);
  const now=Math.floor(Date.now()/1000);
  // All position counts live IN THIS INSERT; two hosts cannot assign the same
  // place based on a stale browser count. The unique player constraint prevents
  // duplicate eliminations even if the browser retries.
  const written=await financialWrite(c,gameId,'tournament_elimination',c.env.DB.prepare(`
    INSERT INTO tournament_eliminations
      (id,game_id,player_name,finishing_position,eliminated_at)
    SELECT ?,?,?,(
      (SELECT COUNT(*) FROM game_players WHERE game_id=? AND buy_ins>0)
      -(SELECT COUNT(*) FROM tournament_eliminations WHERE game_id=?)
    ),?
    WHERE (SELECT COUNT(*) FROM game_players WHERE game_id=? AND buy_ins>0)
       -(SELECT COUNT(*) FROM tournament_eliminations WHERE game_id=?)>1
    AND NOT EXISTS (SELECT 1 FROM tournament_eliminations
      WHERE game_id=? AND player_name=?)
    AND EXISTS (SELECT 1 FROM tournament_state
      WHERE game_id=? AND status IN ('running','paused'))
    AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active')
    AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
    AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND display_name=? AND buy_ins>0 AND seat_number IS NOT NULL)=1
    ON CONFLICT(game_id,player_name) DO NOTHING
  `).bind(generateId(),gameId,playerName,gameId,gameId,now,
    gameId,gameId,gameId,playerName,gameId,gameId,gameId,gameId,playerName),2);
  const recorded=await c.env.DB.prepare(
    'SELECT finishing_position FROM tournament_eliminations WHERE game_id=? AND player_name=?'
  ).bind(gameId,playerName).first<{finishing_position:number}>();
  if(!written.meta.changes){
    if(recorded)return c.json({ok:true,already_applied:true,
      finishing_position:recorded.finishing_position});
    return c.json({error:'No more players can be eliminated, or the tournament changed.',
      code:'TOURNAMENT_STATE_CONFLICT'},409);
  }
  return c.json({ok:true,finishing_position:recorded?.finishing_position});
});

tournament.get('/games/live/:token/tournament', async (c) => {
  const token = requiredRouteParam(c.req.param('token'));
  const game = await c.env.DB.prepare('SELECT id FROM games WHERE live_token=?').bind(token).first<any>();
  if (!game) return c.json({ error: 'Not found' }, 404);
  const state = await c.env.DB.prepare('SELECT * FROM tournament_state WHERE game_id=?').bind(game.id).first<any>();
  const levels = await c.env.DB.prepare('SELECT * FROM tournament_levels WHERE game_id=? ORDER BY level_num ASC').bind(game.id).all<any>();
  const elims  = await c.env.DB.prepare('SELECT * FROM tournament_eliminations WHERE game_id=? ORDER BY finishing_position DESC').bind(game.id).all<any>();
  return c.json({ state: state||null, levels: levels.results, eliminations: elims.results, server_time: Math.floor(Date.now()/1000) });
});

export default tournament;
