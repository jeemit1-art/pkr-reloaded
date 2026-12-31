import type {Env} from './types';
import {financialBatch} from './financial-audit';

export type PaymentState='owed'|'payer_claimed'|'not_received'|'paid'|'legacy';
export type PaymentGame={id:string;event_id:string;status:string;results_token:string|null};
export type PaymentRecord={id:string;game_id:string;from_user:string;to_user:string;amount:number;status:string;paid_at:number|null;payment_revision?:string|null};
export type PaymentIntent={action:'sent'|'received'|'not_received'|'host_override'|'host_bulk_paid'|'host_bulk_owed';next:'owed'|'paid'|'not_received'|'payer_claimed';reason?:unknown};
const known=(s:unknown):s is PaymentState=>s==='owed'||s==='payer_claimed'||s==='not_received'||s==='paid'||s==='legacy';
export function correctionReason(input:unknown):string|null {
 if(typeof input!=='string')return null;
 const reason=input.trim();return reason.length>=1&&reason.length<=500?reason:null;
}
export function paymentHistoryEnabled(env:Env){return env.PKR_SETTLEMENT_V2==='1'&&env.PKR_PAYMENT_HISTORY_V1==='1';}
// Latest immutable event ID, not a timestamp or the mutable status. Same-second
// changes and a reversal back to an identical state still produce a new version.
// SQL expression uses the constant transfer alias t, never request input.
export const PAYMENT_REVISION_SQL='(SELECT e.id FROM settlement_confirmation_events e WHERE e.game_id=t.game_id AND e.transfer_id=t.id ORDER BY e.rowid DESC LIMIT 1)';
export function paymentRevisionSelect(env:Env){return paymentHistoryEnabled(env)?', '+PAYMENT_REVISION_SQL+' AS payment_revision':'';}
export function reviewedPaymentIntent(record:PaymentRecord,actor:string,intent:PaymentIntent){
 if(!actor||!record.id||!record.game_id||!record.from_user||!record.to_user||record.from_user===record.to_user||!Number.isSafeInteger(record.amount)||record.amount<=0||!known(record.status)||record.status==='legacy'||record.status===intent.next)throw Error('Payment record is not eligible for this transition.');
 const {action,next}=intent;
 if(action==='host_override'||action==='host_bulk_paid'||action==='host_bulk_owed'){
  const reason=correctionReason(intent.reason);
  if(!reason||!['owed','paid','not_received'].includes(next)||action==='host_bulk_paid'&&next!=='paid'||action==='host_bulk_owed'&&next!=='owed')throw Error('A reviewed administrative correction reason is required.');
  return {capacity:'administrator' as const,rank:2 as const,reason};
 }
 if(action==='sent'&&actor===record.from_user&&['owed','not_received'].includes(record.status)&&next==='payer_claimed')return {capacity:'payer' as const,rank:1 as const,reason:null};
 if((action==='received'||action==='not_received')&&actor===record.to_user&&record.status==='payer_claimed'&&next===(action==='received'?'paid':'not_received'))return {capacity:'recipient' as const,rank:1 as const,reason:null};
 throw Error('The actor or saved state is not eligible for this payment response.');
}
// Atomic status write + existing confirmation event + immutable new metadata.
// The database rechecks membership and the exact saved transfer inside the
// transaction. No audit row is emitted for an unsuccessful comparison.
// Existing actor audit triggers remain active through financialBatch.
export async function recordPaymentTransitions(c:{env:Env;get:(key:'userId')=>unknown},game:PaymentGame,records:PaymentRecord[],intent:PaymentIntent,now=Math.floor(Date.now()/1000)){
 const actor=c.get('userId');
 if(!paymentHistoryEnabled(c.env)||typeof actor!=='string'||game.status!=='settled'||!records.length||records.length>100||new Set(records.map(t=>t.id)).size!==records.length)throw Error('Payment history transition is not available.');
 const db=c.env.DB;
 const statements:D1PreparedStatement[]=[];
 const reviewed=records.map(t=>{if(t.game_id!==game.id||t.payment_revision!==null&&(typeof t.payment_revision!=='string'||!t.payment_revision))throw Error('Wrong game or missing reviewed version');return reviewedPaymentIntent(t,actor,intent)});
 const rank=reviewed[0].rank;
 for(let i=0;i<records.length;i++){
  const t=records[i],r=reviewed[i],id=crypto.randomUUID();
  if(r.rank!==rank)throw Error('Mixed actor capacities');
  // Use the exact record read before the decision; preserve amount and direction.
  // The settlement-control check applies only to player attestations.
  statements.push(db.prepare(`UPDATE settlement_transfers AS t SET status=?,paid_at=?,last_reminded_at=?
   WHERE id=? AND game_id=? AND status=? AND from_user=? AND to_user=? AND amount=? AND paid_at IS ?
   AND ${PAYMENT_REVISION_SQL} IS ?
   AND EXISTS(SELECT 1 FROM games g JOIN event_members m ON m.event_id=g.event_id
    WHERE g.id=? AND g.event_id=? AND g.status='settled' AND g.results_token IS ? AND m.user_id=?
    AND (CASE m.role WHEN 'host' THEN 3 WHEN 'cohost' THEN 2 WHEN 'member' THEN 1 ELSE 0 END)>=?)
   AND (?=2 OR EXISTS(SELECT 1 FROM settlement_notification_settings s WHERE s.game_id=? AND s.enabled=1))`)
   .bind(intent.next,intent.next==='paid'?now:null,intent.action==='not_received'?now:null,t.id,game.id,t.status,t.from_user,t.to_user,t.amount,t.paid_at,t.payment_revision,game.id,game.event_id,game.results_token,actor,rank,rank,game.id));
  statements.push(db.prepare(`INSERT INTO settlement_confirmation_events(id,game_id,transfer_id,actor_id,action,previous_status,new_status,created_at)
   SELECT ?,?,?,?,?,?,?,? WHERE changes()=1`).bind(id,game.id,t.id,actor,intent.action,t.status,intent.next,now));
  // A missing role produces a NOT NULL failure, rolling back the status and event.
  statements.push(db.prepare(`INSERT INTO pkr_payment_event_details(event_id,actor_role,actor_capacity,reason)
   SELECT ?,(SELECT role FROM event_members WHERE event_id=? AND user_id=?),?,? WHERE changes()=1`)
   .bind(id,game.event_id,actor,r.capacity,r.reason));
 }
 const results=await financialBatch(c,game.id,rank===2?(records.length===1?'host_payment_override':'bulk_payment_status'):'member_payment_confirmation',statements,rank);
 let updated=0;
 if(results.length!==records.length*3)throw Error('Payment write could not be verified. Refresh before retrying.');
 for(let i=0;i<records.length;i++){
  const counts=results.slice(i*3,i*3+3).map(r=>r.meta?.changes);
  if(counts.every(n=>n===1))updated++;
  else if(!counts.every(n=>n===0))throw Error('Payment history could not be verified. Refresh before retrying.');
 }
 return updated;
}
export type HistoryCursor={at:number;row:number};
export function parseHistoryCursor(value:string|undefined):HistoryCursor|null{
 if(value===undefined||value==='')return {at:0,row:0};
 if(!/^\d{1,16}:\d{1,16}$/.test(value))return null;
 const [at,row]=value.split(':').map(Number);
 return Number.isSafeInteger(at)&&at>=0&&Number.isSafeInteger(row)&&row>=0?{at,row}:null;
}
type HistoryRow={sequence:number;id:string;action:string;previous_status:string|null;new_status:string|null;created_at:number;actor_id:string|null;actor_name:string|null;actor_role:string|null;actor_capacity:string|null;reason:string|null};
// Bind the page to the exact saved transfer and event set. Count and latest
// immutable event ID detect a same-status correction/reversal as well as a
// removed historical row. The game result token never leaves the server.
type HistorySnapshot={event_id:string;status:string;results_token:string|null;amount:number;from_user:string;to_user:string;paid_at:number|null;event_count:number;last_event:string|null};
const HISTORY_SNAPSHOT_SQL=`SELECT g.event_id,t.status,g.results_token,t.amount,t.from_user,t.to_user,t.paid_at,
 (SELECT COUNT(*) FROM settlement_confirmation_events e WHERE e.game_id=t.game_id AND e.transfer_id=t.id) AS event_count,
 ${PAYMENT_REVISION_SQL} AS last_event
 FROM settlement_transfers t JOIN games g ON g.id=t.game_id
 JOIN event_members m ON m.event_id=g.event_id AND m.user_id=?
 WHERE t.game_id=? AND t.id=? AND g.status='settled'
 AND (m.role IN ('host','cohost') OR (m.role='member' AND (t.from_user=? OR t.to_user=?)))`;
