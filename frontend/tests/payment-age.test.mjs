import {test} from 'node:test';
import assert from 'node:assert/strict';
import {paymentAge,paymentAgeLabel} from '../src/lib/payment-age.ts';
const game={status:'settled'},stamp=s=>Date.parse(s)/1000;
const now=stamp('2026-12-31T15:00:00Z');
const transfer=(created_at,status='owed',amount=1001)=>({created_at,status,amount});
test('PAY12 current Brisbane day and prior month from recording, never game date',()=>{
 assert.deepEqual(paymentAge(game,transfer(now-60),now),{kind:'recorded',days:0,recordedDay:'2027-01-01'});
 assert.deepEqual(paymentAge(game,transfer(stamp('2026-11-30T15:00:00Z')),now),{kind:'recorded',days:31,recordedDay:'2026-12-01'});
 assert.equal(paymentAgeLabel(game,transfer(now-60),now),'Recorded today · due date not recorded');
 assert.equal(paymentAgeLabel(game,transfer(now-86400),now),'1 day since recording · due date not recorded');
});
test('PAY12 crosses Brisbane midnight despite being the same UTC date',()=>{
 const before=stamp('2026-12-31T13:59:59Z'),after=stamp('2026-12-31T14:00:00Z');
 assert.equal(paymentAge(game,transfer(before),after).days,1);
});
test('PAY12 rejects missing, invalid or future recording dates and never invents age',()=>{
 for(const v of [undefined,null,0,-1,now+1,'2026-11-30',NaN,now*1000]){
  assert.deepEqual(paymentAge(game,transfer(v),now),{kind:'unknown'});
  assert.equal(paymentAgeLabel(game,transfer(v),now),'Recording date unavailable · due date not recorded');
 }
});
test('PAY12 eligible open states only, no ageing of paid or historical records',()=>{
 for(const status of ['owed','not_received','payer_claimed'])assert.equal(paymentAge(game,transfer(now-60,status),now).kind,'recorded');
 for(const status of ['paid','legacy','unknown'])assert.equal(paymentAgeLabel(game,transfer(now-60,status),now),null);
 assert.equal(paymentAgeLabel({...game,historical_import:true},transfer(now-60),now),null);
 assert.equal(paymentAgeLabel({...game,payment_history:'unverified'},transfer(now-60),now),null);
 assert.equal(paymentAgeLabel({status:'active'},transfer(now-60),now),null);
 assert.equal(paymentAgeLabel(game,transfer(now-60,'owed',0),now),null);
});
