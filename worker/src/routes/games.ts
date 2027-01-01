import {policyInput,deadlineAt,seriesCount} from '../game-planning-policy';
import {seriesMetadata,loadSeries,shiftSeries} from '../series-store';
import {seriesShift,sameSeriesChanges,type SeriesChange} from '../batch4-series';
import {tournamentEntriesEvidence} from '../tournament-hand-evidence';
import {reopenGuard,receiptsSQL,matchReceipts,type PaidRecord} from '../reopen-cash';
import {financialBatch,financialWrite} from '../financial-audit';
import {paymentHistoryEnabled,paymentRevisionSelect} from '../payment-history';
import {reviewedOfflineSeat,offlineSeatSQL,offlineSeatBindings} from '../offline-cash';
import {requiredRouteParam} from '../route-params';
import { Hono } from 'hono';
import { Env, SettleRequest, Transfer } from '../types';
import { authMiddleware, optionalAuth, requireEventRole, generateId, getPlanStatus } from '../middleware';
import { sendPushToEvent, sendPushToPlayer } from '../push';
import { minimumTransfers, prepareSettlementPositions, SettlementValidationError } from '../settle';
import { clientSafeGame } from '../public-data';
import {reportingUnusedSeats,reportingFields} from '../reporting-unused-seats';
import {planStartSeating, type ExistingGameSeat, type ConfirmedRsvp} from '../game-start-seating';
import {invitationsReady,hasGameAccess} from '../invitation-system';
import {customTournamentReady} from '../host-feature-release';
import {computeRoomLeaderboard} from '../player-leaderboard';
import {reviewedCashPositions} from '../reviewed-cash-close';
import {validatedTournamentPreset} from '../club-extras-utils';
import {tournamentCreation} from '../tournament-creation';
import {tournamentSnapshotSQL,readTournamentSnapshot,configOf,setupReady,entryReady,reviewedTournamentPositions,reviewReadiness} from '../reviewed-tournament';

const games = new Hono<{ Bindings: Env }>();

// Revision enforcement remains disabled until the optional staging D1 migration
// and client retry handling are verified. Legacy mode never queries these tables.
const revisionMode=(env:Env)=>env.PKR_INTEGRITY_REVISIONS==='1';
async function getPlayers(db:D1Database,gameId:string,enabled:boolean){
  if(!enabled)return db.prepare(
    'SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST,created_at ASC'
  ).bind(gameId).all<any>();
  return db.prepare(`
    SELECT gp.*,rev.revision FROM game_players gp
    LEFT JOIN game_player_revisions rev
      ON rev.game_id=gp.game_id AND rev.user_id=gp.user_id
    WHERE gp.game_id=?
    ORDER BY gp.seat_number ASC NULLS LAST,gp.created_at ASC
  `).bind(gameId).all<any>();
}


// Tournament setup is persisted with its existing dedicated tables, not a
// phantom games.format column. A host may edit these stages before starting.
const initialTournamentLevels = [
  [25,50,0,900],[50,100,0,900],[75,150,25,900],[100,200,25,900],
  [0,0,0,600],[150,300,50,900],[200,400,50,900],[300,600,75,900],
  [400,800,100,900],[500,1000,100,900],[600,1200,200,900],
  [800,1600,200,900],[1000,2000,300,900],[1500,3000,300,900],
  [0,0,0,600],[2000,4000,500,900],[3000,6000,500,900],
  [4000,8000,1000,900],[5000,10000,1000,900],[7500,15000,1500,900],
] as const;

/* ═══════════════════════════════════════════
   CORE GAME CRUD
═══════════════════════════════════════════ */

games.get('/events/:eventId/games', authMiddleware, async (c) => {
  const eventId = requiredRouteParam(c.req.param('eventId'));
  if (!await requireEventRole(c,eventId,'member')) return c.json({error:'Forbidden'},403);
  const { status } = c.req.query();
  // Count saved game participants, not room members, RSVPs or seat capacity.
  // Previous list API omitted player_count; clients consequently displayed
  // zero for every settled game despite existing game_players records.
  let q = "SELECT g.*, (SELECT COUNT(*) FROM game_players gp WHERE gp.game_id=g.id) AS player_count, "+
    "CASE WHEN EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=g.id) THEN 'tournament' ELSE 'cash' END AS format "+
    "FROM games g WHERE g.event_id=?";
  const b: unknown[] = [eventId];
  if (status) { q+=' AND g.status=?'; b.push(status); }
  q+=' ORDER BY g.scheduled_at DESC';
  const rows = await c.env.DB.prepare(q).bind(...b).all<any>();
  const unused=rows.results.some(g=>g.status==='settled')?await reportingUnusedSeats(c.env.DB,eventId):new Map<string,string[]>();
  const reported=rows.results.map(g=>({...clientSafeGame(g),id:String(g.id),...reportingFields(unused.get(g.id))}));
  if(c.env.PKR_HISTORICAL_IMPORT_V1==='1'){
    const imports=await c.env.DB.prepare('SELECT game_id FROM pkr_historical_imports WHERE event_id=?').bind(eventId).all<{game_id:string}>();
    const ids=new Set(imports.results.map(r=>r.game_id));
    return c.json(reported.map(g=>({...g,historical_import:ids.has(String(g.id))})));
  }
  return c.json(reported);
});

// Only the pre-game creation path accepts a reviewed complete structure.
// A capability check prevents newer clients creating default tournaments on older servers.
games.get('/events/:eventId/tournament-create-capabilities',authMiddleware,async c=>{
 const eventId=requiredRouteParam(c.req.param('eventId'));
 if(!await requireEventRole(c,eventId,'cohost'))return c.json({error:'Forbidden'},403);
 if(!customTournamentReady(c.env))return c.json({error:'Complete tournament creation is not enabled here.'},503);
 c.header('Cache-Control','private, no-store');
 return c.json({event_id:eventId,version:1,atomic_configuration:true});
});
games.post('/events/:eventId/games', authMiddleware, async (c) => {
  const eventId = requiredRouteParam(c.req.param('eventId'));
  if (!await requireEventRole(c,eventId,'cohost')) return c.json({error:'Forbidden'},403);
  const body=await c.req.json().catch(()=>null) as any;
  if(!body||typeof body!=='object')return c.json({error:'Valid game details required'},400);
  const { scheduled_at, location, notes, seats, game_password, repeat } = body;
  const format=body.format??'cash';
  if(!['cash','tournament','rebuy','freezeout'].includes(format))
    return c.json({error:'Choose cash or a supported tournament format'},400);
  const tournamentMode=format!=='cash';
  const requestedArrivals=body.rsvp_arrival_times;
  if(requestedArrivals!==undefined&&c.env.PKR_RSVP_V2!=='1')
    return c.json({error:'Live RSVP setup is not activated for this room yet.',code:'RSVP_BOARD_NOT_READY'},503);
  if(requestedArrivals!==undefined&&(
    !Array.isArray(requestedArrivals)||requestedArrivals.length<1||requestedArrivals.length>8||
    requestedArrivals.some((time:unknown)=>typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))||
    new Set(requestedArrivals).size!==requestedArrivals.length))
    return c.json({error:'Choose 1–8 unique arrival times in HH:MM format'},400);
  const arrivalTimes=Array.isArray(requestedArrivals)?[...requestedArrivals].sort():['19:00','20:00','21:00'];
  const startingChips=body.starting_chips==null||body.starting_chips===''?10000:body.starting_chips;
  if(tournamentMode&&(!Number.isSafeInteger(startingChips)||startingChips<100||startingChips>1000000000))
    return c.json({error:'Starting chips must be a whole number from 100 to 1,000,000,000'},400);
  if (!Number.isSafeInteger(scheduled_at) || scheduled_at <= 0)
    return c.json({error:'A valid scheduled date and time are required'},400);
  const count=seriesCount(repeat,body.repeat_count);
  if(count===null)return c.json({error:'Choose one game or 2–4 weekly or fortnightly sessions.'},400);
  const planning=policyInput(body);
  if(!planning)return c.json({error:'Choose a valid RSVP deadline (0–168 hours) and reminder options.'},400);
  const cutoff=deadlineAt(planning,scheduled_at);
  if(cutoff!==null&&cutoff<=Math.floor(Date.now()/1000))return c.json({error:'The RSVP deadline must be in the future.'},400);
  const hasPlanning=['rsvp_deadline_hours','reminder_day','reminder_soon','reminder_deadline'].some(key=>body[key]!==undefined);
  if(hasPlanning&&c.env.PKR_RSVP_V2!=='1')return c.json({error:'RSVP planning is not activated for this room yet.',code:'RSVP_BOARD_NOT_READY'},503);

  const hasCustom=body.tournament_config!==undefined||body.late_registration_cutoff!==undefined;
  if(hasCustom&&!customTournamentReady(c.env))return c.json({error:'Complete tournament creation is not enabled here.',code:'TOURNAMENT_CREATE_NOT_READY'},503);
  const custom=hasCustom?tournamentCreation(body.tournament_config,body.late_registration_cutoff,format,seats??9,count,startingChips):null;
  if(hasCustom&&(!tournamentMode||!custom))return c.json({error:'Check reviewed tournament stages, cutoffs, entry settings and payout percentages.'},400);

  // ── Plan gate: check seat limit ──────────────────────────────────────────
  // Entitlements belong to the event owner; a paid co-host must not unlock
  // an unpaid room or be forced to buy a second subscription for a paid room.
  const event=await c.env.DB.prepare('SELECT host_id,name,buy_in,status FROM events WHERE id=?')
    .bind(eventId).first<{host_id:string;name:string;buy_in:number;status?:string}>();
  if(!event)return c.json({error:'Group not found'},404);
  if(event.status==='ended')return c.json({error:'Reopen this archived club before scheduling a new game.',code:'CLUB_ARCHIVED'},409);
  const planStatus = await getPlanStatus(c.env.DB,event.host_id,c.env.PKR_FREE_FIRST_GAME_V1==='1');

  if (!planStatus.is_active) {
    return c.json({
      error: 'A paid host subscription is required to create games.',
      code: 'UPGRADE_REQUIRED',
      plan: planStatus.plan,
      feature: 'create_game',
    }, 402);
  }

  if(planStatus.free_game_available&&(tournamentMode||repeat==='weekly'||repeat==='fortnightly'))
    return c.json({error:'The free first game is a single cash-game night of up to nine seats. Choose Starter or Pro for tournaments and repeats.',code:'UPGRADE_REQUIRED',feature:'free_first_game_limit'},402);
  if(tournamentMode && !['pro','lifetime'].includes(planStatus.plan))
    return c.json({error:'Tournament hosting requires the Pro subscription.',code:'UPGRADE_REQUIRED',feature:'tournament'},402);
    const requestedSeats=seats??9;
  if(!Number.isSafeInteger(requestedSeats)||requestedSeats<2||requestedSeats>15)
    return c.json({error:'Select between 2 and 15 seats'},400);
  if(requestedSeats>planStatus.max_seats) {
    return c.json({
      error: `Your plan supports up to ${planStatus.max_seats} seats. Upgrade to Pro for up to 15 seats.`,
      code: 'UPGRADE_REQUIRED',
      plan: planStatus.plan,
      feature: 'seat_limit',
      requested: requestedSeats,
      limit: planStatus.max_seats,
    }, 402);
  }
  // ─────────────────────────────────────────────────────────────────────────

  // Materialise a bounded 2–4-session series atomically, with independent game state.
  const gapDays = repeat==='weekly'?7:repeat==='fortnightly'?14:0;
  const seriesId=count>1?generateId():null;
  const sessions=Array.from({length:count},(_,i)=>({
    id:generateId(),liveToken:generateId(),scheduledAt:scheduled_at+i*gapDays*86400,index:i+1,
  }));
  const statements=sessions.flatMap(session=>{
    const actions:D1PreparedStatement[]=[c.env.DB.prepare(
      'INSERT INTO games(id,event_id,scheduled_at,location,notes,seats,game_password,live_token,status) VALUES(?,?,?,?,?,?,?,?,?)'
    ).bind(session.id,eventId,session.scheduledAt,location||null,notes||null,requestedSeats,game_password||null,session.liveToken,'scheduled')];
    if(c.env.PKR_RSVP_V2==='1'){
      actions.push(c.env.DB.prepare(
        'INSERT INTO game_rsvp_arrivals(game_id,options_json) VALUES(?,?)'
      ).bind(session.id,JSON.stringify(hasPlanning||seriesId?{times:arrivalTimes,...planning,...(seriesId?{series_id:seriesId,series_index:session.index,series_count:count,series_cadence:repeat,series_original_scheduled_at:session.scheduledAt,series_expected_scheduled_at:session.scheduledAt}:{})}:arrivalTimes)));
    }
    if(tournamentMode){
      actions.push(c.env.DB.prepare(
        'INSERT INTO tournament_state(game_id,status,current_level,starting_chips,buy_in_amount,rebuy_allowed,rebuy_levels,addon_allowed,addon_chips,payout_structure,total_chips_in_play) VALUES(?,?,?,?,?,?,?,?,?,?,0)'
      ).bind(session.id,'setup',1,startingChips,custom?custom.config.buy_in_amount:event.buy_in||0,custom?Number(custom.config.rebuy_allowed):format==='rebuy'?1:0,custom?custom.config.rebuy_levels:4,custom?Number(custom.config.addon_allowed):0,custom?custom.config.addon_chips:0,JSON.stringify(custom?custom.config.payout_structure:[{place:1,pct:50},{place:2,pct:30},{place:3,pct:20}])));
      const stages=custom?custom.config.levels:initialTournamentLevels.map((level,index)=>({level_num:index+1,small_blind:level[0],big_blind:level[1],ante:level[2],duration_secs:level[3],is_break:level[0]===0}));
      stages.forEach(level=>{
        actions.push(c.env.DB.prepare(
          'INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break) VALUES(?,?,?,?,?,?,?,?)'
        ).bind(generateId(),session.id,level.level_num,level.small_blind,level.big_blind,level.ante,level.duration_secs,level.is_break?1:0));
      });
      if(custom)actions.push(c.env.DB.prepare('INSERT INTO tournament_registration_policy(game_id,cutoff_level,updated_by) VALUES(?,?,?)').bind(session.id,custom.cutoff,c.get('userId')));
    }
    return actions;
  });
  if(planStatus.free_game_available){
    // Place the claim in the SAME atomic D1 batch as the one free game.
    // A racing request for another free game conflicts and rolls back all inserts.
    statements.push(c.env.DB.prepare(
      'INSERT INTO host_free_first_games(host_id,event_id,game_id) VALUES(?,?,?)'
    ).bind(event.host_id,eventId,sessions[0].id));
  }
  // A tournament's session, state and blind stages must commit atomically.
  // Cash-game single inserts retain the existing behaviour.
  if(statements.length===1)await statements[0].run();
  else await c.env.DB.batch(statements);

  const first=sessions[0];
  const dt=new Date(scheduled_at*1000).toLocaleString('en-AU',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
  c.executionCtx.waitUntil(sendPushToEvent(c.env,eventId,{
    title:`🃏 ${event?.name||'PKR'} — ${count===1?'Game Scheduled':count+' Games Scheduled'}`,
    body:`${dt}${location?' · '+location:''}${count>1?' · '+count+' '+(gapDays===7?'weekly':'fortnightly')+' sessions':''}`,
    data:{gameId:first.id,eventId,type:'game_scheduled',scheduled_at,location:location||null},
  }));
  const game=await c.env.DB.prepare("SELECT g.*,CASE WHEN EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=g.id) THEN 'tournament' ELSE 'cash' END AS format FROM games g WHERE g.id=?").bind(first.id).first();
  return c.json(game ? {...clientSafeGame(game),...(seriesId?{series_id:seriesId,series_games:sessions.map(s=>({id:s.id,scheduled_at:s.scheduledAt}))}:{})} : null,201);
});

