import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialFilters,nativePaymentRows,nativePlayerBalances,validDates,eligibleCorrection,samePayment} from '../src/payment-workspace.ts';
const game={id:'g',event_id:'club',status:'settled',scheduled_at:Date.parse('2026-11-26T14:00:00Z')/1000,results_token:'saved'};
const row=(id,from,to,status,amount=2500)=>({game,transfer:{id,game_id:game.id,from,to,from_name:'Example',to_name:'Example',status,amount}});
const rows=[row('out','a','b','owed'),row('in','b','a','payer_claimed'),row('paid','b','a','paid'),row('legacy','a','b','legacy'),row('unrelated','c','b','owed')];
test('canonical sections and immutable identity',()=>{
 const ids=(section,scope='mine',patch={})=>nativePaymentRows(rows,'a',scope,section,{...initialFilters(section),...patch}).map(r=>r.transfer.id);
 assert.deepEqual(ids('outstanding'),['out']);assert.deepEqual(ids('confirmations'),['in']);assert.deepEqual(ids('history'),['paid']);
 assert.deepEqual(ids('history','mine',{status:'all'}),['in','legacy','out','paid']);
 assert.deepEqual(ids('reconciliation'),[]);assert.deepEqual(ids('reconciliation','club',{playerId:'c'}),['unrelated']);
 assert.deepEqual(ids('outstanding','mine',{from:'2026-11-27',to:'2026-11-27'}),['out']);
 assert.equal(validDates('2026-02-30',''),false);assert.equal(validDates('2026-11-28','2026-11-27'),false);
});
test('balances use original open records; historical records cannot be corrected',()=>{
 const a=nativePlayerBalances(rows).find(x=>x.id==='a');assert.equal(a.payable,2500);assert.equal(a.receivable,0);assert.equal(a.awaiting,2500);
 assert.equal(eligibleCorrection(rows[0]),true);assert.equal(eligibleCorrection(rows[3]),false);
 assert(samePayment(rows[0],rows[0]));assert(!samePayment(rows[0],{...rows[0],transfer:{...rows[0].transfer,amount:1}}));
});
