import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyReminderReport,reminderSummary} from '../src/lib/payment-reminder-contract.ts';
const scope={roomId:'a',gameId:'g',transferId:'t',memberId:'u'};
const initial={event_id:'a',game_id:'g',transfer_id:'t',viewer_id:'u',current_status:'owed',checked_at:1800000000,reminder_count:0,next_eligible_at:1800086400,schedule:'scheduled',history_may_be_incomplete:true};
test('PAY13 scoped provider outcome is not device receipt or financial status',()=>{
 for(const [outcome,accepted,expected] of [['accepted',1,'Provider accepted — receipt not confirmed'],['not_confirmed',0,'Provider acceptance not confirmed'],['suppressed',0,'Suppressed by notification policy'],['no_devices',0,'No eligible registered devices'],['uncertain',null,'Attempt outcome uncertain'],['pending',null,'Attempt reserved — outcome not recorded']]){
  const report=verifyReminderReport({...initial,latest:{attempted_at:initial.checked_at-1,outcome,accepted}},scope);assert(reminderSummary(report).includes(expected));assert(reminderSummary(report).some(x=>x.includes('never proves device receipt or payment')));
 }
});
test('PAY13 wrong identities, false acceptance and invalid future eligibility rejected',()=>{
 const valid={...initial,latest:{attempted_at:initial.checked_at-1,outcome:'not_confirmed',accepted:0}};
 for(const patch of [{event_id:'b'},{viewer_id:'other'},{transfer_id:'other'},{reminder_count:-1},{next_eligible_at:null},{current_status:'paid'},{latest:{...valid.latest,accepted:1}},{latest:{...valid.latest,outcome:'accepted',accepted:0}}])assert.throws(()=>verifyReminderReport({...valid,...patch},scope));
});