/* ── Get single game (with players + rsvps) ── */
games.get('/games/:id', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare("SELECT g.*,CASE WHEN EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=g.id) THEN 'tournament' ELSE 'cash' END AS format FROM games g WHERE g.id=?").bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (!await requireEventRole(c,game.event_id,'member')) return c.json({error:'Forbidden'},403);
  const players = await getPlayers(c.env.DB,gameId,revisionMode(c.env));
  if(revisionMode(c.env)&&players.results.some(p=>!Number.isSafeInteger(p.revision)))
    return c.json({error:'Financial revision records are not initialised.',code:'REVISION_UNAVAILABLE'},503);
  const rsvps   = await c.env.DB.prepare('SELECT id,game_id,display_name,status,created_at FROM game_rsvps WHERE game_id=? ORDER BY created_at ASC').bind(gameId).all();
  let series:{series_id?:string}={};
  if(c.env.PKR_RSVP_V2==='1'){
    const [arrivals,settings]=await Promise.all([
      c.env.DB.prepare(
        'SELECT id,game_id,display_name,status,arrival_option,choice_value,seat_number,created_at,updated_at FROM game_rsvp_guests WHERE game_id=? ORDER BY created_at ASC'
      ).bind(gameId).all<any>(),
      c.env.DB.prepare('SELECT options_json FROM game_rsvp_arrivals WHERE game_id=?')
        .bind(gameId).first<{options_json:string}>(),
    ]);
    series=seriesMetadata(settings?.options_json);
    let choices:Array<{value:string;status:'yes'|'maybe'|'no'}>=[];
    try{
      const parsed=JSON.parse(settings?.options_json||'[]');
      if(parsed&&!Array.isArray(parsed)&&Array.isArray(parsed.answers))choices=parsed.answers;
    }catch{}
    const visible=arrivals.results.map(row=>{
      const chosen=String(row.choice_value||row.arrival_option);
      const custom=choices.find(option=>option.value===chosen);
      const status=custom?.status||row.status;
      return {...row,status,arrival_option:chosen,seat_number:status==='yes'?row.seat_number:null};
    });
    const names=new Set(visible.map(r=>r.display_name.toLowerCase()));
    rsvps.results=[...visible,...rsvps.results.filter((r:any)=>!names.has(r.display_name.toLowerCase()))];
  }
  const event   = await c.env.DB.prepare('SELECT name, buy_in FROM events WHERE id=?').bind(game.event_id).first<any>();
  // If settled, attach transfers too
  const transfers = game.status==='settled'
    ? (await c.env.DB.prepare(paymentHistoryEnabled(c.env)&&await requireEventRole(c as any,game.event_id,'member')?'SELECT t.*,t.from_user AS "from",t.to_user AS "to"'+paymentRevisionSelect(c.env)+' FROM settlement_transfers t WHERE game_id=?':'SELECT * FROM settlement_transfers WHERE game_id=?').bind(gameId).all()).results
    : [];
  const historical=c.env.PKR_HISTORICAL_IMPORT_V1==='1'?await c.env.DB.prepare('SELECT local_date,imported_at FROM pkr_historical_imports WHERE game_id=?').bind(gameId).first<{local_date:string;imported_at:number}>():null;
  const eliminated=game.format==='tournament'?(await c.env.DB.prepare('SELECT p.user_id FROM game_players p JOIN tournament_eliminations e ON e.game_id=p.game_id AND e.player_name=p.display_name WHERE p.game_id=? ORDER BY p.user_id').bind(gameId).all<{user_id:string}>()).results.map(p=>p.user_id):[];
  const entryEvidence=game.format==='tournament'?await tournamentEntriesEvidence(c.env.DB,gameId):null;
  const unused=game.status==='settled'&&players.results.some(p=>p.net===null)?(await reportingUnusedSeats(c.env.DB,game.event_id,gameId)).get(gameId):undefined;
  return c.json({...clientSafeGame(game),...series,...reportingFields(unused), ...(entryEvidence?{tournament_entries_revision:entryEvidence.revision}:{}), eliminated_player_ids:eliminated, offline_guests_enabled:c.env.PKR_OFFLINE_GUESTS_V1==='1'&&c.env.PKR_INTEGRITY_STACKS==='1'&&c.env.PKR_INTEGRITY_REVISIONS==='1'&&c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1'&&c.env.PKR_HISTORICAL_IMPORT_V1==='1'&&c.env.PKR_SETTLEMENT_V2==='1', hand_terms_enabled:c.env.PKR_HAND_TERMS_V1==='1'&&c.env.PKR_INTEGRITY_STACKS==='1', hand_ante_enabled:c.env.PKR_HAND_ANTE_V1==='1'&&c.env.PKR_HAND_TERMS_V1==='1'&&c.env.PKR_INTEGRITY_STACKS==='1', hand_stage_enabled:c.env.PKR_HAND_STAGE_V1==='1'&&c.env.PKR_HAND_TERMS_V1==='1'&&c.env.PKR_INTEGRITY_STACKS==='1'&&c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1', buy_in: event?.buy_in ?? 0, event_name: event?.name ?? '', players:players.results.map(({whatsapp,...safe}:any)=>safe), rsvps:rsvps.results, transfers,...(historical?{historical_import:true,historical_date:historical.local_date,historical_imported_at:historical.imported_at,payment_history:'unverified'}:{})});
});

// Series reads share the existing club-member permission. A future-series
// reschedule is a reviewed, actor-attributed operation, not a gameplay change.
games.get('/games/:id/series',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'member'))return c.json({error:'Forbidden'},403);
 if(c.env.PKR_RSVP_V2!=='1')return c.json({error:'Saved series not available'},503);
 try{const stored=await loadSeries(c.env.DB,id,game.event_id);if(!stored)return c.json({error:'No saved series'},404);c.header('Cache-Control','private, no-store');return c.json(stored.snapshot);}catch{return c.json({error:'Saved series requires review'},409);}
});
games.post('/games/:id/series/reschedule',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host required'},403);
 if(c.env.PKR_RSVP_V2!=='1'||c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1')return c.json({error:'Audited series management is not enabled'},503);
 const input=await c.req.json().catch(()=>null) as {version?:string;minutes?:number;changes?:SeriesChange[]}|null;
 if(!input||typeof input.version!=='string'||!Number.isSafeInteger(input.minutes)||!Array.isArray(input.changes)||input.changes.length<1||input.changes.length>4||input.changes.some(x=>!x||typeof x.id!=='string'||!Number.isSafeInteger(x.from)||!Number.isSafeInteger(x.to)))return c.json({error:'A reviewed series preview is required'},400);
 try{
  const stored=await loadSeries(c.env.DB,id,game.event_id);
  if(!stored||stored.snapshot.version!==input.version)return c.json({error:'Series changed. Refresh and review the new dates.'},409);
  const planned=seriesShift(stored.snapshot,input.minutes!);
  if(!sameSeriesChanges(planned,input.changes))return c.json({error:'The reviewed occurrences changed. Refresh and preview again.'},409);
  const actor=c.get('userId');if(typeof actor!=='string'||!actor)return c.json({error:'Forbidden'},403);
  const changes=await shiftSeries(c.env.DB,stored,actor,input.minutes!,planned);
  const after=await loadSeries(c.env.DB,id,game.event_id);
  if(!after||changes.some(change=>!after.snapshot.occurrences.some(r=>r.id===change.id&&r.scheduled_at===change.to&&r.expected_at===change.to)))return c.json({error:'Saved changes require verification. Refresh before retrying.'},409);
  for(const change of changes){try{c.executionCtx.waitUntil(sendPushToEvent(c.env,game.event_id,{title:'Poker session rescheduled',body:'The game time changed. Review your saved RSVP.',data:{type:'game_changed',gameId:change.id,eventId:game.event_id,url:'/games/'+change.id+'/rsvp',notificationId:change.id+':'+change.to}}))}catch{}}
  c.header('Cache-Control','private, no-store');return c.json({ok:true,changes,series:after.snapshot});
 }catch{return c.json({error:'Series update not confirmed. Refresh all saved occurrences before retrying.'},409);}
});

