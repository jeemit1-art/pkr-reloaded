import { Env } from './types';
import { sendPushToEvent,sendPushToAccount } from './push';
import {publicGamePolicy} from './game-planning-policy';
import {visitReminderPages,gameReminderKey,paymentReminderKey,paymentReminderAnchor,PAYMENT_REMINDER_GRACE,PAYMENT_REMINDER_GAP} from './reminder-pagination';
import {paymentReminderHistoryEnabled,observePaymentReminder} from './payment-reminder-history';
import type {DeliveryCounts} from './notification-diagnostics-contract';
import {dispatchReminder} from './reminder-dispatch';
import {deliveryDiagnosticsEnabled} from './notification-diagnostics';
import {observedReminderSend,type ReminderCounts} from './operational-jobs';

const GRACE=PAYMENT_REMINDER_GRACE;
const MIN_GAP=PAYMENT_REMINDER_GAP;
const money=(c:number)=>'$'+(c%100===0?(c/100).toFixed(0):(c/100).toFixed(2));
type PaymentReminder={id:string;amount:number;from_user:string|null;from_name:string;to_name:string;game_id:string;event_id:string;results_token:string|null;event_name:string;created_at:number;last_reminded_at:number|null;last_broadcast_at:number};
type GameReminder={id:string;event_id:string;scheduled_at:number;location?:string|null;event_name:string;options_json:string|null};

export async function sendPaymentReminders(env:Env,now=Math.floor(Date.now()/1000),metrics?:ReminderCounts):Promise<void>{
 // Retain the existing staging and reviewed-settlement feature gates.
 if(env.PKR_ENV==='staging'||env.PKR_SETTLEMENT_V2!=='1')return;
 await visitReminderPages<PaymentReminder>(async after=>(await env.DB.prepare(`
    SELECT t.id, t.amount, t.from_user, t.from_name, t.to_name, g.id AS game_id, g.event_id, g.results_token, e.name AS event_name,
      t.created_at,t.last_reminded_at,config.last_broadcast_at
    FROM settlement_transfers t
    JOIN games g ON g.id=t.game_id
    JOIN events e ON e.id=g.event_id
    JOIN settlement_notification_settings config ON config.game_id=g.id
    WHERE config.enabled=1 AND config.reminders_enabled=1
      AND config.last_broadcast_at<=?
      AND g.status='settled'
      AND t.status IN ('owed','not_received')
      AND t.created_at<=?
      AND (t.last_reminded_at IS NULL OR t.last_reminded_at<=?)
      AND t.id>?
    ORDER BY t.id LIMIT 100
 `).bind(now-MIN_GAP,now-GRACE,now-MIN_GAP,after).all<PaymentReminder>()).results,async r=>{
  if(metrics)metrics.scanned++;
  if(!r.from_user){if(metrics)metrics.suppressed++;return;}
  const v2=deliveryDiagnosticsEnabled(env);
  let key:string|undefined;
  if(v2){
   if(!Number.isSafeInteger(r.created_at)||!Number.isSafeInteger(r.last_broadcast_at)||r.last_reminded_at!==null&&!Number.isSafeInteger(r.last_reminded_at))throw Error('Payment reminder eligibility could not be verified');
   const anchor=paymentReminderAnchor(r.created_at,r.last_broadcast_at,r.last_reminded_at);
   if(anchor>now){if(metrics)metrics.suppressed++;return;}
   key=paymentReminderKey(r.id,anchor,now);
  }
  let counts:DeliveryCounts|undefined;
  const observation=key&&paymentReminderHistoryEnabled(env)?observePaymentReminder(env,r.event_id,r.game_id,r.id,key,()=>counts):undefined;
  const send=()=>sendPushToAccount(env,r.event_id,r.from_user!,{
   title:`You still owe ${money(r.amount)} — ${r.event_name}`,
   body:'Once paid, tell the host or co-host so they can confirm receipt in PKR.',
   data:{gameId:r.game_id,eventId:r.event_id,type:'payment_reminder',results_token:r.results_token,...(key?{notificationId:key}:{})},
  },observation?report=>{counts=report}:undefined);
  if(metrics)metrics.eligible++;
  const accepted=key?await dispatchReminder(env,r.event_id,key,now,send,observation,metrics):await observedReminderSend(send,metrics);
  // Provider acceptance is not device receipt or proof of payment. Never
  // change an underlying financial status or amount in a reminder job.
  if(accepted>0)await env.DB.prepare("UPDATE settlement_transfers SET last_reminded_at=?, reminder_count=reminder_count+1 WHERE id=? AND status IN ('owed','not_received')").bind(now,r.id).run();
 });
}

