import type {Env} from './types';
import {deliveryDiagnosticsEnabled} from './notification-diagnostics';
import {observedReminderSend,type ReminderCounts} from './operational-jobs';
// Atomic reservation prevents two overlapping cron invocations from sending
// the same occurrence. An uncertain outcome stays visible in the audit table
// and is not retried automatically; a human may investigate it separately.
export type ReminderObservation={started:()=>Promise<void>;finished:(accepted:number)=>Promise<void>};
export async function dispatchReminder(env:Env,eventId:string,key:string,now:number,send:()=>Promise<number>,observation?:ReminderObservation,metrics?:ReminderCounts):Promise<number>{
 if(env.PKR_ENV==='staging')return 0;
 if(!deliveryDiagnosticsEnabled(env)){
  // Original gated deployment path: maintain pre-existing KV behaviour.
  if(await env.KV.get(key)){if(metrics)metrics.suppressed++;return 0;}
  const accepted=await observedReminderSend(send,metrics);
  if(accepted>0)await env.KV.put(key,'1',{expirationTtl:48*3600});
  return accepted;
 }
 // Honour prior deployments' accepted game reminders at rollout. No new
 // KV write is needed: D1, not eventual KV visibility, controls new sends.
 if(key.startsWith('game-reminder:')&&await env.KV.get(key)){if(metrics)metrics.suppressed++;return 0;}
 const reserved=await env.DB.prepare("INSERT OR IGNORE INTO pkr_reminder_dispatch(reminder_key,event_id,claimed_at,state) VALUES(?,?,?,'claimed')").bind(key,eventId,now).run();
 if(reserved.meta.changes!==1){if(metrics)metrics.suppressed++;return 0;}
 // Optional observation records only this acquired occurrence, never a skipped duplicate.
 try{await observation?.started()}catch{console.error('PKR payment reminder observation unavailable')}
 let accepted=0;
 try{
  accepted=await observedReminderSend(send,metrics);if(!Number.isSafeInteger(accepted)||accepted<0)throw Error('Invalid push acknowledgement');
 }catch(e){
  await env.DB.prepare("UPDATE pkr_reminder_dispatch SET state='uncertain',finished_at=? WHERE reminder_key=? AND state='claimed'").bind(now,key).run().catch(()=>{});
  console.error('PKR reminder dispatch not confirmed');return 0;
 }
 // A failed status write must never trigger a second send. The reservation
 // itself is already durable and an unresolved claim is diagnosable.
 try{await env.DB.prepare("UPDATE pkr_reminder_dispatch SET state=?,finished_at=?,accepted=? WHERE reminder_key=? AND state='claimed'").bind(accepted>0?'accepted':'not_confirmed',now,accepted,key).run()}catch{if(metrics)metrics.failed++;console.error('PKR reminder acknowledgement recording unavailable')}
 try{await observation?.finished(accepted)}catch{console.error('PKR payment reminder outcome unavailable')}
 return accepted;
}