/* ── Update game ── */
games.put('/games/:id', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare('SELECT event_id,status,scheduled_at,location FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (game.status==='settled' || game.status==='cancelled') {
    return c.json({error:'Cannot modify a settled or cancelled game.'},409);
  }
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  const { scheduled_at, location, notes, status, seats, game_password } = await c.req.json();
  // Status transitions must use start/cancel/settle/unsettle, not this generic edit route.
  if (status !== undefined) {
    return c.json({error:'Use the dedicated game action to change status'},400);
  }
  // Seat reductions must never orphan an occupied seat. Require the highest
  // numbered seat(s) to be vacant; retain stable seat numbers and player data.
  if (seats !== undefined && seats !== null) {
    if (!Number.isSafeInteger(seats) || seats < 2 || seats > 15) {
      return c.json({error:'Seats must be a whole number between 2 and 15'},400);
    }
    const highest = await c.env.DB.prepare(
      'SELECT MAX(seat_number) AS highest FROM game_players WHERE game_id=? AND seat_number IS NOT NULL'
    ).bind(gameId).first<{highest:number|null}>();
    if ((highest?.highest ?? 0) > seats) {
      return c.json({error:'Cannot remove an occupied seat. Move or unseat players from the highest-numbered seats first.'},409);
    }
    if(c.env.PKR_RSVP_V2==='1'){
      const booked=await c.env.DB.prepare(
        "SELECT MAX(seat_number) AS highest FROM game_rsvp_guests WHERE game_id=? AND status='yes'"
      ).bind(gameId).first<{highest:number|null}>();
      if((booked?.highest??0)>seats)
        return c.json({error:'An RSVP has reserved one of those seats. Ask the player to change their seat first.'},409);
    }
  }
  const auditedSchedule=['scheduled','lobby'].includes(game.status)&&c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1'&&((scheduled_at!=null&&scheduled_at!==game.scheduled_at)||(location!=null&&location!==game.location));
  const updateSQL=`UPDATE games SET
    scheduled_at=COALESCE(?,scheduled_at), location=COALESCE(?,location),
    notes=COALESCE(?,notes),
    seats=COALESCE(?,seats), game_password=COALESCE(?,game_password)
    WHERE id=? AND status NOT IN ('settled','cancelled')`;
  let result;
  if(auditedSchedule){
    if(scheduled_at!=null&&(!Number.isSafeInteger(scheduled_at)||scheduled_at<=0))return c.json({error:'Invalid scheduled date'},400);
    const args=[scheduled_at||null,location||null,notes||null,seats||null,game_password||null,gameId,game.status,game.scheduled_at,game.location];
    try{
      const statements=[
        c.env.DB.prepare(updateSQL+' AND status IS ? AND scheduled_at IS ? AND location IS ?').bind(...args),
        c.env.DB.prepare("INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json) SELECT g.id,'game_schedule',g.id,'update',ctx.actor_id,ctx.action,ctx.request_id,?,json_object('scheduled_at',g.scheduled_at,'location',g.location) FROM games g JOIN pkr_financial_write_context ctx ON ctx.game_id=g.id WHERE g.id=? AND changes()=1 AND (g.scheduled_at IS NOT ? OR g.location IS NOT ?)").bind(JSON.stringify({scheduled_at:game.scheduled_at,location:game.location}),gameId,game.scheduled_at,game.location)
      ];
      [result]=await financialBatch(c,gameId,'reschedule_game',statements,2);
    }catch{return c.json({error:'Schedule update not confirmed. Refresh saved session details.'},409);}
  }else result=await c.env.DB.prepare(updateSQL).bind(scheduled_at||null,location||null,notes||null,seats||null,game_password||null,gameId).run();
  if (result.meta.changes === 0) return c.json({error:'Game state changed, reload before editing'},409);
  const updated = await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first<any>();
  if(updated && (Number(updated.scheduled_at)!==Number(game.scheduled_at)
    || String(updated.location||'')!==String(game.location||''))){
    const eventName=await c.env.DB.prepare('SELECT name FROM events WHERE id=?')
      .bind(game.event_id).first<{name:string}>();
    try{c.executionCtx.waitUntil(sendPushToEvent(c.env,game.event_id,{
      title:'Poker game updated — '+(eventName?.name||'PKR'),
      body:'The game time or location changed. Check your updated RSVP.',
      data:{type:'game_changed',gameId,eventId:game.event_id,url:'/games/'+gameId+'/rsvp',
        notificationId:gameId+':'+String(updated.scheduled_at)+':'+String(updated.location||'')}
    }));}catch{}
  }
  return c.json(updated ? clientSafeGame(updated) : null);
});

/* ── Cancel a game; settled games must first go through explicit unsettle ── */
games.post('/games/:id/cancel', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?')
    .bind(gameId).first<{event_id:string;status:string}>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  if (game.status === 'settled') {
    return c.json({error:'Cannot cancel a settled game. Unsettle it first.'},409);
  }
  if (game.status === 'cancelled') return c.json({ok:true,status:'cancelled'});
  const result = await financialWrite(c,gameId,'cancel_game',c.env.DB.prepare(
    "UPDATE games SET status='cancelled' WHERE id=? AND status IN ('scheduled','lobby','active')"
  ).bind(gameId),2);
  if (result.meta.changes === 0) return c.json({error:'Game state changed, reload before cancelling'},409);
  const eventName=await c.env.DB.prepare('SELECT name FROM events WHERE id=?')
    .bind(game.event_id).first<{name:string}>();
  try{c.executionCtx.waitUntil(sendPushToEvent(c.env,game.event_id,{
    title:'Game cancelled — '+(eventName?.name||'PKR'),
    body:'This scheduled game has been cancelled. Open PKR for details.',
    data:{type:'game_cancelled',gameId,eventId:game.event_id,url:'/games/'+gameId,
      notificationId:gameId}
  }));}catch{}
  return c.json({ok:true,status:'cancelled'});
});

/* ── Delete an unused/cancelled game only; never erase financial history ── */
games.delete('/games/:id', authMiddleware, async(c)=>{
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await c.env.DB.prepare(
    'SELECT event_id,status FROM games WHERE id=?'
  ).bind(gameId).first<{event_id:string;status:string}>();
  if(!game)return c.json({error:'Game not found'},404);
  if(!await requireEventRole(c,game.event_id,'host'))
    return c.json({error:'Only the host can delete a game'},403);

  // One conditional DELETE prevents a racing buy-in, hand or settlement
  // from being erased after an earlier "is this game empty?" preflight.
  // Active or settled games always retain their player/accounting records.
  const result=await financialWrite(c,gameId,'delete_unused_game',c.env.DB.prepare(`
    DELETE FROM games WHERE id=? AND status IN ('scheduled','lobby','cancelled')
    AND NOT EXISTS (
      SELECT 1 FROM game_players WHERE game_id=?
      AND (buy_ins>0 OR buy_in_total>0 OR cashout IS NOT NULL
        OR net IS NOT NULL OR settled_at IS NOT NULL)
    )
    AND NOT EXISTS (SELECT 1 FROM hands WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM settlements WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM settlement_transfers WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM tournament_state WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM tournament_rebuys WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM tournament_eliminations WHERE game_id=?)
    -- Extra guards are required on existing databases where these
    -- historical tables have no declared game_id foreign key.
    AND NOT EXISTS (SELECT 1 FROM tournament_levels WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM hand_analyses WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM paid_carryover WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM hand_actions WHERE game_id=?)
    AND NOT EXISTS (SELECT 1 FROM hand_results WHERE game_id=?)
  `).bind(gameId,gameId,gameId,gameId,gameId,gameId,gameId,gameId,
    gameId,gameId,gameId,gameId,gameId),3);
  if(!result.meta.changes)return c.json({
    error:'Game has active play, money, hands or tournament history. Deletion is blocked to preserve records.',
    code:'GAME_HAS_HISTORY',
  },409);
  return c.json({ok:true});
});

/* ═══════════════════════════════════════════
   PUBLIC VIEWS (no auth)
═══════════════════════════════════════════ */

games.get('/games/:id/lobby', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare(
    'SELECT id,event_id,scheduled_at,location,notes,seats,status FROM games WHERE id=?'
  ).bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if(!await requireEventRole(c,game.event_id,'member'))return c.json({error:'Group membership required'},403);
  const event   = await c.env.DB.prepare('SELECT id,name FROM events WHERE id=?').bind(game.event_id).first();
  // RSVP invite links are shareable. Never disclose phone numbers through
  // an unauthenticated game link.
  const rsvps   = await c.env.DB.prepare(
    'SELECT id,game_id,display_name,status,created_at FROM game_rsvps WHERE game_id=? ORDER BY created_at ASC'
  ).bind(gameId).all();
  const players = await c.env.DB.prepare('SELECT display_name,seat_number,buy_ins FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST').bind(gameId).all();
  return c.json({ game, event, rsvps:rsvps.results, players:players.results });
});

games.get('/games/live/:token', optionalAuth, async (c) => {
  const token = requiredRouteParam(c.req.param('token'));
  const game = await c.env.DB.prepare('SELECT id,event_id,scheduled_at,location,seats,status FROM games WHERE live_token=?').bind(token).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if(c.env.PKR_PHONE_MEMBERS_V1==='1'&&!await requireEventRole(c as any,game.event_id,'member'))return c.json({error:'Group membership required'},403);
  const event    = await c.env.DB.prepare('SELECT name, buy_in FROM events WHERE id=?').bind(game.event_id).first<{name:string, buy_in:number}>();
  const buyInAmt = event?.buy_in ?? 0;
  const players  = await c.env.DB.prepare('SELECT display_name,seat_number,buy_ins,buy_in_total,cashout,net FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST').bind(game.id).all<any>();
  const totalIn  = players.results.reduce((s:number,p:any)=>s+(p.buy_in_total>0 ? p.buy_in_total : (p.buy_ins||0)*buyInAmt),0);
  const totalOut = players.results.reduce((s:number,p:any)=>s+(p.cashout||0),0);
  return c.json({ game, event, players:players.results, totalIn, totalOut, bank:totalIn-totalOut, buyInAmt });
});

games.get('/games/results/:token', optionalAuth, async (c) => {
  const token = requiredRouteParam(c.req.param('token'));
  const game = await c.env.DB.prepare('SELECT id,event_id,scheduled_at,location,seats,status,results_token,variance FROM games WHERE results_token=?').bind(token).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if(c.env.PKR_PHONE_MEMBERS_V1==='1'&&!await requireEventRole(c as any,game.event_id,'member'))return c.json({error:'Group membership required'},403);
  const event     = await c.env.DB.prepare('SELECT name FROM events WHERE id=?').bind(game.event_id).first<{name:string}>();
  const players   = await c.env.DB.prepare('SELECT user_id,display_name,seat_number,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=? ORDER BY net DESC NULLS LAST').bind(game.id).all();
  const transfers = await c.env.DB.prepare(game.status==='settled'&&paymentHistoryEnabled(c.env)&&await requireEventRole(c as any,game.event_id,'member')?'SELECT t.*,t.from_user AS "from",t.to_user AS "to"'+paymentRevisionSelect(c.env)+' FROM settlement_transfers t WHERE game_id=?':'SELECT * FROM settlement_transfers WHERE game_id=?').bind(game.id).all();
  return c.json({ game, event, players:players.results, transfers:transfers.results });
});

// Link a newly seated player to the one unambiguous approved room account.
// Never resolve a private financial notification from a fuzzy name search.
// Exact matching is only used while a seat is first created; historical money
// and already-seated account identities are not rewritten.
async function verifiedRoomPlayerId(db:D1Database,eventId:string,name:string):Promise<string|null>{
  const rows=await db.prepare(
    'SELECT DISTINCT em.user_id FROM event_members em '+
    'JOIN users u ON u.id=em.user_id '+
    'WHERE em.event_id=? AND LOWER(TRIM(u.name))=LOWER(TRIM(?)) LIMIT 2'
  ).bind(eventId,name).all<{user_id:string}>();
  return rows.results.length===1?rows.results[0].user_id:null;
}
async function existingApprovedPlayerId(db:D1Database,eventId:string,name:string):Promise<string|null>{
  const known=await db.prepare(
    'SELECT ep.user_id FROM event_players ep '+
    'JOIN event_members em ON em.event_id=ep.event_id AND em.user_id=ep.user_id '+
    'WHERE ep.event_id=? AND ep.display_name=? AND ep.user_id IS NOT NULL'
  ).bind(eventId,name).first<{user_id:string}>();
  return known?.user_id||null;
}

/* ═══════════════════════════════════════════
   RSVP
═══════════════════════════════════════════ */

games.post('/games/:id/rsvp', async (c) => {
  // Once the v2 board is enabled, do not accept unauthenticated name-only edits.
  if(c.env.PKR_RSVP_V2==='1')return c.json({
    error:'Use the updated RSVP board to respond.',code:'RSVP_V2_REQUIRED'
  },409);
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare('SELECT id,status FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Game not found'},404);
  if (game.status==='settled'||game.status==='cancelled') return c.json({error:'Game already ended'},400);
  const { display_name, whatsapp, status } = await c.req.json();
  if (!display_name?.trim()) return c.json({error:'Name required'},400);
  await c.env.DB.prepare(`
    INSERT INTO game_rsvps(id,game_id,display_name,whatsapp,status) VALUES(?,?,?,?,?)
    ON CONFLICT(game_id,display_name) DO UPDATE SET status=excluded.status,whatsapp=COALESCE(excluded.whatsapp,whatsapp)
  `).bind(generateId(),gameId,display_name.trim(),whatsapp||null,status||'yes').run();
  // Public RSVP acknowledgements must not enumerate other players' contacts.
  const rsvps = await c.env.DB.prepare(
    'SELECT id,game_id,display_name,status,created_at FROM game_rsvps WHERE game_id=? ORDER BY created_at ASC'
  ).bind(gameId).all();
  return c.json({ok:true, rsvps:rsvps.results});
});

/* ═══════════════════════════════════════════
   GAME STATE — start, seat, buy-in, cashout
═══════════════════════════════════════════ */