function snapshotValue(s:HistorySnapshot,metadata:boolean){return JSON.stringify([s.event_id,s.status,s.results_token,s.amount,s.from_user,s.to_user,s.paid_at,s.event_count,s.last_event,metadata]);}
async function snapshotRevision(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');}
// Read-only, exact-transfer scope. A current participant or a manager of the
// same club may read history. Old events are never reattributed to today's role.
export async function readPaymentHistory(env:Env,actor:string,gameId:string,transferId:string,cursor:HistoryCursor){
 if(env.PKR_SETTLEMENT_V2!=='1')throw Error('Settlement history is not activated.');
 const db=env.DB;
 const snapshot=()=>db.prepare(HISTORY_SNAPSHOT_SQL).bind(actor,gameId,transferId,actor,actor).first<HistorySnapshot>();
 const record=await snapshot();
 if(!record)return null;
 const enabled=paymentHistoryEnabled(env),version=snapshotValue(record,enabled);
 const metadata=enabled?'d.actor_role,d.actor_capacity,d.reason':'NULL AS actor_role,NULL AS actor_capacity,NULL AS reason';
 const join=enabled?'LEFT JOIN pkr_payment_event_details d ON d.event_id=e.id':'';
 // Rowid is only a stable tie-breaker, not a fabricated timestamp. Preserve
 // original event times; never expose unrelated transfer or game-level events.
 const result=await db.prepare(`SELECT e.rowid AS sequence,e.id,e.action,e.previous_status,e.new_status,e.created_at,
 u.id AS actor_id,u.name AS actor_name,${metadata}
 FROM settlement_confirmation_events e LEFT JOIN users u ON u.id=e.actor_id ${join}
 JOIN settlement_transfers t ON t.id=e.transfer_id AND t.game_id=e.game_id JOIN games g ON g.id=e.game_id
 JOIN event_members m ON m.event_id=g.event_id AND m.user_id=?
 WHERE e.game_id=? AND e.transfer_id=? AND g.status='settled'
 AND (m.role IN ('host','cohost') OR (m.role='member' AND (t.from_user=? OR t.to_user=?)))
 AND (e.created_at>? OR (e.created_at=? AND e.rowid>?))
 ORDER BY e.created_at,e.rowid LIMIT 101`).bind(actor,gameId,transferId,actor,actor,cursor.at,cursor.at,cursor.row).all<HistoryRow>();
 if((result as {success?:unknown}).success===false||!Array.isArray(result.results))throw Error('Saved payment history could not be verified.');
 const rows=result.results.slice(0,100),last=rows.at(-1);
 // Recheck current access AND the saved event set, not merely current status.
 const after=await snapshot();
 if(!after||snapshotValue(after,paymentHistoryEnabled(env))!==version)throw Error('Payment history changed. Refresh the saved record.');
 return {event_id:record.event_id,game_id:gameId,transfer_id:transferId,viewer_id:actor,current_status:record.status,
  history_revision:await snapshotRevision(version),metadata_enabled:enabled,history_may_be_incomplete:true,
  missing_details:rows.some(r=>!r.actor_id||!r.actor_name||!r.actor_role||!r.actor_capacity||r.actor_capacity==='administrator'&&!r.reason||!r.previous_status||!r.new_status),
  events:rows.map(({sequence,...row})=>row),next_cursor:result.results.length>100&&last?`${last.created_at}:${last.sequence}`:null};
}
