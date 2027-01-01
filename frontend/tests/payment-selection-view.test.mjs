import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentSelection,paymentSelectionToken,selectablePayment,savedPaymentTone} from '../src/lib/payment-selection-view.ts';
const room='a',scope=JSON.stringify([room,'viewer','club','reconciliation','all']);
const record=(id,status='owed',amount=2500)=>({game:{id:'game',event_id:room,status:'settled',scheduled_at:123,results_token:'saved'},transfer:{id,from:'viewer',to:'other',amount,status,paid_at:null,from_name:'Viewer',to_name:'Other'}});
test('visible eligible selections, exact totals and already-matching exclusions',()=>{
 const owed=record('one'),paid=record('two','paid',4000),legacy=record('three','legacy');
 let v=paymentSelection([owed,paid,legacy],room,scope,[],true);
 assert.equal(v.options.length,2);assert.equal(v.excluded,1);assert.equal(v.amount,0);
 v=paymentSelection([owed,paid,legacy],room,scope,v.tokens,true);
 assert.equal(v.amount,6500);assert.equal(v.selected.length,2);assert(v.all);assert.equal(v.paid.length,1);assert.equal(v.owed.length,1);
 assert.equal(paymentSelection([owed,paid],room,scope,[paymentSelectionToken(scope,owed)],true).mixed,true);
});
test('selection cannot cross scopes, hidden records, changed amount/status or account',()=>{
 const row=record('one'),token=paymentSelectionToken(scope,row);
 for(const changed of [{...row,transfer:{...row.transfer,amount:100}},{...row,transfer:{...row.transfer,status:'paid'}},{...row,game:{...row.game,results_token:'other'}},{...row,transfer:{...row.transfer,to:'different'}}])assert.equal(paymentSelection([changed],room,scope,[token],true).selected.length,0);
 assert.equal(paymentSelection([row],room,'different scope',[token],true).selected.length,0);
 assert.equal(paymentSelection([row],'another club',scope,[token],true).selected.length,0);
 assert.equal(paymentSelection([],room,scope,[token],true).selected.length,0);
 assert.equal(paymentSelection([row],room,scope,[token],false).selected.length,0);
 assert.equal(paymentSelection([row,row],room,scope,[token],true).options.length,0);
});
test('invalid, self, legacy or historical records cannot be selected',()=>{
 const row=record('one');
 for(const bad of [record('bad','legacy'),record('bad','unknown'),record('bad','owed',0),record('bad','owed',1.5),{...row,game:{...row.game,historical_import:true}},{...row,game:{...row.game,payment_history:'unverified'}},{...row,transfer:{...row.transfer,to:'viewer'}}])assert.equal(selectablePayment(bad,room),false);
});
test('pending and disputed are warnings; paid, zero and club totals neutral',()=>{
 assert.equal(savedPaymentTone('mine','viewer',record('x').transfer),'loss');
 assert.equal(savedPaymentTone('mine','other',record('x').transfer),'gain');
 for(const state of ['payer_claimed','not_received','legacy'])assert.equal(savedPaymentTone('mine','viewer',record('x',state).transfer),'warn');
 assert.equal(savedPaymentTone('mine','other',record('x','paid').transfer),'neutral');
 assert.equal(savedPaymentTone('club','viewer',record('x').transfer),'neutral');
 assert.equal(savedPaymentTone('mine','viewer',record('x','owed',0).transfer),'neutral');
});