games.post('/games/:id/start', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  try {
    const game=await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first<any>();
    if (!game) return c.json({error:'Game not found'},404);
    if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
    // Existing scheduled games cannot bypass the paid-host requirement.
    // Settlement, history and cancellations remain available to preserve records.
    const owner=await c.env.DB.prepare('SELECT host_id FROM events WHERE id=?').bind(game.event_id).first<{host_id:string}>();
    const active=owner?await getPlanStatus(c.env.DB,owner.host_id,
      c.env.PKR_FREE_FIRST_GAME_V1==='1'):null;
    // The claimed first game remains startable even after its one-time
    // promotion is consumed. A claim never authorises any other game.
    const claim=owner&&!active?.is_active&&c.env.PKR_FREE_FIRST_GAME_V1==='1'
      ?await c.env.DB.prepare(
        'SELECT game_id FROM host_free_first_games WHERE host_id=? AND event_id=? AND game_id=?'
      ).bind(owner.host_id,game.event_id,gameId).first<{game_id:string}>():null;
    if(!owner||(!active?.is_active&&!claim))
      return c.json({error:'A paid host subscription or your claimed free first game is required to start this session.',code:'UPGRADE_REQUIRED',feature:'start_game'},402);
    if (game.status==='settled'||game.status==='cancelled')
      return c.json({error:'Cannot start a settled or cancelled game'},409);
    if (game.status==='active') return c.json({error:'Game already active'},409);
    const body=await c.req.json().catch(()=>({password:''}));
    if (game.game_password && game.game_password !== body.password)
      return c.json({error:'Wrong password'},401);

    const existing=(await c.env.DB.prepare(
      'SELECT user_id,display_name,seat_number FROM game_players WHERE game_id=? ORDER BY created_at ASC'
    ).bind(gameId).all<ExistingGameSeat>()).results;
    const legacy=(await c.env.DB.prepare(
      "SELECT id,display_name,whatsapp FROM game_rsvps WHERE game_id=? AND status='yes' ORDER BY created_at ASC,id ASC"
    ).bind(gameId).all<ConfirmedRsvp>()).results;
    let confirmed:ConfirmedRsvp[]=legacy;
    const accountBound=await invitationsReady(c.env);
    if(c.env.PKR_INVITATIONS_V1==='1'&&!accountBound)return c.json({error:'Invitation identity verification is not available. Retry before starting.'},503);
    const linkedIdentities=new Map<string,string>();
    if(accountBound){
      const links=await c.env.DB.prepare('SELECT l.rsvp_id,l.user_id FROM game_rsvp_member_links l WHERE l.game_id=?').bind(gameId).all<{rsvp_id:string;user_id:string}>();
      for(const link of links.results)if(await hasGameAccess(c.env,gameId,link.user_id))linkedIdentities.set(link.rsvp_id,link.user_id);else linkedIdentities.set(link.rsvp_id,'');
    }
    if(c.env.PKR_RSVP_V2==='1'){
      // V2 attendance takes precedence over legacy name-only responses.
      // A V2 'not coming' must never be resurrected by an old yes RSVP.
      const modern=(await c.env.DB.prepare(
        'SELECT id,display_name,status,seat_number FROM game_rsvp_guests WHERE game_id=? ORDER BY created_at ASC,id ASC'
      ).bind(gameId).all<ConfirmedRsvp & {status:'yes'|'no'}>()).results;
      const replaced=new Set(modern.map(r=>r.display_name.trim().toLowerCase()));
      confirmed=[
        ...modern.filter(r=>r.status==='yes'&&(!linkedIdentities.has(r.id)||!!linkedIdentities.get(r.id))).map(r=>({id:r.id,display_name:r.display_name,seat_number:r.seat_number})),
        ...legacy.filter(r=>!replaced.has(r.display_name.trim().toLowerCase())),
      ];
    }
    if(accountBound){for(const r of confirmed){const linked=linkedIdentities.get(r.id);if(linked&&existing.some(p=>p.display_name.trim().toLowerCase()===r.display_name.trim().toLowerCase()&&p.user_id!==linked))return c.json({error:'A confirmed RSVP belongs to a different account than an existing seat. Review player identity before starting.',code:'INVITATION_IDENTITY_CONFLICT'},409);}}
    const plan=planStartSeating(game.seats,existing,confirmed);
    // Only the winning start transaction may allocate seats.
    // Activate LAST, after guarded seating operations, within the D1 batch.
    const statements: D1PreparedStatement[]=[];

    // Existing unassigned Quick Seat players have first option on vacant seats.
    for(const move of plan.existingMoves){
      statements.push(c.env.DB.prepare(
        "UPDATE game_players SET seat_number=? WHERE game_id=? AND user_id=? AND seat_number IS NULL AND NOT EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND seat_number=?) AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('active','settled','cancelled'))"
      ).bind(move.seat_number,gameId,move.user_id,gameId,move.seat_number,gameId));
    }
    for(const player of plan.newPlayers){
      const approvedId=linkedIdentities.get(player.id)||(await existingApprovedPlayerId(c.env.DB,game.event_id,player.display_name))
        ||(await verifiedRoomPlayerId(c.env.DB,game.event_id,player.display_name));
      const userId=approvedId||'rsvp_'+player.id;
      // A late seat collision retains the RSVP with NULL seat, never displacing another player.
      statements.push(c.env.DB.prepare(
        "INSERT INTO game_players(game_id,user_id,display_name,whatsapp,seat_number,buy_ins,created_at) SELECT ?,?,?,?,CASE WHEN ? IS NULL OR EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND seat_number=?) THEN NULL ELSE ? END,0,unixepoch() WHERE EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('active','settled','cancelled')) AND NOT EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND (user_id=? OR display_name=? COLLATE NOCASE)) ON CONFLICT DO NOTHING"
      ).bind(gameId,userId,player.display_name,player.whatsapp,
        player.seat_number,gameId,player.seat_number,player.seat_number,
        gameId,gameId,userId,player.display_name));
    }

    statements.push(c.env.DB.prepare(
      "UPDATE games SET status='active' WHERE id=? AND status NOT IN ('active','settled','cancelled')"
    ).bind(gameId));
    // D1 transaction is committed only after conditional activation.
    // A losing concurrent starter cannot add more RSVP players.
    const outcome=await financialBatch(c,gameId,'start_game',statements);
    if(!outcome[outcome.length-1]?.meta?.changes) return c.json({
      error:'Game already started or closed on another device',code:'GAME_STATE_CONFLICT',
    },409);
    const players=(await c.env.DB.prepare(
      'SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST,created_at ASC'
    ).bind(gameId).all<any>()).results;
    return c.json({
      ok:true,players,
      unseated:players.filter((p:any)=>p.seat_number==null).map((p:any)=>p.display_name),
    });
  } catch(error) {
    console.error('Safe game start failed:',error);
    return c.json({error:'Could not start the game safely. No changes were committed.'},500);
  }
});

/* ── Conditional seating: reject stale edits and duplicate seat claims ── */
games.post('/games/:id/seat', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const game=await c.env.DB.prepare('SELECT event_id,status,seats FROM games WHERE id=?')
    .bind(gameId).first<{event_id:string;status:string;seats:number}>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  if (game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Cannot edit seats in a closed game'},409);

  const body=await c.req.json().catch(()=>null) as {
    display_name?:unknown;whatsapp?:unknown;seat_number?:unknown;expected_seat_number?:unknown;
    user_id?:unknown;
  }|null;
  const name=typeof body?.display_name==='string'?body.display_name.trim():'';
  if (!name||name.length>160) return c.json({error:'Valid player name required'},400);
  // Quick-seat registration may leave the physical seat unassigned (NULL).
  const seat=body?.seat_number;
  const desired=seat == null ? null : Number(seat);
  if (desired!==null && (!Number.isSafeInteger(seat)||desired<1||desired>game.seats))
    return c.json({error:'Seat must be an available number in this game'},400);
  // Do not let a host accidentally take a guest's reserved seat before start.
  if(c.env.PKR_RSVP_V2==='1' && desired!==null &&
     (game.status==='scheduled'||game.status==='lobby')){
    const booked=await c.env.DB.prepare(
      "SELECT display_name FROM game_rsvp_guests WHERE game_id=? AND seat_number=? AND status='yes'"
    ).bind(gameId,desired).first<{display_name:string}>();
    if(booked && booked.display_name.toLowerCase()!==name.toLowerCase())
      return c.json({error:'This seat is reserved by '+booked.display_name+'. Ask the player to change their RSVP first.',
        code:'RSVP_SEAT_RESERVED'},409);
  }
  const phone=typeof body?.whatsapp==='string'&&body.whatsapp.trim()?body.whatsapp.trim():null;
  // Hosts may select a real room member from the seating UI.
  // The explicit member ID was previously ignored by the API.
  const requestedUserId=typeof body?.user_id==='string'?body.user_id.trim():'';
  if(requestedUserId){
    const member=await c.env.DB.prepare(
      'SELECT user_id FROM event_members WHERE event_id=? AND user_id=?'
    ).bind(game.event_id,requestedUserId).first();
    if(!member&&!(await invitationsReady(c.env)&&await hasGameAccess(c.env,gameId,requestedUserId)))return c.json({error:'Selected player has no approved access to this game'},403);
  }
  const hasExpected=!!body&&Object.prototype.hasOwnProperty.call(body,'expected_seat_number');
  const expected=body?.expected_seat_number;
  if (hasExpected&&expected!==null&&(!Number.isSafeInteger(expected)||Number(expected)<1))
    return c.json({error:'Invalid original seat number'},400);
  const list=()=>getPlayers(c.env.DB,gameId,revisionMode(c.env));
  const existing=await c.env.DB.prepare(
    'SELECT user_id,seat_number,display_name,buy_ins,buy_in_total,cashout FROM game_players WHERE game_id=? AND display_name=?'
  ).bind(gameId,name).first<any>();
  // A hand's live roster must not silently change between recorded actions.
  // Unassigned RSVP registrations remain possible; a physical seat cannot
  // be changed while an unfinished, non-voided hand is being recorded.
  const openHand=await c.env.DB.prepare(
    'SELECT h.id FROM hands h WHERE h.game_id=? AND h.voided=0 '+
    'AND NOT EXISTS (SELECT 1 FROM hand_results r WHERE r.hand_id=h.id) LIMIT 1'
  ).bind(gameId).first<{id:string}>();
  if(openHand && desired!==null && (!existing || existing.seat_number!==desired))
    return c.json({error:'Finish or void the current hand before changing seats.',
      code:'HAND_ACTIVE'},409);
  if (existing) {
    if(requestedUserId && existing.user_id!==requestedUserId)
      return c.json({error:'Seat already belongs to another account. Use Link Account explicitly to correct it.'},409);
    if (existing.seat_number===desired) {
      const players=await list();
      return c.json({ok:true,already_seated:true,players:players.results});
    }
    if (!hasExpected) return c.json({
      error:'Original seat required before moving a player.',
      code:'PRECONDITION_REQUIRED',current:{seat_number:existing.seat_number},
    },428);
    const moved=await financialWrite(c,gameId,'move_seat',c.env.DB.prepare(`
      UPDATE game_players SET seat_number=?,whatsapp=COALESCE(?,whatsapp)
      WHERE game_id=? AND user_id=? AND seat_number IS ?
      AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))
      AND NOT EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND seat_number=? AND user_id<>?)
      AND NOT EXISTS (SELECT 1 FROM hands h WHERE h.game_id=?
        AND h.voided=0 AND NOT EXISTS(
          SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
    `).bind(desired,phone,gameId,existing.user_id,expected,
      gameId,gameId,desired,existing.user_id,gameId),2);
    if (moved.meta.changes===0) {
      const current=await c.env.DB.prepare(
        'SELECT seat_number FROM game_players WHERE game_id=? AND user_id=?'
      ).bind(gameId,existing.user_id).first<{seat_number:number|null}>();
      if (!current) return c.json({error:'Player no longer seated',code:'SEAT_CONFLICT'},409);
      if (current.seat_number===desired) {
        const players=await list();
        return c.json({ok:true,already_seated:true,players:players.results});
      }
      return c.json({
        error:'Another host changed this seat, or the destination is occupied.',
        code:'SEAT_CONFLICT',current:{seat_number:current.seat_number},
      },409);
    }
    const players=await list();
    return c.json({ok:true,players:players.results});
  }

  // Single D1 statement checks that game is open and target seat vacant.
  const approvedId=requestedUserId
    ||(await existingApprovedPlayerId(c.env.DB,game.event_id,name))
    ||(await verifiedRoomPlayerId(c.env.DB,game.event_id,name));
  const userId=approvedId||'manual_'+generateId();
  const inserted=await financialWrite(c,gameId,'add_player',c.env.DB.prepare(`
    INSERT INTO game_players(game_id,user_id,display_name,whatsapp,seat_number,buy_ins,created_at)
    SELECT ?,?,?,?,?,0,unixepoch()
    WHERE EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))
    AND NOT EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND seat_number=?)
    AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM hands h WHERE h.game_id=?
      AND h.voided=0 AND NOT EXISTS(
        SELECT 1 FROM hand_results r WHERE r.hand_id=h.id)))
    ON CONFLICT DO NOTHING
  `).bind(gameId,userId,name,phone,desired,gameId,gameId,desired,
    desired,gameId),2);
  if (inserted.meta.changes===0) {
    const same=await c.env.DB.prepare(
      'SELECT seat_number FROM game_players WHERE game_id=? AND display_name=?'
    ).bind(gameId,name).first<{seat_number:number|null}>();
    if (same?.seat_number===desired) {
      const players=await list();
      return c.json({ok:true,already_seated:true,players:players.results});
    }
    return c.json({
      error:'Seat occupied or player already seated elsewhere.',
      code:'SEAT_CONFLICT',current:same?{seat_number:same.seat_number}:null,
    },409);
  }
  // Register in the event only after a real new seat was inserted.
  await c.env.DB.prepare(`
    INSERT INTO event_players(id,event_id,display_name,whatsapp,games_played) VALUES(?,?,?,?,1)
    ON CONFLICT(event_id,display_name) DO UPDATE SET whatsapp=COALESCE(excluded.whatsapp,whatsapp)
  `).bind(generateId(),game.event_id,name,phone).run();
  const players=await list();
  return c.json({ok:true,players:players.results});
});

