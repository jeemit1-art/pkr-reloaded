// PAY13: exact scope, explicit provider outcome and scheduler eligibility.
// Never interpret acceptance or a reminder as receipt or payment evidence.
export type ReminderScope={roomId:string;gameId:string;transferId:string;memberId:string};
export type ReminderOutcome='accepted'|'not_confirmed'|'suppressed'|'no_devices'|'uncertain'|'pending';
export type ReminderSchedule='eligible'|'scheduled'|'disabled'|'not_required'|'unavailable';
export type ReminderReport={event_id:string;game_id:string;transfer_id:string;viewer_id:string;current_status:string;checked_at:number;reminder_count:number;latest:{attempted_at:number;outcome:ReminderOutcome;accepted:number|null}|null;next_eligible_at:number|null;schedule:ReminderSchedule;history_may_be_incomplete:true};
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const stamp=(v:unknown):v is number=>count(v)&&v>0&&v<=253402300799;
export function verifyReminderReport(raw:unknown,scope:ReminderScope):ReminderReport{
 const r=raw as ReminderReport;
 if(!r||r.event_id!==scope.roomId||r.game_id!==scope.gameId||r.transfer_id!==scope.transferId||r.viewer_id!==scope.memberId||!['owed','not_received','payer_claimed','paid','legacy'].includes(r.current_status)||!stamp(r.checked_at)||!count(r.reminder_count)||r.history_may_be_incomplete!==true||!['eligible','scheduled','disabled','not_required','unavailable'].includes(r.schedule))throw Error('Saved reminder history could not be verified.');
 const active=r.schedule==='eligible'||r.schedule==='scheduled';
 if(active!==stamp(r.next_eligible_at)||!active&&r.next_eligible_at!==null||active&&!['owed','not_received'].includes(r.current_status)||r.schedule==='scheduled'&&r.next_eligible_at!<=r.checked_at||r.schedule==='eligible'&&r.next_eligible_at!==r.checked_at)throw Error('Saved reminder eligibility could not be verified.');
 const latest=r.latest;
 if(latest!==null){
  if(!latest||!stamp(latest.attempted_at)||latest.attempted_at>r.checked_at||!['accepted','not_confirmed','suppressed','no_devices','uncertain','pending'].includes(latest.outcome))throw Error('Invalid recorded reminder attempt.');
  if(latest.outcome==='accepted'?(!count(latest.accepted)||latest.accepted===0):['uncertain','pending'].includes(latest.outcome)?latest.accepted!==null:latest.accepted!==0)throw Error('Invalid provider acceptance evidence.');
 }
 return {event_id:r.event_id,game_id:r.game_id,transfer_id:r.transfer_id,viewer_id:r.viewer_id,current_status:r.current_status,checked_at:r.checked_at,reminder_count:r.reminder_count,latest:latest&&{attempted_at:latest.attempted_at,outcome:latest.outcome,accepted:latest.accepted},next_eligible_at:r.next_eligible_at,schedule:r.schedule,history_may_be_incomplete:true};
}
export const reminderOutcomeLabel=(o:ReminderOutcome)=>({accepted:'Provider accepted — receipt not confirmed',not_confirmed:'Provider acceptance not confirmed',suppressed:'Suppressed by notification policy',no_devices:'No eligible registered devices',uncertain:'Attempt outcome uncertain',pending:'Attempt reserved — outcome not recorded'}[o]);
const date=(value:number)=>new Date(value*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' (Brisbane)';
export function reminderSummary(r:ReminderReport):string[]{
 return [r.latest?'Last recorded attempt: '+date(r.latest.attempted_at):'No recorded reminder attempts in the available history.',
  ...(r.latest?[reminderOutcomeLabel(r.latest.outcome)]:[]),
  'Saved provider-accepted reminder count: '+r.reminder_count,
  r.schedule==='eligible'?'Next eligible: now, subject to the next scheduler run and notification policy':r.schedule==='scheduled'?'Next eligible: '+date(r.next_eligible_at!)+' (subject to notification policy)':r.schedule==='disabled'?'Automatic reminders are disabled or have not started.':r.schedule==='not_required'?'No automatic reminder for this payment status.':'Next eligible time cannot be verified.',
  'Older attempts may not have been recorded. A reminder never proves device receipt or payment.'];
}