/** Hourly game/RSVP reminders. Read in stable 100-row pages. A failed page
 * is retried without advancing its cursor. The new durable dispatch ledger
 * prevents repeating a reservation even if its provider outcome is unknown.
 */
export async function sendGameReminders(env:Env,now=Math.floor(Date.now()/1000),metrics?:ReminderCounts):Promise<void>{
 if(env.PKR_ENV==='staging')return;
 const usePolicy=env.PKR_RSVP_V2==='1';
 // Allow the next hourly run to recover a transient page failure while the
 // message is still timely. Deduplication makes the overlap safe in v2.
 const lookback=deliveryDiagnosticsEnabled(env)?3600:0;
 const slots=[{key:'day' as const,seconds:24*3600},{key:'soon' as const,seconds:2*3600}];
 for(const slot of slots){
  await visitReminderPages<GameReminder>(async after=>(await env.DB.prepare(`
    SELECT g.id,g.event_id,g.scheduled_at,g.location,e.name AS event_name,${usePolicy?'a.options_json':'NULL'} AS options_json
    FROM games g JOIN events e ON e.id=g.event_id ${usePolicy?'LEFT JOIN game_rsvp_arrivals a ON a.game_id=g.id':''}
    WHERE g.status IN ('scheduled','lobby') AND e.status!='ended'
      AND g.scheduled_at>=? AND g.scheduled_at<? AND g.id>?
    ORDER BY g.id LIMIT 100
   `).bind(now+slot.seconds-lookback,now+slot.seconds+3600,after).all<GameReminder>()).results,async g=>{
    if(metrics)metrics.scanned++;
    const policy=publicGamePolicy(g.options_json,g.scheduled_at,now);
    if(slot.key==='day'&&!policy.reminder_day||slot.key==='soon'&&!policy.reminder_soon){if(metrics)metrics.suppressed++;return;}
    if(policy.reminder_deadline&&policy.rsvp_deadline_hours===(slot.key==='day'?23:1)){if(metrics)metrics.suppressed++;return;}
    if(metrics)metrics.eligible++;
    const key=gameReminderKey(g.id,slot.key,g.scheduled_at);
    const datetime=new Date(g.scheduled_at*1000).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
    await dispatchReminder(env,g.event_id,key,now,()=>sendPushToEvent(env,g.event_id,{
     title:slot.key==='soon'?'Poker starts soon — '+g.event_name:'Poker night tomorrow — '+g.event_name,
     body:datetime+(g.location?' · '+g.location:'')+(policy.deadline_closed?'. RSVP deadline has passed.':'. Check your RSVP.'),
     data:{eventId:g.event_id,gameId:g.id,type:'game_reminder',url:'/games/'+encodeURIComponent(g.id)+'/rsvp',notificationId:key}
    }),undefined,metrics);
   });
 }
 if(!usePolicy)return;
 await visitReminderPages<GameReminder>(async after=>(await env.DB.prepare(
   "SELECT g.id,g.event_id,g.scheduled_at,e.name AS event_name,a.options_json FROM games g JOIN events e ON e.id=g.event_id JOIN game_rsvp_arrivals a ON a.game_id=g.id WHERE g.status IN ('scheduled','lobby') AND e.status!='ended' AND CASE WHEN json_valid(a.options_json) THEN json_extract(a.options_json,'$.reminder_deadline')=1 AND json_type(a.options_json,'$.rsvp_deadline_hours')='integer' AND json_extract(a.options_json,'$.rsvp_deadline_hours') BETWEEN 1 AND 168 AND g.scheduled_at-json_extract(a.options_json,'$.rsvp_deadline_hours')*3600>=? AND g.scheduled_at-json_extract(a.options_json,'$.rsvp_deadline_hours')*3600<? ELSE 0 END AND g.id>? ORDER BY g.id LIMIT 100"
 ).bind(now+3600-lookback,now+7200,after).all<GameReminder>()).results,async g=>{
  if(metrics)metrics.scanned++;
  const policy=publicGamePolicy(g.options_json,g.scheduled_at,now);
  if(!policy.reminder_deadline||policy.deadline_at===null||policy.deadline_closed){if(metrics)metrics.suppressed++;return;}
  if(metrics)metrics.eligible++;
  const key=gameReminderKey(g.id,'deadline',policy.deadline_at);
  const date=new Date(policy.deadline_at*1000).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
  await dispatchReminder(env,g.event_id,key,now,()=>sendPushToEvent(env,g.event_id,{
   title:'RSVP closes soon — '+g.event_name,body:'Please confirm your attendance before '+date+' (Brisbane).',
   data:{eventId:g.event_id,gameId:g.id,type:'game_reminder',url:'/games/'+encodeURIComponent(g.id)+'/rsvp',notificationId:key}
  }),undefined,metrics);
 });
}