/* ── Removing a player must not erase money or hand history ── */
games.delete('/games/:id/seat/:userId', authMiddleware, async (c) => {
  const gameId=requiredRouteParam(c.req.param('id'));
  const userId=requiredRouteParam(c.req.param('userId'));
  const game=await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?')
    .bind(gameId).first<{event_id:string;status:string}>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  if (game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Cannot remove a player in a closed game'},409);
  const body=await c.req.json().catch(()=>null) as {expected_seat_number?:number|null}|null;
  if (!body||!Object.prototype.hasOwnProperty.call(body,'expected_seat_number'))
    return c.json({error:'Original seat required for removal',code:'PRECONDITION_REQUIRED'},428);
  const expected=body.expected_seat_number;
  if (expected!==null&&(!Number.isSafeInteger(expected)||Number(expected)<1))
    return c.json({error:'Invalid original seat number'},400);
  const result=await financialWrite(c,gameId,'remove_player',c.env.DB.prepare(`
    DELETE FROM game_players WHERE game_id=? AND user_id=? AND seat_number IS ?
    AND buy_ins=0 AND buy_in_total=0 AND cashout IS NULL AND net IS NULL AND settled_at IS NULL
    AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))
    AND NOT EXISTS (SELECT 1 FROM hand_actions WHERE game_id=?
      AND (user_id=? OR display_name=game_players.display_name COLLATE NOCASE))
    AND NOT EXISTS (SELECT 1 FROM hand_results WHERE game_id=?
      AND (winner_user_id=? OR winner_name=game_players.display_name COLLATE NOCASE))
    AND NOT EXISTS (SELECT 1 FROM hands h WHERE h.game_id=?
      AND h.voided=0 AND NOT EXISTS(
        SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
  `).bind(gameId,userId,expected,gameId,gameId,userId,gameId,userId,gameId),2);
  if (result.meta.changes===0) {
    const current=await c.env.DB.prepare(
      'SELECT seat_number,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=? AND user_id=?'
    ).bind(gameId,userId).first<any>();
    if (current) {
      if (current.seat_number!==expected) return c.json({
        error:'Player moved on another device.',code:'SEAT_CONFLICT',
        current:{seat_number:current.seat_number},
      },409);
      return c.json({
        error:'Cannot delete a player with money, results or hand activity.',
        code:'PLAYER_HAS_HISTORY',
      },409);
    }
    const players=await c.env.DB.prepare(
      'SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST,created_at ASC'
    ).bind(gameId).all();
    return c.json({ok:true,already_removed:true,players:players.results});
  }
  const players=await c.env.DB.prepare(
    'SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST,created_at ASC'
  ).bind(gameId).all();
  return c.json({ok:true,players:players.results});
});

/* Native offline cash capture: one atomic, revision-bound reviewed write.
   Keep the original per-field routes for older clients and legacy mode. */
games.put('/games/:id/cash-seat-sync/:userId',authMiddleware,async c=>{
 const gameId=requiredRouteParam(c.req.param('id')),userId=requiredRouteParam(c.req.param('userId'));
 if(!revisionMode(c.env)||c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1'||c.env.PKR_HISTORICAL_IMPORT_V1!=='1'||c.env.PKR_SETTLEMENT_V2!=='1')
  return c.json({error:'Reviewed offline synchronisation is not enabled. Restore the fields for individual review.',code:'REVISION_UNAVAILABLE'},503);
 const game=await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(gameId).first<{event_id:string;status:string}>();
 if(!game)return c.json({error:'Game not found'},404);
 if(!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Forbidden'},403);
 let body:ReturnType<typeof reviewedOfflineSeat>;
 try{body=reviewedOfflineSeat(await c.req.json())}catch(e){return c.json({error:e instanceof Error?e.message:'Invalid reviewed seat.'},422);}
 if(game.status!=='active')return c.json({error:'Game no longer active.',code:'GAME_CLOSED'},409);
 const result=await financialWrite(c,gameId,'native_offline_cash_sync',c.env.DB.prepare(offlineSeatSQL).bind(...offlineSeatBindings(gameId,userId,body)));
 if(result.meta.changes!==1)return c.json({error:'Seat, revision, game or settlement records changed. Review the latest server record.',code:'EDIT_CONFLICT'},409);
 const current=await c.env.DB.prepare('SELECT gp.buy_ins,gp.buy_in_total,gp.cashout,gp.seat_number,r.revision,gp.display_name FROM game_players gp JOIN game_player_revisions r ON r.game_id=gp.game_id AND r.user_id=gp.user_id WHERE gp.game_id=? AND gp.user_id=?').bind(gameId,userId).first<{buy_ins:number;buy_in_total:number;cashout:number|null;seat_number:number;revision:number;display_name:string}>();
 if(!current||current.revision!==body.expected_revision+1||current.seat_number!==body.seat_number||
    JSON.stringify([current.buy_ins,current.buy_in_total,current.cashout])!==JSON.stringify(body.after))
  return c.json({error:'The write may have succeeded, but a fresh read could not confirm it. Review the latest server record.',code:'EDIT_CONFLICT'},409);
 // One notice for the combined recorded change, not two separate events.
 c.executionCtx.waitUntil(sendPushToPlayer(c.env,game.event_id,current.display_name,{
  title:'Cash records updated',body:'Your host synchronised reviewed cash records in PKR. This is not payment confirmation.',
  data:{gameId,eventId:game.event_id,type:'cashout',notificationId:'offline-cash:'+gameId+':'+userId+':'+current.revision},
 },userId).catch(error=>console.warn('Offline cash notification failed',String(error))));
 c.header('Cache-Control','private, no-store');
 return c.json({ok:true,revision:current.revision});
});

/* ── Exact buy-in update with an atomic expected-value guard ── */
games.put('/games/:id/buyin/:userId', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const userId = requiredRouteParam(c.req.param('userId'));
  const body = await c.req.json().catch(() => null) as {
    count:number;total:number;expected_count:number;expected_total:number;
    expected_revision?:number;
  } | null;
  if (!body || typeof body !== 'object') return c.json({error:'Invalid buy-in request'},400);
  if (!Object.prototype.hasOwnProperty.call(body,'expected_count') ||
      !Object.prototype.hasOwnProperty.call(body,'expected_total')) {
    return c.json({error:'Original buy-in amounts required. Reload and review before editing.',code:'PRECONDITION_REQUIRED'},428);
  }
  const enabled=revisionMode(c.env),versionRequested=body.expected_revision;
  if(enabled&&(!Number.isSafeInteger(versionRequested)||(versionRequested as number)<0))
    return c.json({error:'Current player revision is required. Reload before editing.',
      code:'PRECONDITION_REQUIRED'},428);
  if(!enabled&&versionRequested!==undefined)
    return c.json({error:'Financial revision protection is not enabled in this environment.',
      code:'REVISION_UNAVAILABLE'},503);
  const {count,total,expected_count,expected_total} = body;
  if (![count,total,expected_count,expected_total].every(v => Number.isSafeInteger(v) && v >= 0) ||
      (count === 0 && total !== 0)) {
    return c.json({error:'Buy-in amounts must be non-negative integer cents'},400);
  }
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  if (game.status==='settled'||game.status==='cancelled') {
    return c.json({error:'Cannot edit a settled or cancelled game'},409);
  }
  // The write checks prior money and open-game status in ONE D1 statement.
  // A stale browser cannot overwrite another host's distinct edit.
  const statement=enabled
    ? c.env.DB.prepare(`
      UPDATE game_players SET buy_ins=?,buy_in_total=?
      WHERE game_id=? AND user_id=? AND buy_ins=? AND buy_in_total=?
      AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))
      AND EXISTS (SELECT 1 FROM game_player_revisions
        WHERE game_id=? AND user_id=? AND revision=?)
    `).bind(count,total,gameId,userId,expected_count,expected_total,
      gameId,gameId,userId,versionRequested)
    : c.env.DB.prepare(
      'UPDATE game_players SET buy_ins=?,buy_in_total=? ' +
      'WHERE game_id=? AND user_id=? AND buy_ins=? AND buy_in_total=? ' +
      "AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))"
    ).bind(count,total,gameId,userId,expected_count,expected_total,gameId);
  const result=await financialWrite(c,gameId,'buy_in',statement);
  const current = await c.env.DB.prepare(
    'SELECT user_id,display_name,buy_ins,buy_in_total,cashout FROM game_players WHERE game_id=? AND user_id=?'
  ).bind(gameId,userId).first<any>();
  if (!current) return c.json({error:'Player no longer exists in this game'},404);
  const version=enabled?await c.env.DB.prepare(
    'SELECT revision FROM game_player_revisions WHERE game_id=? AND user_id=?'
  ).bind(gameId,userId).first<{revision:number}>():null;
  if(enabled&&!Number.isSafeInteger(version?.revision))
    return c.json({error:'Revision ledger is not initialised.',code:'REVISION_UNAVAILABLE'},503);
  if (result.meta.changes === 0) {
    const latest = await c.env.DB.prepare('SELECT status FROM games WHERE id=?').bind(gameId).first<any>();
    if (!latest||latest.status==='settled'||latest.status==='cancelled')
      return c.json({error:'Game closed before the change could be saved',code:'GAME_CLOSED'},409);
    if (!enabled&&current.buy_ins===count&&current.buy_in_total===total)
      return c.json({ok:true,already_applied:true,buy_ins:count,buy_in_total:total});
    return c.json({
      error:'Another host changed these buy-ins. Review both amounts before retrying.',
      code:'EDIT_CONFLICT',current:{buy_ins:current.buy_ins,buy_in_total:current.buy_in_total,
        ...(enabled?{revision:version?.revision}:{})},
    },409);
  }
  if (count > 0 && total > expected_total) {
    const event = await c.env.DB.prepare('SELECT name FROM events WHERE id=?')
      .bind(game.event_id).first<{name:string}>();
    const added = '$'+((total-expected_total)/100).toFixed(0);
    const message = count > 1
      ? 'Buy-in recorded — '+added+' ($'+(total/100).toFixed(0)+' total)'
      : "Buy-in recorded — you're in for "+added;
    c.executionCtx.waitUntil(sendPushToPlayer(c.env,game.event_id,current.display_name,{
      title:event?.name||'PKR',body:message,
      data:{gameId,eventId:game.event_id,type:'buyin',
        notificationId:'buyin:'+gameId+':'+current.user_id+':'+count+':'+total},
    },current.user_id).catch(error=>{console.warn('Buy-in push dispatch failed',String(error));}));
  }
  return c.json({ok:true,buy_ins:count,buy_in_total:total,
    ...(enabled?{revision:version?.revision}:{})});
});

/* ── Exact cash-out update using null-safe compare-and-swap ── */
games.put('/games/:id/cashout/:userId', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const userId = requiredRouteParam(c.req.param('userId'));
  const body = await c.req.json().catch(() => null) as {
    cashout:number|null;expected_cashout:number|null;expected_revision?:number;
  } | null;
  if (!body || typeof body !== 'object' ||
      !Object.prototype.hasOwnProperty.call(body,'cashout')) {
    return c.json({error:'Invalid cash-out request'},400);
  }
  if (!Object.prototype.hasOwnProperty.call(body,'expected_cashout')) {
    return c.json({error:'Original cash-out amount required. Reload and review before editing.',code:'PRECONDITION_REQUIRED'},428);
  }
  const enabled=revisionMode(c.env),versionRequested=body.expected_revision;
  if(enabled&&(!Number.isSafeInteger(versionRequested)||(versionRequested as number)<0))
    return c.json({error:'Current player revision required. Reload before editing.',
      code:'PRECONDITION_REQUIRED'},428);
  if(!enabled&&versionRequested!==undefined)
    return c.json({error:'Financial revision protection is not enabled in this environment.',
      code:'REVISION_UNAVAILABLE'},503);
  const {cashout,expected_cashout} = body;
  if ((cashout!==null&&(!Number.isSafeInteger(cashout)||cashout<0)) ||
      (expected_cashout!==null&&(!Number.isSafeInteger(expected_cashout)||expected_cashout<0))) {
    return c.json({error:'Cash-out must be null or non-negative integer cents'},400);
  }
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?')
    .bind(gameId).first<{event_id:string;status:string}>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  if (game.status==='settled'||game.status==='cancelled')
    return c.json({error:'Cannot edit a settled or cancelled game'},409);

  // IS ? makes both NULL -> NULL and cents -> cents comparisons atomic.
  const statement=enabled
    ? c.env.DB.prepare(`
      UPDATE game_players SET cashout=?
      WHERE game_id=? AND user_id=? AND cashout IS ?
      AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))
      AND EXISTS (SELECT 1 FROM game_player_revisions
        WHERE game_id=? AND user_id=? AND revision=?)
    `).bind(cashout,gameId,userId,expected_cashout,gameId,
      gameId,userId,versionRequested)
    : c.env.DB.prepare(
      'UPDATE game_players SET cashout=? WHERE game_id=? AND user_id=? AND cashout IS ? ' +
      "AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))"
    ).bind(cashout,gameId,userId,expected_cashout,gameId);
  const result=await financialWrite(c,gameId,'cash_out',statement);
  const version=enabled?await c.env.DB.prepare(
    'SELECT revision FROM game_player_revisions WHERE game_id=? AND user_id=?'
  ).bind(gameId,userId).first<{revision:number}>():null;
  if(enabled&&!Number.isSafeInteger(version?.revision))
    return c.json({error:'Revision ledger is not initialised.',code:'REVISION_UNAVAILABLE'},503);
  if (result.meta.changes === 0) {
    const current = await c.env.DB.prepare('SELECT cashout FROM game_players WHERE game_id=? AND user_id=?')
      .bind(gameId,userId).first<{cashout:number|null}>();
    if (!current) return c.json({error:'Player no longer exists in this game'},404);
    const latest = await c.env.DB.prepare('SELECT status FROM games WHERE id=?').bind(gameId).first<any>();
    if (!latest||latest.status==='settled'||latest.status==='cancelled')
      return c.json({error:'Game closed before the change could be saved',code:'GAME_CLOSED'},409);
    if(!enabled&&current.cashout===cashout) return c.json({ok:true,already_applied:true,cashout});
    return c.json({
      error:'Another host changed this cash-out. Review both amounts before retrying.',
      code:'EDIT_CONFLICT',current:{cashout:current.cashout,
        ...(enabled?{revision:version?.revision}:{})},
    },409);
  }
  if(result.meta.changes>0 && cashout!==null){
    const player=await c.env.DB.prepare(
      'SELECT display_name,buy_in_total FROM game_players WHERE game_id=? AND user_id=?'
    ).bind(gameId,userId).first<{display_name:string;buy_in_total:number}>();
    if(player?.display_name){
      const formatCents=(n:number)=>String.fromCharCode(36)+(n/100).toFixed(2);
      const invested=Number.isSafeInteger(player.buy_in_total)?player.buy_in_total:0;
      const balance=cashout-invested;
      const balanceText=(balance<0?'-':'+')+formatCents(Math.abs(balance));
      c.executionCtx.waitUntil(sendPushToPlayer(c.env,game.event_id,player.display_name,{
        title:'Cash-out '+(expected_cashout===null?'recorded':'updated')+' — '+formatCents(cashout),
        body:'Saved in PKR. Net: '+balanceText+'. This is not payment confirmation.',
        data:{gameId,eventId:game.event_id,type:'cashout',
          notificationId:'cashout:'+gameId+':'+userId+':'+cashout},
      },userId).catch((error)=>{console.warn('Cash-out notification failed',String(error));}));
    }
  }
  return c.json({ok:true,cashout,
    ...(enabled?{revision:version?.revision}:{})});
});

// Legacy incremental buy-in is deliberately fail-closed: a duplicated request
// after an HTTP timeout must never charge or count a second buy-in.
// Use the conditional absolute PUT endpoint, with original values, instead.
games.post('/games/:id/buyin/:userId', authMiddleware, async (c) => {
  return c.json({
    error:'Unprotected incremental buy-ins are disabled. Refresh the app and use the guarded buy-in update.',
    code:'PRECONDITION_REQUIRED',
  },428);
});

games.post('/games/:id/cashout/:userId', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const userId = requiredRouteParam(c.req.param('userId'));
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (game.status==='settled' || game.status==='cancelled') {
    return c.json({error:'Cannot edit a settled or cancelled game'},409);
  }
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  const { cashout } = await c.req.json<{cashout:number}>();
  if (!Number.isSafeInteger(cashout) || cashout < 0) return c.json({error:'Cashout must be integer cents'},400);
  // Legacy POST can only record the FIRST cash-out. Unlike the guarded PUT,
  // it carries no expected amount, so it must never overwrite a recorded value.
  const result = await financialWrite(c,gameId,'legacy_first_cash_out',c.env.DB.prepare(
    'UPDATE game_players SET cashout=? WHERE game_id=? AND user_id=? AND cashout IS NULL ' +
    "AND EXISTS (SELECT 1 FROM games WHERE id=? AND status NOT IN ('settled','cancelled'))"
  ).bind(cashout,gameId,userId,gameId),2);
  if (result.meta.changes === 0) {
    const current = await c.env.DB.prepare(
      'SELECT cashout FROM game_players WHERE game_id=? AND user_id=?'
    ).bind(gameId,userId).first<{cashout:number|null}>();
    if (!current) return c.json({error:'Player not found'},404);
    const latest = await c.env.DB.prepare('SELECT status FROM games WHERE id=?').bind(gameId).first<any>();
    if (!latest||latest.status==='settled'||latest.status==='cancelled')
      return c.json({error:'Game has closed; review before editing',code:'GAME_CLOSED'},409);
    if (current.cashout!==cashout)
      return c.json({
        error:'Cash-out already exists. Review it and use a conditional correction instead.',
        code:'EDIT_CONFLICT',current:{cashout:current.cashout},
      },409);
  }
  const players = await c.env.DB.prepare('SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST,created_at ASC').bind(gameId).all();
  const player = players.results.find((p:any) => p.user_id===userId) as any;
  if (player && result.meta.changes > 0 && cashout != null) {
    const evData2 = await c.env.DB.prepare('SELECT name, buy_in FROM events WHERE id=?').bind(game.event_id).first<{name:string; buy_in:number}>();
    const totalBuyIn = player.buy_in_total || ((player.buy_ins||1) * (evData2?.buy_in||0));
    const net2 = cashout - totalBuyIn;
    const netStr = net2 > 0 ? `+$${(net2/100).toFixed(0)}` : net2 < 0 ? `-$${Math.abs(net2/100).toFixed(0)}` : 'even';
    c.executionCtx.waitUntil(sendPushToPlayer(c.env, game.event_id, player.display_name, {
      title: `Cashed out $${(cashout/100).toFixed(0)} — ${evData2?.name||'PKR'}`,
      body: `Net: ${netStr} (bought in $${(totalBuyIn/100).toFixed(0)})`,
      data: { gameId, eventId: game.event_id, type: 'cashout',
        notificationId:'cashout:'+gameId+':'+userId+':'+cashout },
    },userId).catch((error)=>{console.warn('Cash-out notification failed',String(error));}));
  }
  return c.json({ok:true, players:players.results});
});

