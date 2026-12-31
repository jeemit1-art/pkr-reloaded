import type {Env} from './types';
import {countsFor,emptyCounts,deliveryChannels,reportRange,utcDay,validCounts,type DeliveryChannel,type DeliveryCounts,type DeliveryReport,type DeliveryRow} from './notification-diagnostics-contract';
export const deliveryDiagnosticsEnabled=(env:Env)=>env.PKR_NOTIFICATION_DELIVERY_V2==='1';
// Counts are recorded after the dispatch, without recipient data. Telemetry
// failure must not turn an accepted provider response into a retry.
export async function recordDelivery(env:Env,eventId:string,channel:DeliveryChannel,counts:DeliveryCounts,at=Date.now()){
 if(!deliveryDiagnosticsEnabled(env)||env.PKR_ENV==='staging'||!eventId||!validCounts(counts)||!counts.attempted&&!counts.suppressed)return;
 try{
  await env.DB.prepare(`INSERT INTO pkr_notification_delivery_daily(event_id,day_utc,channel,attempted,accepted,failed,suppressed)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id,day_utc,channel) DO UPDATE SET
    attempted=attempted+excluded.attempted,accepted=accepted+excluded.accepted,failed=failed+excluded.failed,suppressed=suppressed+excluded.suppressed`)
    .bind(eventId,utcDay(at),channel,counts.attempted,counts.accepted,counts.failed,counts.suppressed).run();
 }catch{console.error('PKR notification diagnostic recording unavailable');}
}
// Per-device decisions are computed before dispatch. Policy failure suppresses
// delivery. A false/throwing send is not confirmed by the provider. Use
// bounded groups rather than opening an unbounded number of connections.
export async function collectDelivery<T>(items:readonly T[],permit:(item:T)=>Promise<boolean>,send:(item:T)=>Promise<boolean>):Promise<DeliveryCounts>{
 let attempted=0,accepted=0,suppressed=0;
 for(let i=0;i<items.length;i+=20){
  const outcomes=await Promise.all(items.slice(i,i+20).map(async item=>{
   let allowed=false;try{allowed=await permit(item)}catch{}
   if(!allowed)return 'suppressed';
   try{return await send(item)?'accepted':'failed'}catch{return 'failed'}
  }));
  for(const outcome of outcomes){if(outcome==='suppressed')suppressed++;else{attempted++;if(outcome==='accepted')accepted++}}
 }
 return countsFor(attempted,accepted,suppressed);
}
export async function readDeliveryReport(env:Env,eventId:string,at=Date.now()):Promise<DeliveryReport>{
 const range=reportRange(at);const unavailable={event_id:eventId,available:false,...range,rows:[],reminders:null};
 if(!deliveryDiagnosticsEnabled(env))return unavailable;
 try{
  const data=await env.DB.prepare(`SELECT channel,SUM(attempted) AS attempted,SUM(accepted) AS accepted,SUM(failed) AS failed,SUM(suppressed) AS suppressed
    FROM pkr_notification_delivery_daily WHERE event_id=? AND day_utc>=? AND day_utc<=? GROUP BY channel`).bind(eventId,range.from_day,range.to_day).all<DeliveryRow>();
  if(data.results.some(v=>!deliveryChannels.includes(v.channel)||!validCounts(v))||new Set(data.results.map(v=>v.channel)).size!==data.results.length)throw Error('Unreconciled counts');
  const attention=await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN state IN ('claimed','uncertain') THEN 1 ELSE 0 END),0) AS unresolved, COALESCE(SUM(CASE WHEN state='not_confirmed' THEN 1 ELSE 0 END),0) AS not_confirmed FROM pkr_reminder_dispatch WHERE event_id=? AND claimed_at>=? AND claimed_at<?").bind(eventId,Math.floor(Date.parse(range.from_day)/1000),Math.floor(Date.parse(range.to_day)/1000)+86400).first<{unresolved:number;not_confirmed:number}>();
  if(!attention||!Number.isSafeInteger(attention.unresolved)||attention.unresolved<0||!Number.isSafeInteger(attention.not_confirmed)||attention.not_confirmed<0)throw Error('Invalid reminder counts');
  return {event_id:eventId,available:true,...range,reminders:{unresolved:attention.unresolved,not_confirmed:attention.not_confirmed},rows:deliveryChannels.map(channel=>{const v=data.results.find(x=>x.channel===channel);return {channel,...(v?{attempted:v.attempted,accepted:v.accepted,failed:v.failed,suppressed:v.suppressed}:emptyCounts())}})};
 }catch{return unavailable}
}
