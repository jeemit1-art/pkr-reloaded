import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currency,verifyGames,verifyDetail,personalGames,personalResult,personalLedger,paymentAction,paymentStatus} from '../src/records.ts';
const game=(id,room='club',extra={})=>({id,event_id:room,scheduled_at:1700000000,location:'Fixture',seats:9,status:'settled',results_token:null,...extra});
const player=(id,game_id='game',extra={})=>({game_id,user_id:id,display_name:'Example',seat_number:1,buy_ins:1,buy_in_total:5000,cashout:7000,net:2000,...extra});
const transfer=(id,from,to,status='owed',amount=2500,game_id='game')=>({id,game_id,from,to,from_name:'From',to_name:'To',status,amount});
test('exact-cent formatting preserves sign, missing records and zero',()=>{
 assert.equal(currency(-12345,true),'-$123.45');
 assert.equal(currency(12345,true),'+$123.45');
 assert.equal(currency(0),'$0.00');assert.equal(currency(null),'Not recorded');assert.equal(currency(1.5),'Not recorded');
});
test('room validation refuses foreign and repeated records',()=>{
 assert.throws(()=>verifyGames([game('a','other')],'club'),/verified/);
 assert.throws(()=>verifyGames([game('a'),game('a')],'club'),/verified/);
 assert.throws(()=>verifyDetail({...game('game','other'),players:[player('member')]},'club','game'));
 assert.throws(()=>verifyDetail({...game('game'),players:[player('member','other')]},'club','game'));
 assert.throws(()=>verifyDetail({...game('game'),players:[player('member'),player('member')]},'club','game'));
 const saved=verifyDetail({...game('game'),players:[player('member','game',{buy_in_total:null,cashout:null,net:null})]},'club','game');
 assert.equal(saved.players[0].net,null);
});
test('performance uses reviewed exact player links, not name matching',()=>{
 const leader={user_id:'member',display_name:'Example',games_played:2,games_won:1,total_net:2000,biggest_win:2000,biggest_loss:0,source_game_players:[{game_id:'game',user_id:'verified-alias'},{game_id:'missing',user_id:'member'}]};
 const selected=personalGames(leader,'member',[game('game'),game('unrelated')],'club',5);
 assert.equal(selected.missing,1);assert.deepEqual(selected.wanted.map(g=>g.id),['game']);
 const saved={...game('game'),players:[player('verified-alias'),player('same-name')]};
 assert.equal(personalResult(saved,'club','game',selected.refs.get('game')).user_id,'verified-alias');
 assert.throws(()=>personalResult(saved,'club','game',new Set(['verified-alias','same-name'])),/ambiguous/);
 assert.throws(()=>personalGames({...leader,identity_review_required:true},'member',[game('game')],'club',5),/verification/);
 assert.throws(()=>personalGames(leader,'other',[game('game')],'club',5));
});
test('only own canonical transfers contribute; received, historical and pending confirmation remain separate',()=>{
 const ledger={games:[game('game'),game('imported','club',{historical_import:true,payment_history:'unverified'})],transfers:[
  transfer('a','member','other','owed',5000),
  transfer('b','other','member','not_received',7000),
  transfer('c','member','other','payer_claimed',3000),
  transfer('d','other','member','paid',4000),
  transfer('e','other','member','legacy',100000),
  transfer('f','unrelated','someone','owed',999999)
 ]};
 const p=personalLedger(ledger,'club','member');
 assert.equal(p.items.length,5);assert.equal(p.payable,5000);assert.equal(p.receivable,7000);
 assert.equal(p.awaiting,3000);assert.equal(p.unverified,1);assert.equal(p.historicalGames,1);
 assert.equal(paymentStatus('payer_claimed'),'Sent — awaiting receipt');
 assert.equal(paymentStatus('legacy'),'Historical — unverified');
});
test('incomplete, duplicated, invalid and inferred historical transfers fail closed',()=>{
 const base={games:[game('game')],transfers:[transfer('a','member','other')]};
 for(const bad of [
  {...base,games:[game('game','foreign')]},
  {...base,transfers:[base.transfers[0],base.transfers[0]]},
  {...base,transfers:[transfer('a','member','other','unknown')]},
  {...base,transfers:[transfer('a','member','other','owed',1.5)]},
  {...base,transfers:[transfer('a','member','member')]},
  {...base,transfers:[transfer('a','member','other','owed',5000,'missing')]},
  {...base,games:[game('game','club',{historical_import:true})]}
 ])assert.throws(()=>personalLedger(bad,'club','member'));
});
test('payment confirmation is restricted to actual payer or recipient and eligible state',()=>{
 assert.deepEqual(paymentAction(transfer('t','member','other'),'member',true),['sent']);
 assert.deepEqual(paymentAction(transfer('t','member','other'),'member',false),[]);
 assert.deepEqual(paymentAction(transfer('t','member','other'),'other',true),[]);
 assert.deepEqual(paymentAction(transfer('t','other','member','payer_claimed'),'member',true),['received','not_received']);
 for(const status of ['paid','legacy'])assert.deepEqual(paymentAction(transfer('t','member','other',status),'member',true),[]);
 assert.deepEqual(paymentAction(transfer('t','other','member','payer_claimed'),'unrelated',true),[]);
});

import {verifyPaymentUpdate} from '../src/records.ts';
test('requires exact saved payment state, amount, recipient and receipt evidence',()=>{
 for(const [prev,action,next,actor] of [['owed','sent','payer_claimed','a'],['payer_claimed','received','paid','b'],['payer_claimed','not_received','not_received','b']]){
  const before=transfer('t','a','b',prev),saved={...before,status:next,paid_at:next==='paid'?123:null};
  const check=(patch,response={ok:true,status:next})=>verifyPaymentUpdate(before,action,actor,response,{games:[game('game')],transfers:[{...saved,...patch}]},'club');
  check({});check({},null);
  for(const change of [{amount:1},{to:'c'},{status:prev},{paid_at:next==='paid'?null:42},{id:'x'}])assert.throws(()=>check(change));
  assert.throws(()=>check({},{ok:true,status:prev}));
 }
});