/* ── Event known players (quick-select) ── */
games.get('/events/:eventId/players', authMiddleware, async (c) => {
  const eventId = requiredRouteParam(c.req.param('eventId'));
  if (!await requireEventRole(c,eventId,'member')) return c.json({error:'Forbidden'},403);
  const players = await c.env.DB.prepare('SELECT id,event_id,display_name,user_id,games_played,created_at FROM event_players WHERE event_id=? ORDER BY games_played DESC').bind(eventId).all();
  return c.json(players.results);
});

/* ═══════════════════════════════════════════
   PLAYER LINK / UNLINK
═══════════════════════════════════════════ */

games.put('/games/:id/players/:userId/link', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const userId = requiredRouteParam(c.req.param('userId'));
  const { real_user_id } = await c.req.json<{real_user_id:string}>();
  if (!real_user_id) return c.json({error:'real_user_id required'},400);
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (game.status==='settled' || game.status==='cancelled') {
    return c.json({error:'Cannot change player identity in a closed game'},409);
  }
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  const verified=await c.env.DB.prepare(
    'SELECT user_id FROM event_members WHERE event_id=? AND user_id=?'
  ).bind(game.event_id,real_user_id).first();
  if(!verified)return c.json({error:'Select an approved member of this room'},403);
  const linked=await financialWrite(c,gameId,'link_player',c.env.DB.prepare(
    'UPDATE game_players SET user_id=? WHERE game_id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM game_players WHERE game_id=? AND user_id=?)'
  ).bind(real_user_id,gameId,userId,gameId,real_user_id),2);
  if(linked.meta.changes!==1)return c.json({error:'Player no longer matches this seat or member already seated'},409);
  const player = await c.env.DB.prepare('SELECT display_name FROM game_players WHERE game_id=? AND user_id=?').bind(gameId,real_user_id).first<any>();
  if (player?.display_name) {
    await c.env.DB.prepare('UPDATE event_players SET user_id=? WHERE event_id=? AND display_name=?').bind(real_user_id,game.event_id,player.display_name).run();
  }
  const players = await c.env.DB.prepare('SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST').bind(gameId).all();
  return c.json({ok:true, players:players.results});
});

games.put('/games/:id/players/:userId/unlink', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const userId = requiredRouteParam(c.req.param('userId'));
  const game = await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (game.status==='settled' || game.status==='cancelled') {
    return c.json({error:'Cannot change player identity in a closed game'},409);
  }
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);
  const newUserId = 'manual_' + crypto.randomUUID();
  await financialWrite(c,gameId,'unlink_player',c.env.DB.prepare('UPDATE game_players SET user_id=? WHERE game_id=? AND user_id=?').bind(newUserId,gameId,userId),2);
  const players = await c.env.DB.prepare('SELECT * FROM game_players WHERE game_id=? ORDER BY seat_number ASC NULLS LAST').bind(gameId).all();
  return c.json({ok:true, players:players.results});
});

/* ═══════════════════════════════════════════
   SETTLEMENT
═══════════════════════════════════════════ */

