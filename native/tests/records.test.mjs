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

import {personalGamesForPeriod,verifiedManagerLedger} from '../src/records.ts';
import {v5TrendGeometry} from '../src/v5-performance.ts';
test('reference date ranges use only exact linked settled games and withhold incomplete evidence',()=>{
 const now=Date.parse('2026-12-27T00:00:00Z'),epoch=Math.floor(now/1000),games=[game('recent','club',{scheduled_at:epoch-10*86400}),game('earlier','club',{scheduled_at:epoch-60*86400}),game('old','club',{scheduled_at:epoch-100*86400}),game('unrelated','club',{scheduled_at:epoch})];
 const leader={user_id:'member',display_name:'Example',games_played:3,games_won:2,total_net:1000,biggest_win:2000,biggest_loss:-1000,source_game_players:games.slice(0,3).map(g=>({game_id:g.id,user_id:'member'}))};
 assert.deepEqual(personalGamesForPeriod(leader,'member',games,'club','30',now).wanted.map(g=>g.id),['recent']);
 assert.deepEqual(personalGamesForPeriod(leader,'member',games,'club','90',now).wanted.map(g=>g.id),['recent','earlier']);
 assert.deepEqual(personalGamesForPeriod(leader,'member',games,'club','all',now).wanted.map(g=>g.id),['recent','earlier','old']);
 assert.equal(personalGamesForPeriod(leader,'member',games.filter(g=>g.id!=='old'),'club','30',now).missing,1);
 assert.throws(()=>personalGamesForPeriod(leader,'other',games,'club','all',now));
 assert.throws(()=>personalGamesForPeriod({...leader,identity_review_required:true},'member',games,'club','all',now));
});
test('manager ledger is a read-only role-checked view of the existing saved statuses',()=>{
 const ledger={games:[game('game')],transfers:[transfer('a','member','other','owed',5000),transfer('b','other','member','payer_claimed',2000),transfer('c','third','fourth','not_received',3000),transfer('d','third','fourth','paid',4000),transfer('e','other','member','legacy',9000)]};
 const roster={id:'club',members:[{id:'member',role:'host'}]};
 const p=verifiedManagerLedger(ledger,'club','member',roster);
 assert.deepEqual([p.outstanding,p.awaitingPayment,p.awaitingReceipt,p.disputed,p.confirmed,p.unverified],[10000,8000,2000,3000,4000,1]);
 assert.equal(p.items.length,5);
 for(const r of [{id:'foreign',members:roster.members},{id:'club',members:[{id:'member',role:'member'}]},{id:'club',members:[{id:'other',role:'host'}]}])assert.throws(()=>verifiedManagerLedger(ledger,'club','member',r));
 assert.equal(verifiedManagerLedger(ledger,'club','member',{id:'club',members:[{id:'member',role:'cohost'}]}).outstanding,10000);
 assert.throws(()=>verifiedManagerLedger({...ledger,transfers:[...ledger.transfers,ledger.transfers[0]]},'club','member',roster));
});
test('V5 trend preserves the reference axis geometry and refuses unsafe totals',()=>{
 for(const compact of [true,false])for(const amounts of [[0],[5000],[-5000],[5000,-20000,30000],[10000,-10000,0]]){
  const rows=amounts.map((net,i)=>({date:1700000000+i*86400,net})).reverse(),g=v5TrendGeometry(rows,compact);
  assert.equal(g.width,compact?340:560);assert.equal(g.height,compact?214:230);
  assert.equal(g.points[0].value,0);assert.equal(g.net,amounts.reduce((n,x)=>n+x,0));assert.equal(g.points.length,amounts.length+1);
  assert.equal(g.points[0].x,g.left);assert.equal(g.points.at(-1).x,g.width-g.right);
  assert(g.points.every(p=>p.y>=18-1e-8&&p.y<=g.height-30+1e-8));assert(g.ticks.some(t=>t.value===0));
 }
 assert.equal(v5TrendGeometry([],true),null);assert.equal(v5TrendGeometry([{date:1,net:NaN}],true),null);
 assert.equal(v5TrendGeometry([{date:1,net:Number.MAX_SAFE_INTEGER},{date:2,net:1}],true),null);
});

