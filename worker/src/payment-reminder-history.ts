import type {Env} from './types';
import type {ReminderObservation} from './reminder-dispatch';
import {validCounts,type DeliveryCounts} from './notification-diagnostics-contract';
import {paymentReminderAnchor,paymentReminderKey,PAYMENT_REMINDER_GAP} from './reminder-pagination';
import {verifyReminderReport,type ReminderReport,type ReminderOutcome,type ReminderSchedule} from './payment-reminder-contract';
export const paymentReminderHistoryEnabled=(env:Env)=>env.PKR_SETTLEMENT_V2==='1'&&env.PKR_NOTIFICATION_DELIVERY_V2==='1'&&env.PKR_PAYMENT_REMINDER_HISTORY_V1==='1';
// Telemetry is isolated from financial records and existing provider dispatch.
export function observePaymentReminder(env:Env,eventId:string,gameId:string,transferId:string,key:string,counts:()=>DeliveryCounts|undefined):ReminderObservation{
 return {
  started:async()=>{await env.DB.prepare("INSERT OR IGNORE INTO pkr_payment_reminder_observations(reminder_key,event_id,game_id,transfer_id) SELECT reminder_key,?,?,? FROM pkr_reminder_dispatch WHERE reminder_key=? AND event_id=? AND state='claimed'").bind(eventId,gameId,transferId,key,eventId).run()},
  finished:async accepted=>{const c=counts();if(!c||!validCounts(c)||c.accepted!==accepted)return;await env.DB.prepare('UPDATE pkr_payment_reminder_observations SET attempted=?,accepted=?,failed=?,suppressed=? WHERE reminder_key=? AND event_id=? AND game_id=? AND transfer_id=? AND attempted IS NULL').bind(c.attempted,c.accepted,c.failed,c.suppressed,key,eventId,gameId,transferId).run()}
 };
}
type ScopeRow={event_id:string;status:string;amount:number;from_user:string;to_user:string;created_at:number;last_reminded_at:number|null;reminder_count:number;enabled:number|null;reminders_enabled:number|null;last_broadcast_at:number|null;role:string};
type Attempt={claimed_at:number;state:string;dispatch_accepted:number|null;attempted:number|null;accepted:number|null;failed:number|null;suppressed:number|null};
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=253402300799;
function outcome(row:Attempt):{attempted_at:number;outcome:ReminderOutcome;accepted:number|null}{
 let o:ReminderOutcome,accepted:number|null=null;
 if(row.state==='claimed')o='pending';
 else if(row.state==='uncertain')o='uncertain';
 else if(row.state==='accepted'&&typeof row.dispatch_accepted==='number'&&Number.isSafeInteger(row.dispatch_accepted)&&row.dispatch_accepted>0){o='accepted';accepted=row.dispatch_accepted}
 else if(row.state==='not_confirmed'){
  accepted=0;o='not_confirmed';
  const c={attempted:row.attempted,accepted:row.accepted,failed:row.failed,suppressed:row.suppressed};
  if(validCounts(c as DeliveryCounts)&&c.accepted===0&&c.attempted===0)o=c.suppressed!>0?'suppressed':'no_devices';
 }else throw Error('Unverified reminder dispatch');
 return {attempted_at:row.claimed_at,outcome:o,accepted};
}
export async function readPaymentReminderHistory(env:Env,actor:string,gameId:string,transferId:string,now=Math.floor(Date.now()/1000)):Promise<ReminderReport|null>{
 if(!paymentReminderHistoryEnabled(env))throw Error('Reminder history not activated');
 const db=env.DB;
 const read=()=>db.prepare("SELECT g.event_id,t.status,t.amount,t.from_user,t.to_user,t.created_at,t.last_reminded_at,t.reminder_count,s.enabled,s.reminders_enabled,s.last_broadcast_at,m.role FROM settlement_transfers t JOIN games g ON g.id=t.game_id JOIN event_members m ON m.event_id=g.event_id AND m.user_id=? LEFT JOIN settlement_notification_settings s ON s.game_id=g.id WHERE t.game_id=? AND t.id=? AND g.status='settled' AND (m.role IN ('host','cohost') OR (m.role='member' AND (t.from_user=? OR t.to_user=?)))").bind(actor,gameId,transferId,actor,actor).first<ScopeRow>();
 const record=await read();if(!record)return null;
 const latest=await db.prepare("SELECT d.claimed_at,d.state,d.accepted AS dispatch_accepted,o.attempted,o.accepted,o.failed,o.suppressed FROM pkr_payment_reminder_observations o JOIN pkr_reminder_dispatch d ON d.reminder_key=o.reminder_key AND d.event_id=o.event_id WHERE o.event_id=? AND o.game_id=? AND o.transfer_id=? ORDER BY d.claimed_at DESC,d.reminder_key DESC LIMIT 1").bind(record.event_id,gameId,transferId).first<Attempt>();
 let schedule:ReminderSchedule='unavailable',next:number|null=null;
 if(!['owed','not_received'].includes(record.status))schedule='not_required';
 else if(record.enabled!==1||record.reminders_enabled!==1)schedule='disabled';
 else if(stamp(record.created_at)&&stamp(record.last_broadcast_at)&&(record.last_reminded_at===null||stamp(record.last_reminded_at))&&stamp(now)&&record.amount>0&&record.from_user){
  const anchor=paymentReminderAnchor(record.created_at,record.last_broadcast_at,record.last_reminded_at);
  if(anchor>now){schedule='scheduled';next=anchor}
  else{
   const claimed=await db.prepare('SELECT reminder_key FROM pkr_reminder_dispatch WHERE reminder_key=? AND event_id=?').bind(paymentReminderKey(transferId,anchor,now),record.event_id).first();
   if(claimed){schedule='scheduled';next=anchor+(Math.floor((now-anchor)/PAYMENT_REMINDER_GAP)+1)*PAYMENT_REMINDER_GAP}
   else {schedule='eligible';next=now}
  }
 }
 // Reject membership or status changes while reading. Never publish another account's data.
 const after=await read();if(!after||JSON.stringify(after)!==JSON.stringify(record))throw Error('Reminder scope changed. Refresh and retry.');
 return verifyReminderReport({event_id:record.event_id,game_id:gameId,transfer_id:transferId,viewer_id:actor,current_status:record.status,checked_at:now,reminder_count:record.reminder_count,latest:latest?outcome(latest):null,next_eligible_at:next,schedule,history_may_be_incomplete:true},{roomId:record.event_id,gameId,transferId,memberId:actor});
}