games.post('/games/:id/settle', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const body = await c.req.json().catch(() => null) as SettleRequest | null;
  if (!body || typeof body !== 'object') return c.json({error:'Invalid settlement request'},400);
  const { idempotency_key, results } = body;
  if (typeof idempotency_key !== 'string' || !idempotency_key.trim() || idempotency_key.length > 200) {
    return c.json({error:'A valid idempotency_key is required'},400);
  }
  if (!Array.isArray(results) || results.length < 2) {
    return c.json({error:'At least two player results are required'},400);
  }

  const game = await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Game not found'},404);
  if (!await requireEventRole(c,game.event_id,'cohost')) return c.json({error:'Forbidden'},403);

  // Scope idempotency to this game, and only reveal cached results to its host/cohost.
  // A key reused for another game must never expose that game's private payload.
  const cached = await c.env.DB.prepare(
    'SELECT game_id,payload_json FROM settlements WHERE idempotency_key=?'
  ).bind(idempotency_key).first<{game_id:string;payload_json:string}>();
  if (cached && cached.game_id !== gameId) {
    return c.json({error:'Idempotency key has already been used for a different game'},409);
  }
  if (game.status === 'settled') {
    if (cached) return c.json({...JSON.parse(cached.payload_json),cached:true});
    const existing = await c.env.DB.prepare('SELECT id,created_at FROM settlements WHERE game_id=?')
      .bind(gameId).first<{id:string;created_at:number}>();
    return c.json({
      error:'Game already settled',
      already_settled: true,
      settlement_id: existing?.id,
      settled_at: existing?.created_at,
    }, 409);
  }
  if (game.status === 'cancelled') {
    return c.json({error:'Cannot settle a cancelled game'},409);
  }
  if (cached) return c.json({error:'Previous settlement state must be reviewed'},409);

  const eventData = await c.env.DB.prepare('SELECT buy_in FROM events WHERE id=?')
    .bind(game.event_id).first<{buy_in:number}>();
  let positions;
  let variance;
  try {
    ({ positions, variance } = prepareSettlementPositions(results, eventData?.buy_in ?? 0));
  } catch (error) {
    if (error instanceof SettlementValidationError) {
      return c.json({ error: error.message, ...error.detail }, error.status);
    }
    throw error;
  }
  const transfers = minimumTransfers(positions);
  const sid = generateId();
  const now = Math.floor(Date.now()/1000);
  const resultsToken = generateId();
  const carried = (await c.env.DB.prepare('SELECT from_user,to_user,amount,paid_at FROM paid_carryover WHERE game_id=?').bind(gameId).all<any>()).results;
  const paidAt = (t:any) => { const m = carried.find((x:any)=>x.from_user===t.from && x.to_user===t.to && x.amount===t.amount); return m ? (m.paid_at||now) : null; };
  const payload = { settlement_id:sid, game_id:gameId, results:positions, transfers, variance, settled_at:now, results_token:resultsToken };

  try {
  await financialBatch(c,gameId,'settle_game',[
    c.env.DB.prepare('INSERT INTO settlements(id,game_id,idempotency_key,payload_json) VALUES(?,?,?,?)')
      .bind(sid,gameId,idempotency_key,JSON.stringify(payload)),
    c.env.DB.prepare("UPDATE games SET status='settled',results_token=?,variance=? WHERE id=?").bind(resultsToken,variance,gameId),
    ...positions.map((p:any) => c.env.DB.prepare(`
      INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout,net,settled_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,unixepoch())
      ON CONFLICT(game_id,display_name) DO UPDATE SET
        user_id=excluded.user_id, buy_ins=excluded.buy_ins, buy_in_total=excluded.buy_in_total, cashout=excluded.cashout, net=excluded.net, settled_at=excluded.settled_at
    `).bind(gameId,p.user_id,p.display_name,p.buy_ins,p.buy_in_total??0,p.cashout??0,p.net,now)),
    ...transfers.map(t => c.env.DB.prepare('INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount,from_name,to_name,status,paid_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(generateId(),gameId,t.from,t.to,t.amount,t.from_name||null,t.to_name||null,paidAt(t)?'paid':'owed',paidAt(t))),
    c.env.DB.prepare('DELETE FROM paid_carryover WHERE game_id=?').bind(gameId),
  ]);
  } catch(batchErr:any) {
    console.error('Settle batch error:', batchErr?.message, JSON.stringify(positions));
    if (/settlements\.game_id/i.test(batchErr?.message||'')) return c.json({error:'Game already settled', already_settled:true}, 409);
    return c.json({error:'Settlement failed: ' + (batchErr?.message||'unknown'), positions}, 500);
  }

  await rebuildLeaderboard(c.env.DB, game.event_id);

  await c.env.DB.batch(positions.map(p =>
    c.env.DB.prepare(`
      INSERT INTO event_players(id,event_id,display_name,games_played) VALUES(?,?,?,1)
      ON CONFLICT(event_id,display_name) DO UPDATE SET games_played=games_played+1
    `).bind(generateId(),game.event_id,p.display_name)
  ));

  const event = await c.env.DB.prepare('SELECT name FROM events WHERE id=?').bind(game.event_id).first<{name:string}>();
  // Settlement V2 deliberately waits for the host to dispatch individual
  // payment requests from the game summary after saving and ending the game.
  // Keep the legacy results announcement unchanged when V2 is disabled.
  if(c.env.PKR_SETTLEMENT_V2!=='1') c.executionCtx.waitUntil((async () => {
    for (const p of positions) {
      const netCents = p.net || 0;
      const netStr = netCents > 0 ? `+$${(netCents/100).toFixed(0)}` : netCents < 0 ? `-$${(Math.abs(netCents)/100).toFixed(0)}` : '$0';
      const emoji = netCents > 0 ? '🟢' : netCents < 0 ? '🔴' : '⚪';
      await sendPushToPlayer(c.env, game.event_id, p.display_name, {
        title: `${emoji} Game Settled — ${netStr}`,
        body: `${p.display_name}: cashed $${(p.cashout/100).toFixed(0)}, net ${netStr}. Check results!`,
        data: { gameId, eventId: game.event_id, type: 'game_settled', results_token: resultsToken },
      }).catch(() => {});
    }
    await sendPushToEvent(c.env, game.event_id, {
      title: `✅ ${event?.name||'PKR'} — Game Settled`,
      body: 'Results are in. Check the leaderboard!',
      data: { gameId, eventId: game.event_id, type: 'game_settled', results_token: resultsToken },
    });
  })());

  return c.json(payload,201);
});

// Native close uses the complete saved cash-game roster, not inferred results.
// All reviewed row and game-state checks run in the settlement transaction.
games.post('/games/:id/reopen-reviewed',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(c.env.PKR_SETTLEMENT_V2!=='1'||c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1'||c.env.PKR_HISTORICAL_IMPORT_V1!=='1')
  return c.json({error:'Audited corrections are unavailable.'},503);
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'host'))return c.json({error:'Only the club host can reopen cash results.'},403);
 const body=await c.req.json().catch(()=>null) as {results_token?:unknown}|null;
 if(typeof body?.results_token!=='string'||!body.results_token)return c.json({error:'Review the saved result first.'},400);
 const db=c.env.DB;
 try{
  await financialBatch(c,id,'reopen_game',[
   db.prepare(reopenGuard).bind(id,body.results_token,id),
   db.prepare(`UPDATE event_players SET games_played=MAX(0,games_played-1)
    WHERE event_id=? AND display_name IN(SELECT display_name FROM game_players WHERE game_id=? AND buy_ins>0)`).bind(game.event_id,id),
   db.prepare('DELETE FROM settlement_transfers WHERE game_id=?').bind(id),
   db.prepare('DELETE FROM settlements WHERE game_id=?').bind(id),
   db.prepare('UPDATE game_players SET net=NULL,settled_at=NULL WHERE game_id=?').bind(id),
   db.prepare("UPDATE games SET status='active',results_token=NULL,variance=NULL WHERE id=?").bind(id)
  ],3);
 }catch{return c.json({error:'Refresh results. Only unpaid cash games before collection can be reopened.'},409)}
 try{await rebuildLeaderboard(db,game.event_id)}catch{console.warn('PKR leaderboard cache refresh deferred')}
 return c.json({ok:true,game_id:id});
});