import {canRecordManagerPaid,managerPaidCandidate,verifyManagerPaid} from '../src/records.ts';
test('native manager confirmation uses the existing eligible transfer and never assumes paid',()=>{
 const roster={id:'club',members:[{id:'member',role:'cohost'}]},t={...transfer('t','third','fourth','owed',2500),paid_at:null};
 const ledger={games:[game('game')],transfers:[t]},row=verifiedManagerLedger(ledger,'club','member',roster).items[0];
 assert(canRecordManagerPaid(row));assert.deepEqual(managerPaidCandidate(row,ledger,'club','member',roster),row);
 const withTransfer=patch=>({...ledger,transfers:[{...t,...patch}]});
 for(const patch of [{id:'other'},{amount:2501},{from:'other'},{to:'other'},{status:'paid'},{status:'legacy'},{status:'payer_claimed'},{paid_at:123}])
  assert.throws(()=>managerPaidCandidate(row,withTransfer(patch),'club','member',roster));
 assert.throws(()=>managerPaidCandidate(row,{...ledger,games:[game('game','club',{results_token:'changed'})]},'club','member',roster));
 assert.throws(()=>managerPaidCandidate(row,ledger,'club','member',{id:'club',members:[{id:'member',role:'member'}]}));
 const saved=withTransfer({status:'paid',paid_at:123});
 assert.equal(verifyManagerPaid(row,{ok:true,status:'paid'},saved,'club','member',roster).confirmed,2500);
 assert.equal(verifyManagerPaid(row,null,saved,'club','member',roster).confirmed,2500);
 for(const patch of [{paid_at:null},{paid_at:0},{status:'owed'},{amount:5000},{to:'other'}])
  assert.throws(()=>verifyManagerPaid(row,{ok:true,status:'paid'},{...ledger,transfers:[{...saved.transfers[0],...patch}]},'club','member',roster));
 assert.throws(()=>verifyManagerPaid(row,{ok:false,status:'paid'},saved,'club','member',roster));
 assert.throws(()=>verifyManagerPaid(row,{ok:true,status:'owed'},saved,'club','member',roster));
 assert.throws(()=>verifyManagerPaid(row,null,ledger,'club','member',roster));
 assert.throws(()=>verifyManagerPaid(row,null,saved,'club','member',{id:'club',members:[]}));
 for(const status of ['paid','legacy'])assert.equal(canRecordManagerPaid({...row,transfer:{...t,status}}),false);
 assert.equal(canRecordManagerPaid({...row,game:{...row.game,historical_import:true}}),false);
});

import {savedResultCoverage} from '../src/records.ts';
test('recorded result coverage distinguishes incomplete historical rosters and actual duplicate or foreign references',()=>{
 const games=[game('old','club',{player_count:2}),game('recent','club',{player_count:1}),game('empty','club',{player_count:0})];
 const a={user_id:'member',display_name:'Player',games_played:2,games_won:1,total_net:2000,source_game_players:[{game_id:'old',user_id:'member'},{game_id:'recent',user_id:'member'}]};
 assert.deepEqual(savedResultCoverage(games,[a],'club').map(g=>g.id),['old','empty']);
 assert.deepEqual(savedResultCoverage(games.slice(0,2),[a,{...a,user_id:'other',games_played:1,source_game_players:[{game_id:'old',user_id:'other'}]}],'club'),[]);
 assert.equal(savedResultCoverage(games,[a,{...a,user_id:'other'}],'club'),null);
 assert.equal(savedResultCoverage(games,[{...a,identity_review_required:true}],'club'),null);
 assert.equal(savedResultCoverage([game('unknown')],[],'club'),null);
 assert.equal(savedResultCoverage(games,[{...a,source_game_players:[{game_id:'foreign',user_id:'member'},{game_id:'recent',user_id:'member'}]}],'club'),null);
});

test('verified unused roster IDs do not suppress genuinely missing results or overlap settled references',()=>{
 const a={user_id:'member',display_name:'Player',games_played:1,games_won:1,total_net:2000,source_game_players:[{game_id:'old',user_id:'member'}]};
 const b={...a,user_id:'other',total_net:-2000,games_won:0,source_game_players:[{game_id:'old',user_id:'other'}]};
 const old=game('old','club',{player_count:3,reporting_unused_player_ids:['unused']});
 assert.deepEqual(savedResultCoverage([old],[a,b],'club'),[]);
 assert.deepEqual(savedResultCoverage([old],[a],'club').map(g=>g.id),['old']);
 for(const ids of [['member'],['unused','unused'],[''],['a','b','c'],null,'unused'])assert.equal(savedResultCoverage([{...old,reporting_unused_player_ids:ids}],[a,b],'club'),null);
 assert.deepEqual(savedResultCoverage([{...old,reporting_unused_player_ids:undefined}],[a,b],'club').map(g=>g.id),['old']);
});
