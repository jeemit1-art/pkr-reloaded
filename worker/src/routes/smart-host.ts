import {Hono} from 'hono';
import type {Env} from '../types';
import {authMiddleware,requireEventRole} from '../middleware';
import {requiredRouteParam} from '../route-params';
import {planningKind,planningPayload} from '../smart-host-utils';

const smart=new Hono<{Bindings:Env}>();
const failure=(c:any)=>c.json({error:'Saved host records are temporarily unavailable.',code:'HOST_RECORDS_UNAVAILABLE'},503);
const roleSql="EXISTS (SELECT 1 FROM event_members WHERE event_id=? AND user_id=? AND role IN ('host','cohost'))";
async function validScope(c:any,eventId:string,kind:string){
 if(!planningKind(kind))return false;
 if(kind.startsWith('readiness:')){
  const game=await c.env.DB.prepare('SELECT id FROM games WHERE id=? AND event_id=?').bind(kind.slice(10),eventId).first();
  if(!game)return false;
 }
 return true;
}
smart.get('/events/:id/host-planning/:kind',authMiddleware,async c=>{
 const eventId=requiredRouteParam(c.req.param('id')),kind=requiredRouteParam(c.req.param('kind'));
 if(!await requireEventRole(c,eventId,'cohost'))return c.json({error:'Host or co-host required'},403);
 c.header('Cache-Control','private, no-store');
 try{
  if(!await validScope(c,eventId,kind))return c.json({error:'Unknown planning scope'},400);
  const userId=c.get('userId');
  const row=await c.env.DB.prepare('SELECT payload_json,revision,updated_at FROM host_planning_records WHERE event_id=? AND user_id=? AND kind=?')
   .bind(eventId,userId,kind).first<{payload_json:string;revision:number;updated_at:number}>();
  return c.json(row?{event_id:eventId,kind,revision:row.revision,updated_at:row.updated_at,data:planningPayload(kind,JSON.parse(row.payload_json))}:{event_id:eventId,kind,revision:0,updated_at:null,data:null});
 }catch{return failure(c);}
});
smart.put('/events/:id/host-planning/:kind',authMiddleware,async c=>{
 const eventId=requiredRouteParam(c.req.param('id')),kind=requiredRouteParam(c.req.param('kind'));
 if(!await requireEventRole(c,eventId,'cohost'))return c.json({error:'Host or co-host required'},403);
 c.header('Cache-Control','private, no-store');
 if(!planningKind(kind))return c.json({error:'Unknown planning scope'},400);
 if(Number(c.req.header('content-length')||0)>65536)return c.json({error:'Planning data exceeds limit'},413);
 let raw:any,data:unknown;
 try{
  const body=await c.req.text();
  if(body.length>65536)return c.json({error:'Planning data exceeds limit'},413);
  raw=JSON.parse(body);
  if(!raw||!Number.isSafeInteger(raw.expected_revision)||raw.expected_revision<0||raw.expected_revision>=Number.MAX_SAFE_INTEGER||
   Object.keys(raw).some(k=>!['expected_revision','data'].includes(k)))throw Error('Invalid revision');
  data=planningPayload(kind,raw.data);
 }catch{return c.json({error:'Invalid planning data or revision'},400);}
 try{
  if(!await validScope(c,eventId,kind))return c.json({error:'Unknown planning scope'},400);
  const userId=c.get('userId'),payload=JSON.stringify(data),expected=Number(raw.expected_revision);
  // One atomic compare-and-swap. New devices cannot silently overwrite a newer copy.
  const result=expected===0?await c.env.DB.prepare(
   'INSERT INTO host_planning_records(event_id,user_id,kind,payload_json,revision) SELECT ?,?,?,?,1 WHERE '+roleSql+
   ' ON CONFLICT(event_id,user_id,kind) DO NOTHING'
  ).bind(eventId,userId,kind,payload,eventId,userId).run():await c.env.DB.prepare(
   'UPDATE host_planning_records SET payload_json=?,revision=revision+1,updated_at=unixepoch() WHERE event_id=? AND user_id=? AND kind=? AND revision=? AND '+roleSql
  ).bind(payload,eventId,userId,kind,expected,eventId,userId).run();
  if(result.meta.changes!==1)return c.json({error:'Another device changed this record. Check the cloud copy again.',code:'PLANNING_CONFLICT'},409);
  return c.json({event_id:eventId,kind,revision:expected+1,data,updated_at:Math.floor(Date.now()/1000)});
 }catch{return failure(c);}
});
// Read only: these are actual existing D1 revision/confirmation records.
// Player revision triggers record the affected player, not the actor.
smart.get('/games/:id/change-history',authMiddleware,async c=>{
 const id=requiredRouteParam(c.req.param('id'));
 const game=await c.env.DB.prepare('SELECT event_id FROM games WHERE id=?').bind(id).first<{event_id:string}>();
 if(!game||!await requireEventRole(c,game.event_id,'cohost'))return c.json({error:'Host or co-host required'},403);
 c.header('Cache-Control','private, no-store');
 const kind=c.req.query('kind'),raw=c.req.query('offset')||'0',offset=Number(raw);
 if(!['players','payments','actions'].includes(kind||'')||!/^\d{1,6}$/.test(raw)||!Number.isSafeInteger(offset)||offset>100000)return c.json({error:'Invalid audit page'},400);
 try{
  if(kind==='actions'&&c.env.PKR_FINANCIAL_ACTOR_AUDIT!=='1')return c.json({error:'Actor-attributed audit is not activated in this environment'},503);
  const sql=kind==='actions'?
   'SELECT a.id,a.entity_type,a.entity_id,a.operation,a.actor_id,a.action,a.request_id,a.old_json,a.new_json,a.changed_at,u.name AS actor_name FROM pkr_financial_actor_events a LEFT JOIN users u ON u.id=a.actor_id WHERE a.game_id=? ORDER BY a.id DESC LIMIT 51 OFFSET ?':
   kind==='players'?
   'SELECT a.id,a.user_id,a.revision,a.old_buy_ins,a.new_buy_ins,a.old_buy_in_total,a.new_buy_in_total,a.old_cashout,a.new_cashout,a.old_seat_number,a.new_seat_number,a.changed_at,p.display_name FROM game_financial_audit a LEFT JOIN game_players p ON p.game_id=a.game_id AND p.user_id=a.user_id WHERE a.game_id=? ORDER BY a.id DESC LIMIT 51 OFFSET ?':
   'SELECT e.id,e.transfer_id,e.actor_id,e.action,e.previous_status,e.new_status,e.created_at,u.name AS actor_name FROM settlement_confirmation_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.game_id=? ORDER BY e.created_at DESC,e.id DESC LIMIT 51 OFFSET ?';
  const rows=(await c.env.DB.prepare(sql).bind(id,offset).all()).results;
  return c.json({game_id:id,kind,rows:rows.slice(0,50),next_offset:rows.length>50?offset+50:null,
   note:kind==='actions'?'Actor-attributed transaction history from activation onward. Unattributed actions are not assigned to a guessed account.':kind==='players'?'Original player revisions. Earlier actor identities were not recorded.':'Recorded payment status changes, not bank transfer confirmations.'});
 }catch{return failure(c);}
});
export default smart;