games.post('/games/:id/settle-saved',authMiddleware,async c=>{
 const gameId=requiredRouteParam(c.req.param('id'));
 if(c.env.PKR_SETTLEMENT_V2!=='1'||c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1'||c.env.PKR_HISTORICAL_IMPORT_V1!=='1')
  return c.json({error:'Reviewed native settlement is not enabled on this server.'},503);
 const game=await c.env.DB.prepare('SELECT id,event_id,status FROM games WHERE id=?').bind(gameId).first<{id:string;event_id:string;status:string}>();
 if(!game)return c.json({error:'Game not found'},404);
 if(!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Forbidden'},403);
 const body=await c.req.json().catch(()=>null) as {idempotency_key?:unknown;expected?:unknown}|null;
 const request=body?.idempotency_key;
 if(typeof request!=='string'||!/^native-close-[A-Za-z0-9_-]{16,160}$/.test(request))return c.json({error:'Valid reviewed close request ID required.'},400);
 const cached=await c.env.DB.prepare('SELECT game_id,payload_json FROM settlements WHERE idempotency_key=?').bind(request).first<{game_id:string;payload_json:string}>();
 if(cached){
  if(cached.game_id===gameId&&game.status==='settled')return c.json({...JSON.parse(cached.payload_json),cached:true});
  return c.json({error:'This settlement request has already been used.'},409);
 }
 if(game.status!=='active')return c.json({error:'Only an active saved cash game can be closed.'},409);
 let review:ReturnType<typeof reviewedCashPositions>;
 try{review=reviewedCashPositions(body?.expected);}catch(e){return c.json({error:e instanceof Error?e.message:'Review all saved results.'},422);}
 const positions=review.positions,transfers=minimumTransfers(positions),now=Math.floor(Date.now()/1000);
 const sid=generateId(),token=generateId();
 const evidence=await c.env.DB.prepare('SELECT ('+receiptsSQL+') AS evidence').bind(gameId).first<string>('evidence');
 if(!evidence)return c.json({error:'Payment evidence unavailable.'},409);
 let paid:(number|null)[];
 try{paid=matchReceipts(JSON.parse(evidence) as PaidRecord[],transfers)}
 catch{return c.json({error:'A previous payment no longer matches the reviewed amounts. Reconcile before closing.'},409)}
 const payload={settlement_id:sid,game_id:gameId,results:positions,transfers,variance:0,settled_at:now,results_token:token};
 // A NULL idempotency key violates the existing NOT NULL constraint, rolling
 // back the entire D1 batch on stale rows, incomplete hands or changed state.
 // Reopened paid carryovers require separate review, never discard them.
 try{
  await financialBatch(c,gameId,'native_settle_saved',[
   c.env.DB.prepare(`
    INSERT INTO settlements(id,game_id,idempotency_key,payload_json)
    VALUES(?,?,CASE WHEN
     EXISTS(SELECT 1 FROM games WHERE id=? AND status='active')
     AND NOT EXISTS(SELECT 1 FROM tournament_state WHERE game_id=?)
     AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
     AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
     AND (${receiptsSQL})=?
     AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
     AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
     AND (SELECT COUNT(*) FROM game_players WHERE game_id=?)=?
     AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
      SELECT 1 FROM game_players gp WHERE gp.game_id=?
      AND gp.user_id=json_extract(j.value,'$.user_id')
      AND gp.display_name=json_extract(j.value,'$.display_name')
      AND gp.seat_number IS json_extract(j.value,'$.seat_number')
      AND gp.buy_ins=json_extract(j.value,'$.buy_ins')
      AND gp.buy_in_total=json_extract(j.value,'$.buy_in_total')
      AND gp.cashout IS json_extract(j.value,'$.cashout')
      AND gp.net IS NULL AND gp.settled_at IS NULL
     )) THEN ? ELSE NULL END,?)
   `).bind(sid,gameId,gameId,gameId,gameId,gameId,gameId,evidence,gameId,gameId,gameId,review.snapshot.length,JSON.stringify(review.snapshot),gameId,request,JSON.stringify(payload)),
   c.env.DB.prepare("UPDATE games SET status='settled',results_token=?,variance=0 WHERE id=?").bind(token,gameId),
   ...positions.map(p=>c.env.DB.prepare('UPDATE game_players SET net=?,settled_at=? WHERE game_id=? AND user_id=?').bind(p.net,now,gameId,p.user_id)),
   ...transfers.map((t,i)=>c.env.DB.prepare("INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount,from_name,to_name,status,paid_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(generateId(),gameId,t.from,t.to,t.amount,t.from_name,t.to_name,paid[i]===null?'owed':'paid',paid[i])),
   c.env.DB.prepare('DELETE FROM paid_carryover WHERE game_id=?').bind(gameId),
   ...positions.map(p=>c.env.DB.prepare('INSERT INTO event_players(id,event_id,display_name,games_played) VALUES(?,?,?,1) ON CONFLICT(event_id,display_name) DO UPDATE SET games_played=games_played+1').bind(generateId(),game.event_id,p.display_name))
  ]);
 }catch{
  console.warn('PKR reviewed close transaction not confirmed');
  return c.json({error:'Settlement was not confirmed. Refresh the game. Check changed seats, incomplete hands, or a reopened paid settlement before retrying.',code:'REVIEWED_SETTLEMENT_CONFLICT'},409);
 }
 try{await rebuildLeaderboard(c.env.DB,game.event_id);}catch{console.warn('PKR leaderboard cache refresh deferred');}
 c.header('Cache-Control','private, no-store');
 return c.json(payload,201);
});


/* Reviewed native tournament administration. All writes record observed
   events only, use existing membership/plan checks, and are snapshot-bound. */
const nativeTournamentReady=(env:Env)=>env.PKR_SETTLEMENT_V2==='1'&&env.PKR_FINANCIAL_ACTOR_AUDIT==='1'&&env.PKR_HISTORICAL_IMPORT_V1==='1';
games.get('/games/:id/tournament/native-review',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(!nativeTournamentReady(c.env))return c.json({error:'Reviewed tournament administration is not enabled.'},503);
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host access required.'},403);
 try{
  const review=await readTournamentSnapshot(c.env.DB,id);
  if(!review||review.snapshot.event_id!==game.event_id)return c.json({error:'Saved tournament not found.'},404);
  const s=review.snapshot;
  c.header('Cache-Control','private, no-store');
  return c.json({game_id:id,event_id:s.event_id,game_status:s.status,state_status:s.state!.status,seats:s.seats,review_id:review.review_id,config:configOf(s),players:s.players.map(({user_id,display_name,seat_number,buy_ins,buy_in_total,cashout})=>({user_id,display_name,seat_number,buy_ins,buy_in_total,cashout})),...reviewReadiness(s)});
 }catch{return c.json({error:'Saved tournament records require review.'},409)}
});
games.post('/games/:id/tournament/native-setup',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(!nativeTournamentReady(c.env))return c.json({error:'Reviewed tournament administration is not enabled.'},503);
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host access required.'},403);
 const owner=await c.env.DB.prepare('SELECT host_id FROM events WHERE id=?').bind(game.event_id).first<{host_id:string}>();
 const plan=owner?await getPlanStatus(c.env.DB,owner.host_id):null;
 if(!plan?.is_active||!['pro','lifetime'].includes(plan.plan))return c.json({error:'An active Pro subscription is required.',code:'UPGRADE_REQUIRED'},402);
 const body=await c.req.json().catch(()=>null) as {review_id?:unknown;config?:unknown}|null;
 const config=validatedTournamentPreset(body?.config);
 if(!config||config.payout_structure.length>15||config.rebuy_allowed&&config.rebuy_levels>config.levels.length||
 config.format==='freezeout'&&(config.rebuy_allowed||config.addon_allowed))return c.json({error:'Review the saved structure and entry settings.'},400);
 try{
  const r=await readTournamentSnapshot(c.env.DB,id);
  if(!r||r.snapshot.event_id!==game.event_id||body?.review_id!==r.review_id||config.payout_structure.length>r.snapshot.seats)throw Error('Review changed.');
  setupReady(r.snapshot);
  // Starting chips is NOT NULL. A stale full snapshot therefore aborts
  // the entire transaction, including the replacement blind levels.
  await financialBatch(c,id,'native_tournament_setup',[
   c.env.DB.prepare(`
    INSERT INTO tournament_state(game_id,status,current_level,starting_chips,buy_in_amount,rebuy_allowed,rebuy_levels,addon_allowed,addon_chips,payout_structure,total_chips_in_play)
    VALUES(?,'setup',1,CASE WHEN (${tournamentSnapshotSQL})=? THEN ? ELSE NULL END,?,?,?,?,?,?,0)
    ON CONFLICT(game_id) DO UPDATE SET starting_chips=excluded.starting_chips,buy_in_amount=excluded.buy_in_amount,rebuy_allowed=excluded.rebuy_allowed,rebuy_levels=excluded.rebuy_levels,addon_allowed=excluded.addon_allowed,addon_chips=excluded.addon_chips,payout_structure=excluded.payout_structure
   `).bind(id,id,r.raw,config.starting_chips,config.buy_in_amount,config.rebuy_allowed?1:0,config.rebuy_levels,config.addon_allowed?1:0,config.addon_chips,JSON.stringify(config.payout_structure)),
   c.env.DB.prepare('DELETE FROM tournament_levels WHERE game_id=?').bind(id),
   ...config.levels.map(l=>c.env.DB.prepare('INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break) VALUES(?,?,?,?,?,?,?,?)').bind(generateId(),id,l.level_num,l.small_blind,l.big_blind,l.ante,l.duration_secs,l.is_break?1:0))
  ]);
  return c.json({ok:true});
 }catch{return c.json({error:'Configuration was not confirmed. Refresh the complete saved review before retrying.',code:'TOURNAMENT_REVIEW_CONFLICT'},409)}
});
games.post('/games/:id/tournament/native-seat',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(!nativeTournamentReady(c.env))return c.json({error:'Reviewed tournament administration is not enabled.'},503);
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host access required.'},403);
 const body=await c.req.json().catch(()=>null) as {review_id?:unknown;user_id?:unknown;seat_number?:unknown}|null;
 if(typeof body?.user_id!=='string'||!body.user_id||body.user_id.length>256||typeof body.seat_number!=='number'||!Number.isSafeInteger(body.seat_number)||body.seat_number<1||body.seat_number>15)return c.json({error:'Choose an approved member and vacant seat.'},400);
 try{
  const r=await readTournamentSnapshot(c.env.DB,id);
  if(!r||r.snapshot.event_id!==game.event_id||r.review_id!==body.review_id||body.seat_number>r.snapshot.seats)throw Error('Review changed.');
  entryReady(r.snapshot);
  const result=await financialWrite(c,id,'native_tournament_seat',c.env.DB.prepare(`
   INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total)
   SELECT ?,u.id,u.name,?,0,0 FROM users u JOIN event_members m ON m.user_id=u.id AND m.event_id=?
   WHERE u.id=? AND length(trim(u.name)) BETWEEN 1 AND 120 AND u.name=trim(u.name)
   AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=? AND (p.user_id=u.id OR p.display_name=u.name COLLATE NOCASE OR p.seat_number=?))
   AND (${tournamentSnapshotSQL})=?
  `).bind(id,body.seat_number,game.event_id,body.user_id,id,body.seat_number,id,r.raw));
  if(result.meta.changes!==1)throw Error('Seat changed.');
  return c.json({ok:true});
 }catch{return c.json({error:'Seat assignment was not confirmed. Refresh before retrying.',code:'TOURNAMENT_REVIEW_CONFLICT'},409)}
});
games.post('/games/:id/tournament/native-entry',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(!nativeTournamentReady(c.env))return c.json({error:'Reviewed tournament administration is not enabled.'},503);
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host access required.'},403);
 const body=await c.req.json().catch(()=>null) as {review_id?:unknown;user_id?:unknown;registered?:unknown}|null;
 if(typeof body?.user_id!=='string'||!body.user_id||body.user_id.length>256||typeof body.registered!=='boolean')return c.json({error:'Choose a saved participant and confirm the entry record.'},400);
 try{
  const r=await readTournamentSnapshot(c.env.DB,id);
  if(!r||r.snapshot.event_id!==game.event_id||r.review_id!==body.review_id)throw Error('Review changed.');
  const config=entryReady(r.snapshot),p=r.snapshot.players.find(x=>x.user_id===body.user_id);
  if(!p||body.registered&&(p.seat_number===null||p.buy_ins!==0)||!body.registered&&p.buy_ins!==1)throw Error('Entry changed.');
  const result=await financialWrite(c,id,'native_tournament_entry',c.env.DB.prepare(`
   UPDATE game_players SET buy_ins=?,buy_in_total=?
   WHERE game_id=? AND user_id=? AND (${tournamentSnapshotSQL})=?
  `).bind(body.registered?1:0,body.registered?config.buy_in_amount:0,id,p.user_id,id,r.raw));
  if(result.meta.changes!==1)throw Error('Entry changed.');
  return c.json({ok:true});
 }catch{return c.json({error:'Entry record was not confirmed. Refresh before retrying.',code:'TOURNAMENT_REVIEW_CONFLICT'},409)}
});
games.post('/games/:id/tournament/native-close',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 if(!nativeTournamentReady(c.env))return c.json({error:'Reviewed tournament administration is not enabled.'},503);
 const game=await c.env.DB.prepare('SELECT event_id,status FROM games WHERE id=?').bind(id).first<{event_id:string;status:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host access required.'},403);
 const body=await c.req.json().catch(()=>null) as {review_id?:unknown;idempotency_key?:unknown}|null;
 const key=body?.idempotency_key;
 if(typeof key!=='string'||!/^native-tournament-[A-Za-z0-9_-]{16,160}$/.test(key)||typeof body?.review_id!=='string'||!(/^[a-f0-9]{64}$/).test(body.review_id))return c.json({error:'A reviewed request and confirmation ID are required.'},400);
 const cached=await c.env.DB.prepare('SELECT game_id,payload_json FROM settlements WHERE idempotency_key=?').bind(key).first<{game_id:string;payload_json:string}>();
 if(cached){
  if(cached.game_id===id&&game.status==='settled'){
   const saved=JSON.parse(cached.payload_json);if(saved.review_id===body.review_id)return c.json({...saved,cached:true});
  }
  return c.json({error:'This review request has already been used.'},409);
 }
 try{
  const r=await readTournamentSnapshot(c.env.DB,id);
  if(!r||r.snapshot.event_id!==game.event_id||r.review_id!==body.review_id)throw Error('Review changed.');
  const review=reviewedTournamentPositions(r.snapshot),positions=review.positions,transfers=minimumTransfers(positions);
  const sid=generateId(),token=generateId(),now=Math.floor(Date.now()/1000);
  const payload={settlement_id:sid,game_id:id,review_id:r.review_id,results:positions,transfers,variance:0,settled_at:now,results_token:token};
  // A NOT NULL constraint aborts the entire batch if a recorded row, hand,
  // clock, carryover, finishing order, roster or prior closure changes.
  await financialBatch(c,id,'native_tournament_close',[
   c.env.DB.prepare(`
    INSERT INTO settlements(id,game_id,idempotency_key,payload_json)
    VALUES(?,?,CASE WHEN (${tournamentSnapshotSQL})=? THEN ? ELSE NULL END,?)
   `).bind(sid,id,id,r.raw,key,JSON.stringify(payload)),
   c.env.DB.prepare("UPDATE games SET status='settled',results_token=?,variance=0 WHERE id=?").bind(token,id),
   ...positions.map(p=>c.env.DB.prepare('UPDATE game_players SET buy_ins=?,buy_in_total=?,cashout=?,net=?,settled_at=? WHERE game_id=? AND user_id=?').bind(p.buy_ins,p.buy_in_total,p.cashout,p.net,now,id,p.user_id)),
   ...transfers.map(t=>c.env.DB.prepare("INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount,from_name,to_name,status,paid_at) VALUES(?,?,?,?,?,?,?,'owed',NULL)").bind(generateId(),id,t.from,t.to,t.amount,t.from_name,t.to_name)),
   ...positions.map(p=>c.env.DB.prepare('INSERT INTO event_players(id,event_id,display_name,games_played) VALUES(?,?,?,1) ON CONFLICT(event_id,display_name) DO UPDATE SET games_played=games_played+1').bind(generateId(),game.event_id,p.display_name))
  ]);
  try{await rebuildLeaderboard(c.env.DB,game.event_id)}catch{console.warn('PKR leaderboard cache refresh deferred')}
  c.header('Cache-Control','private, no-store');
  return c.json(payload,201);
 }catch{return c.json({error:'Final results were not confirmed. Refresh the saved review, including receipts, hands and finishing positions.',code:'TOURNAMENT_REVIEW_CONFLICT'},409)}
});

/* ── UNSETTLE ── */
games.post('/games/:id/unsettle', authMiddleware, async (c) => {
  const gameId = requiredRouteParam(c.req.param('id'));
  const game = await c.env.DB.prepare('SELECT * FROM games WHERE id=?').bind(gameId).first<any>();
  if (!game) return c.json({error:'Not found'},404);
  if (!await requireEventRole(c,game.event_id,'host')) return c.json({error:'Only host can unsettle'},403);
  if (game.status !== 'settled') return c.json({error:'Game is not settled'},400);
  if(c.env.PKR_HISTORICAL_IMPORT_V1==='1'&&await c.env.DB.prepare('SELECT game_id FROM pkr_historical_imports WHERE game_id=?').bind(gameId).first())
    return c.json({error:'Imported historical results are locked. Review the original source through a separate audited correction.',code:'HISTORICAL_IMPORT_LOCKED'},409);

  await financialBatch(c,gameId,'reopen_game',[
    c.env.DB.prepare('DELETE FROM settlements WHERE game_id=?').bind(gameId),
    c.env.DB.prepare('DELETE FROM paid_carryover WHERE game_id=?').bind(gameId),
    c.env.DB.prepare("INSERT INTO paid_carryover(game_id,from_user,to_user,amount,paid_at) SELECT game_id,from_user,to_user,amount,paid_at FROM settlement_transfers WHERE game_id=? AND status='paid'").bind(gameId),
    c.env.DB.prepare('DELETE FROM settlement_transfers WHERE game_id=?').bind(gameId),
    c.env.DB.prepare('UPDATE game_players SET cashout=NULL,net=NULL,settled_at=NULL WHERE game_id=?').bind(gameId),
    c.env.DB.prepare("UPDATE games SET status='active',results_token=NULL WHERE id=?").bind(gameId),
  ],3);

  await rebuildLeaderboard(c.env.DB, game.event_id);

  return c.json({ok:true, message:'Game unsettled. You can now modify players and re-settle.'});
});

/* ═══════════════════════════════════════════
   LEADERBOARD — always rebuilt from source data
═══════════════════════════════════════════ */

async function rebuildLeaderboard(db: D1Database, eventId: string) {
  // The cached table and the read-only API share the same canonical identity
  // resolver. Existing settled-game results are never modified.
  const {leaders}=await computeRoomLeaderboard(db,eventId);
  await db.batch([
    db.prepare('DELETE FROM leaderboard WHERE event_id=?').bind(eventId),
    ...leaders.map(p=>db.prepare(
      'INSERT INTO leaderboard(event_id,user_id,display_name,games_played,games_won,total_net,biggest_win,biggest_loss,last_played) '+
      'VALUES(?,?,?,?,?,?,?,?,?)'
    ).bind(eventId,p.user_id,p.display_name,p.games_played,p.games_won,p.total_net,p.biggest_win,p.biggest_loss,p.last_played)),
  ]);
}

/* ═══════════════════════════════════════════
   MINIMUM TRANSFERS ALGORITHM
═══════════════════════════════════════════ */

export default games;