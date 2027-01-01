import test from 'node:test';
import assert from 'node:assert/strict';
import {homePaymentAmounts,homePaymentMetrics,homePaymentDestination,homePaymentQuery} from '../src/lib/payment-state.ts';
const member='u',rows=[{from:'u',to:'x',amount:12500,status:'owed'},{from:'x',to:'u',amount:2345,status:'not_received'},{from:'x',to:'u',amount:7500,status:'payer_claimed'},{from:'u',to:'x',amount:6000,status:'paid'},{from:'y',to:'x',amount:9000,status:'not_received'}];
test('D01 verified personal totals use immutable IDs and separate confirmation and disputed balances',()=>{
 assert.deepEqual(homePaymentAmounts(rows,member),{payable:12500,receivable:2345,confirmation:7500});
 assert.deepEqual(homePaymentMetrics(homePaymentAmounts(rows,member)).map(x=>x.cents),[12500,2345,7500]);
 assert.deepEqual(homePaymentAmounts([],member),{payable:0,receivable:0,confirmation:0});
 for(const data of [null,[...rows,{from:'u',to:'x',amount:1,status:'legacy'}],[...rows,{from:'u',to:'x',amount:-1,status:'owed'}]])assert.equal(homePaymentAmounts(data,member),null);
 assert.deepEqual(homePaymentMetrics(homePaymentAmounts(rows,member,true)).map(x=>x.cents),[null,null,null]);
});
test('D01 destinations always open the personal corresponding payment records',()=>{
 for(const [target,section,direction] of [['pay','outstanding','pay'],['receive','outstanding','receive'],['confirmations','confirmations','all']]){
  assert.deepEqual(homePaymentDestination(target),{section,direction});
  const query=new URL(homePaymentQuery('club/a',target),'https://example.invalid').searchParams;
  assert.equal(query.get('room'),'club/a');assert.equal(query.get('paymentsScope'),'mine');assert.equal(query.get('paymentSection'),section);assert.equal(query.get('paymentGroup'),direction);
 }
});
