import {Hono} from 'hono';
import {authMiddleware,requireEventRole,generateId} from '../middleware';
import {requiredRouteParam} from '../route-params';
import {parseHistoricalInput,reviewHash} from '../historical-import';
import {financialBatch} from '../financial-audit';
import type {Env} from '../types';
const historical=new Hono<{Bindings:Env}>();
const enabled=(c:any)=>c.env.PKR_FINANCIAL_ACTOR_AUDIT==='1'&&c.env.PKR_HISTORICAL_IMPORT_V1==='1';
type SourceRow={game_id:string;preview_hash:string};
class HistoricalValidationError extends Error {}
function validationMessage(e:unknown){return e instanceof HistoricalValidationError?e.message:'Historical input or server records could not be verified. Review the original source and retry.';}
async function review(c:any,eventId:string,raw:unknown){
 let input:ReturnType<typeof parseHistoricalInput>;
 try{input=parseHistoricalInput(raw)}catch(e){throw new HistoricalValidationError(e instanceof Error?e.message:'Invalid historical input')}

 const members=(await c.env.DB.prepare('SELECT em.user_id,u.name FROM event_members em JOIN users u ON u.id=em.user_id WHERE em.event_id=?').bind(eventId).all()).results as {user_id:string;name:string}[];
 const mapped=input.rows.map(r=>{
  const member=members.find(m=>m.user_id===r.member_id);
  if(!member)throw new HistoricalValidationError('All source rows must be explicitly mapped to currently approved club members.');
  return {...r,member_name:member.name,net:r.cashout-r.buy_in_total};
 });
 const canonical={event_id:eventId,...input,rows:mapped,payment_history:'unverified' as const};
 const hash=await reviewHash(canonical);
 const source=await c.env.DB.prepare('SELECT game_id,preview_hash FROM pkr_historical_imports WHERE event_id=? AND source_key=?').bind(eventId,input.source_id).first() as SourceRow|null;
 const conflicts=(await c.env.DB.prepare('SELECT id,scheduled_at,status FROM games WHERE event_id=? AND scheduled_at>=? AND scheduled_at<? ORDER BY scheduled_at').bind(eventId,input.day_start,input.day_start+86400).all()).results;
 return {canonical,hash,source,conflicts};
}
historical.post('/events/:id/historical-imports/preview',authMiddleware,async c=>{
 const eventId=requiredRouteParam(c.req.param('id'));
 if(!await requireEventRole(c,eventId,'host'))return c.json({error:'Only the club owner can import official history'},403);
 if(!enabled(c))return c.json({error:'Official history import is not activated'},503);
 c.header('Cache-Control','private, no-store');
 try{
  const raw=await c.req.text();if(raw.length>32768)return c.json({error:'Historical session too large'},413);
  const {canonical,hash,source,conflicts}=await review(c,eventId,JSON.parse(raw));
  if(source&&source.preview_hash!==hash)return c.json({error:'Source session ID already belongs to a different import'},409);
  return c.json({preview_hash:hash,review:canonical,conflicts,already_imported:source?.game_id||null,can_import:!source&&!conflicts.length});
 }catch(e){return c.json({error:validationMessage(e)},400)}
});
historical.post('/events/:id/historical-imports',authMiddleware,async c=>{
 const eventId=requiredRouteParam(c.req.param('id'));
 if(!await requireEventRole(c,eventId,'host'))return c.json({error:'Only the club owner can import official history'},403);
 if(!enabled(c))return c.json({error:'Official history import is not activated'},503);
 c.header('Cache-Control','private, no-store');
 let raw:any,checked:Awaited<ReturnType<typeof review>>;
 try{
  const body=await c.req.text();if(body.length>32768)return c.json({error:'Historical session too large'},413);
  raw=JSON.parse(body);
  if(raw.confirm!=='IMPORT_REVIEWED_HISTORY'||typeof raw.preview_hash!=='string'||!(/^[a-f0-9]{64}$/).test(raw.preview_hash))return c.json({error:'Explicit reviewed import confirmation required'},428);
  checked=await review(c,eventId,raw.session);
 }catch(e){return c.json({error:validationMessage(e)},400)}
 const {canonical:s,hash,source,conflicts}=checked;
 if(hash!==raw.preview_hash)return c.json({error:'Records or member identities changed. Preview and review again.'},409);
 if(source)return source.preview_hash===hash?c.json({ok:true,game_id:source.game_id,already_imported:true}):c.json({error:'Source ID already imported with different data'},409);
 if(conflicts.length)return c.json({error:'A saved game exists on this date. Compare it rather than creating a duplicate.'},409);
 const gameId=generateId(),sid=generateId(),now=Math.floor(Date.now()/1000),actor=c.get('userId');
 const positions=s.rows.map(r=>({user_id:r.member_id,display_name:r.source_name,buy_ins:r.buy_ins,buy_in_total:r.buy_in_total,cashout:r.cashout,net:r.net}));
 const payload={settlement_id:sid,game_id:gameId,results:positions,transfers:[],variance:0,settled_at:null,results_token:null,payment_history:'unverified',historical_import:true};
 try{
  // The date check, role check, membership check, unique source and all official
  // rows are committed together. A conflict rolls back even the audit events.
  // Do not create transfer instructions or paid flags from inferred balances.
  const statements=[
   c.env.DB.prepare(`
    INSERT INTO games(id,event_id,scheduled_at,location,notes,seats,status,variance,created_at)
    VALUES(?,(SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM games WHERE event_id=? AND scheduled_at>=? AND scheduled_at<?)
      THEN ? ELSE NULL END),?,?,?,?, 'settled',0,?)
   `).bind(gameId,eventId,s.day_start,s.day_start+86400,eventId,s.scheduled_at,s.venue||null,'Reviewed historical cash game. Payment history unverified.',s.rows.length,now),
   ...positions.map(p=>c.env.DB.prepare(`
    INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout,net,settled_at,created_at)
    VALUES(?,(SELECT user_id FROM event_members WHERE event_id=? AND user_id=?),?,?,?,?,?,?,?)
   `).bind(gameId,eventId,p.user_id,p.display_name,p.buy_ins,p.buy_in_total,p.cashout,p.net,null,now)),
   c.env.DB.prepare('INSERT INTO settlements(id,game_id,idempotency_key,payload_json,created_at) VALUES(?,?,?,?,?)').bind(sid,gameId,'history:'+gameId,JSON.stringify(payload),now),
   c.env.DB.prepare('INSERT INTO pkr_historical_imports(game_id,event_id,source_key,local_date,preview_hash,payload_json,imported_by,imported_at) VALUES(?,?,?,?,?,?,?,?)').bind(gameId,eventId,s.source_id,s.date,hash,JSON.stringify(s),actor,now)
  ];
  await financialBatch(c,gameId,'reviewed_history_import',statements,3,eventId);
  return c.json({ok:true,game_id:gameId,already_imported:false},201);
 }catch{
  const existing=await c.env.DB.prepare('SELECT game_id,preview_hash FROM pkr_historical_imports WHERE event_id=? AND source_key=?').bind(eventId,s.source_id).first<SourceRow>();
  if(existing?.preview_hash===hash)return c.json({ok:true,game_id:existing.game_id,already_imported:true});
  return c.json({error:'Import could not be committed. Refresh and compare saved records; no partial import is permitted.'},409);
 }
});
export default historical;
