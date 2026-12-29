import {Hono} from 'hono';
import type {Env} from '../types';
import {authMiddleware,requireEventRole} from '../middleware';
import {requiredRouteParam} from '../route-params';
import {advancedTournamentReady} from '../host-feature-release';
import {applyCommand,clockCommandOf,clockOf,commandOf,emptyClock,emptySnapshot,nextClock,snapshotOf,viewOf,type View,type Player} from '../tournament-advanced';
const advanced=new Hono<{Bindings:Env}>();
const enabled=advancedTournamentReady;
type GameRow={id:string;event_id:string;status:string;host_id:string;tournament_status:string;results_token:string|null};
type RosterRow={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total:number|null;cashout:number|null;net:number|null;settled_at:number|null};
type SettlementRow={id:string;payload_json:string};
type Elimination={player_name:string;finishing_position:number};
type Stored={revision:number;snapshot_json:string};
type Loaded={game:GameRow;roster:RosterRow[];eliminations:Elimination[];settlement:SettlementRow|null;view:View};
const unavailable=(c:any)=>c.json({error:'Advanced tournament tools are not enabled in this environment.',code:'ADVANCED_TOURNAMENT_NOT_READY'},503);
const fail=(c:any)=>c.json({error:'Advanced records could not be verified. If main results changed after side awards were finalised, obtain independent correction before using the worksheet.'},503);
const conflict=(c:any)=>c.json({error:'The saved game, roster, permission or advanced revision changed. Refresh and review.'},409);
const authorised=async(c:any,event:string)=>requireEventRole(c,event,'cohost');
export function finishingRoster(rows:RosterRow[],eliminations:Elimination[],status:string){
 const registered=rows.filter(p=>p.buy_ins>0),names=registered.map(p=>p.display_name),uniqueNames=new Set(names.map(n=>n.trim().toLocaleLowerCase('en'))).size===names.length;
 const matching=eliminations.every(e=>names.includes(e.player_name)&&Number.isSafeInteger(e.finishing_position)&&e.finishing_position>=2&&e.finishing_position<=registered.length);
 const valid=status==='settled'&&registered.length>=2&&registered.length<=15&&uniqueNames&&eliminations.length===registered.length-1&&matching&&new Set(eliminations.map(e=>e.player_name)).size===eliminations.length&&new Set(eliminations.map(e=>e.finishing_position)).size===eliminations.length;
 const players:Player[]=rows.map(p=>({id:p.user_id,name:p.display_name,seat:p.seat_number,buy_ins:p.buy_ins,place:valid&&p.buy_ins>0?(eliminations.find(e=>e.player_name===p.display_name)?.finishing_position??1):null,eliminated:eliminations.some(e=>e.player_name===p.display_name)}));
 return {players,valid};
}
// The reference binds final awards to the actual immutable main result, not to
// a client claim, status alone, or a bearer results link exposed to the client.
export async function settlementReference(game:GameRow,rows:RosterRow[],elims:Elimination[],records:SettlementRow[]):Promise<string|null>{
 if(game.status!=='settled'||!game.results_token||records.length!==1||!finishingRoster(rows,elims,'settled').valid)return null;
 const record=records[0];let payload:any;
 try{payload=JSON.parse(record.payload_json)}catch{return null}
 if(!payload||payload.game_id!==game.id||payload.settlement_id!==record.id||payload.results_token!==game.results_token||payload.variance!==0||!Number.isSafeInteger(payload.settled_at)||payload.settled_at<=0||!Array.isArray(payload.results))return null;
 const roster=rows.filter(p=>p.buy_ins>0);
 if(payload.results.length!==roster.length||new Set(payload.results.map((p:any)=>p?.user_id)).size!==roster.length)return null;
 let totalIn=0,totalOut=0;
 for(const p of roster){
  if(!Number.isSafeInteger(p.buy_ins)||p.buy_ins<1||!Number.isSafeInteger(p.buy_in_total)||Number(p.buy_in_total)<0||!Number.isSafeInteger(p.cashout)||Number(p.cashout)<0||!Number.isSafeInteger(p.net)||p.net!==Number(p.cashout)-Number(p.buy_in_total)||p.settled_at!==payload.settled_at)return null;
  const saved=payload.results.find((r:any)=>r?.user_id===p.user_id),place=elims.find(e=>e.player_name===p.display_name)?.finishing_position??1;
  if(!saved||saved.display_name!==p.display_name||saved.buy_ins!==p.buy_ins||saved.buy_in_total!==p.buy_in_total||saved.cashout!==p.cashout||saved.net!==p.net||saved.place!==undefined&&saved.place!==place)return null;
  totalIn+=Number(p.buy_in_total);totalOut+=Number(p.cashout);
 }
 if(!Number.isSafeInteger(totalIn)||!Number.isSafeInteger(totalOut)||totalIn!==totalOut)return null;
 const material=JSON.stringify({event:game.event_id,game:game.id,host:game.host_id,token:game.results_token,settlement:record,roster:rows,eliminations:elims});
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(material));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
async function load(c:any,event:string,gameId:string):Promise<Loaded|null>{
 if(!await authorised(c,event))return null;
 const db=c.env.DB as D1Database,member=c.get('userId') as string;
 const game=await db.prepare(`SELECT g.id,g.event_id,g.status,g.results_token,e.host_id,t.status AS tournament_status
 FROM games g JOIN events e ON e.id=g.event_id JOIN tournament_state t ON t.game_id=g.id
 JOIN event_members em ON em.event_id=e.id AND em.user_id=?
 WHERE g.id=? AND g.event_id=? AND em.role IN ('host','cohost') AND e.status='active'
 AND g.status IN ('scheduled','lobby','active','completed','settled')
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports h WHERE h.game_id=g.id)`).bind(member,gameId,event).first<GameRow>();
 if(!game)return null;
 const [p,e,s,t,settled]=await Promise.all([
 db.prepare('SELECT user_id,display_name,seat_number,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=? ORDER BY user_id').bind(gameId).all<RosterRow>(),
 db.prepare('SELECT player_name,finishing_position FROM tournament_eliminations WHERE game_id=? ORDER BY finishing_position,player_name').bind(gameId).all<Elimination>(),
 db.prepare('SELECT revision,snapshot_json FROM pkr_tournament_advanced_snapshots WHERE game_id=? AND event_id=? ORDER BY revision DESC LIMIT 1').bind(gameId,event).first<Stored>(),
 db.prepare('SELECT revision,player_id,deadline_ms FROM pkr_tournament_action_clock WHERE game_id=? AND event_id=?').bind(gameId,event).first<{revision:number;player_id:string|null;deadline_ms:number|null}>(),
 game.status==='settled'?db.prepare('SELECT id,payload_json FROM settlements WHERE game_id=? ORDER BY id LIMIT 2').bind(gameId).all<SettlementRow>():Promise.resolve({results:[] as SettlementRow[]})
 ]);
 if(!await authorised(c,event))return null;
 const settlement_ref=await settlementReference(game,p.results,e.results,settled.results);
 const {players,valid}=finishingRoster(p.results,e.results,settlement_ref?game.status:'unverified');
 const view=viewOf({event_id:event,game_id:gameId,member_id:member,host_id:game.host_id,game_status:game.status,tournament_status:game.tournament_status,revision:s?.revision??0,snapshot:s?snapshotOf(JSON.parse(s.snapshot_json)):emptySnapshot(),players,clock:t?clockOf(t):emptyClock(),server_now_ms:Date.now(),results_verified:valid,settlement_ref},event,gameId,member);
 return {game,roster:p.results,eliminations:e.results,settlement:settlement_ref?settled.results[0]:null,view};
}
const root='/events/:eventId/games/:gameId/advanced-tournament';
advanced.get(root,authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 try{const result=await load(c,requiredRouteParam(c.req.param('eventId')),requiredRouteParam(c.req.param('gameId')));if(!result)return c.json({error:'Verified host access to a tournament required.'},403);c.header('Cache-Control','private, no-store');return c.json(result.view)}catch{return fail(c)}
});
advanced.put(root,authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('eventId')),gameId=requiredRouteParam(c.req.param('gameId'));
 try{
  const before=await load(c,event,gameId);if(!before)return c.json({error:'Verified host access required.'},403);
  const body=await c.req.json().catch(()=>null) as {expected_revision?:unknown;command?:unknown}|null;
  if(!body||Object.keys(body).sort().join(',')!=='command,expected_revision'||!Number.isSafeInteger(body.expected_revision))return c.json({error:'A reviewed revision and operation are required.'},400);
  if(body.expected_revision!==before.view.revision)return conflict(c);
  let next,command;try{command=commandOf(body.command);next=applyCommand(before.view,command)}catch(e){return c.json({error:e instanceof Error?e.message:'Invalid operation.'},400)}
  const text=JSON.stringify(next);
  if(text.length>24000)return c.json({error:'The reviewed record is too large.'},400);
  const result=await c.env.DB.prepare(`INSERT OR IGNORE INTO pkr_tournament_advanced_snapshots(game_id,event_id,revision,snapshot_json,action_kind,actor_id)
 SELECT g.id,g.event_id,?,?,?,? FROM games g
 JOIN events e ON e.id=g.event_id JOIN tournament_state t ON t.game_id=g.id
 JOIN event_members em ON em.event_id=e.id AND em.user_id=?
 WHERE g.id=? AND g.event_id=? AND em.role IN ('host','cohost') AND e.status='active'
 AND g.status=? AND t.status=? AND g.results_token IS ? AND e.host_id=?
 AND (? IS NULL OR ((SELECT COUNT(*) FROM settlements ss WHERE ss.game_id=g.id)=1 AND EXISTS(SELECT 1 FROM settlements ss WHERE ss.game_id=g.id AND ss.id=? AND ss.payload_json=?)))
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports h WHERE h.game_id=g.id)
 AND COALESCE((SELECT MAX(revision) FROM pkr_tournament_advanced_snapshots a WHERE a.game_id=g.id),0)=?
 AND (SELECT COUNT(*) FROM game_players p WHERE p.game_id=g.id)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
   SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.user_id=json_extract(j.value,'$.user_id') AND p.display_name=json_extract(j.value,'$.display_name') AND p.seat_number IS json_extract(j.value,'$.seat_number') AND p.buy_ins=json_extract(j.value,'$.buy_ins') AND p.buy_in_total IS json_extract(j.value,'$.buy_in_total') AND p.cashout IS json_extract(j.value,'$.cashout') AND p.net IS json_extract(j.value,'$.net') AND p.settled_at IS json_extract(j.value,'$.settled_at')))
 AND (SELECT COUNT(*) FROM tournament_eliminations te WHERE te.game_id=g.id)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
   SELECT 1 FROM tournament_eliminations te WHERE te.game_id=g.id AND te.player_name=json_extract(j.value,'$.player_name') AND te.finishing_position=json_extract(j.value,'$.finishing_position')))`)
 .bind(before.view.revision+1,text,command.kind,c.get('userId'),c.get('userId'),gameId,event,before.game.status,before.game.tournament_status,before.game.results_token,before.game.host_id,before.settlement?.id??null,before.settlement?.id??null,before.settlement?.payload_json??null,before.view.revision,before.roster.length,JSON.stringify(before.roster),before.eliminations.length,JSON.stringify(before.eliminations)).run();
  if(result.meta.changes!==1)return conflict(c);
  return c.json({ok:true,revision:before.view.revision+1});
 }catch{return fail(c)}
});
advanced.put(root+'/clock',authMiddleware,async c=>{
 if(!enabled(c.env))return unavailable(c);
 const event=requiredRouteParam(c.req.param('eventId')),gameId=requiredRouteParam(c.req.param('gameId'));
 try{
  const before=await load(c,event,gameId);if(!before)return c.json({error:'Verified host access required.'},403);
  const body=await c.req.json().catch(()=>null) as {expected_revision?:unknown;command?:unknown}|null;
  if(!body||Object.keys(body).sort().join(',')!=='command,expected_revision'||!Number.isSafeInteger(body.expected_revision))return c.json({error:'A reviewed clock revision is required.'},400);
  if(body.expected_revision!==before.view.clock.revision)return conflict(c);
  let next;try{next=nextClock(before.view,clockCommandOf(body.command),Date.now())}catch(e){return c.json({error:e instanceof Error?e.message:'Invalid timer operation.'},400)}
  const result=await c.env.DB.prepare(`INSERT INTO pkr_tournament_action_clock(game_id,event_id,revision,player_id,deadline_ms,actor_id)
 SELECT g.id,g.event_id,?,?,?,? FROM games g
 JOIN events e ON e.id=g.event_id JOIN tournament_state t ON t.game_id=g.id
 JOIN event_members em ON em.event_id=e.id AND em.user_id=?
 WHERE g.id=? AND g.event_id=? AND em.role IN ('host','cohost') AND e.status='active' AND g.status='active' AND t.status=?
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports h WHERE h.game_id=g.id)
 AND COALESCE((SELECT MAX(revision) FROM pkr_tournament_advanced_snapshots a WHERE a.game_id=g.id),0)=?
 AND COALESCE((SELECT revision FROM pkr_tournament_action_clock k WHERE k.game_id=g.id),0)=?
 AND (? IS NULL OR EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.user_id=? AND p.seat_number IS NOT NULL AND p.buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=p.game_id AND te.player_name=p.display_name)))
 ON CONFLICT(game_id) DO UPDATE SET revision=excluded.revision,player_id=excluded.player_id,deadline_ms=excluded.deadline_ms,actor_id=excluded.actor_id,updated_at=unixepoch() WHERE pkr_tournament_action_clock.event_id=excluded.event_id AND pkr_tournament_action_clock.revision=excluded.revision-1`)
 .bind(next.revision,next.player_id,next.deadline_ms,c.get('userId'),c.get('userId'),gameId,event,before.game.tournament_status,before.view.revision,before.view.clock.revision,next.player_id,next.player_id).run();
  if(result.meta.changes!==1)return conflict(c);return c.json({ok:true,clock:next});
 }catch{return fail(c)}
});
export default advanced;
