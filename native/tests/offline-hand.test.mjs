
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareHand,readHandJournal,addObservation,setObservedBoard,observedPot,handPrefix,actionFingerprint,handRoster} from '../src/offline-hand.ts';
const now=10000,hash='a'.repeat(64),rh='b'.repeat(64);
const g={id:'g',event_id:'r',status:'active',seats:9,players:[{user_id:'a',seat_number:1,display_name:'A',buy_ins:1},{user_id:'b',seat_number:2,display_name:'B',buy_ins:1}]};
const h={id:'h',game_id:'g',hand_no:1,mode:'manual',voided:0,result:null,pot_chips:0,board:[],actions:[]};
const a={id:'native-observed-11111111-1111-4111-8111-111111111111',user:'a',seat:1,street:'pre',action:'bet',chips:50};
const b={id:'native-observed-22222222-2222-4222-8222-222222222222',user:'b',seat:2,street:'pre',action:'call',chips:50};
const server=(d,name)=>({id:d.id,user_id:d.user,display_name:name,street:d.street,action:d.action,chips:d.chips});
test('durable action IDs recover an already-confirmed prefix without duplicate replay',()=>{
 let r=prepareHand(g,h,'host','scope',hash,rh,now);r=addObservation(r,a,now+1);r=addObservation(r,b,now+2);
 r=setObservedBoard(r,['A♠','K♥','T♦'],now+3);
 assert.equal(observedPot(r),100);assert.ok(!JSON.stringify(r).includes('"display_name"'));
 const fresh=readHandJournal(JSON.stringify(r),'scope',now+4);
 assert.deepEqual(handPrefix(fresh,g,{...h,pot_chips:50,actions:[server(a,'A')]},hash,rh),{count:1,boardMatched:false,done:false});
 assert.deepEqual(handPrefix(fresh,g,{...h,pot_chips:100,actions:[server(a,'A'),server(b,'B')],board:r.board},hash,rh),{count:2,boardMatched:true,done:true});
 assert.throws(()=>handPrefix(fresh,g,{...h,pot_chips:50,actions:[{...server(a,'A'),id:'other-device'}]},hash,rh));
 assert.throws(()=>handPrefix(fresh,g,h,'c'.repeat(64),rh));
 assert.throws(()=>handPrefix(fresh,{...g,status:'settled'},h,hash,rh));
});
test('expired journals remain eligible for online review, not local edits',()=>{
 const r=addObservation(prepareHand(g,h,'host','scope',hash,rh,now),a,now+1);
 assert.throws(()=>readHandJournal(JSON.stringify(r),'scope',now+43200000));
 assert.equal(readHandJournal(JSON.stringify(r),'scope',now+43200000,true).actions.length,1);
 assert.throws(()=>addObservation(r,b,now+43200000));
 assert.throws(()=>addObservation(r,a,now+2));
 assert.throws(()=>addObservation(r,{...b,action:'check',chips:2},now+2));
 assert.throws(()=>setObservedBoard(r,['A♠','A♠'],now+2));
 assert.throws(()=>readHandJournal(JSON.stringify(r),'other',now+1,true));
});


import {readFileSync} from 'node:fs';
import {prepareNextHand,startLocalHand,recordLocalResult,clearLocalResult,pendingHand} from '../src/offline-hand.ts';
import {localAccounting,resultAccounting,resultMatches} from '../src/offline-hand-accounting.ts';
test('native accounting rules remain identical to the Worker rules',()=>{
 for(const m of ['poker-betting-rules','poker-pot-accounting','poker-stack-audit','hand-start-layout','recorded-hand-completion','hand-blind-terms']){
  const server=readFileSync(new URL('../../worker/src/'+m+'.ts',import.meta.url),'utf8');
  const native=readFileSync(new URL('../src/poker/'+m+'.ts',import.meta.url),'utf8').replace(/from '(\.\/[^']+)\.ts'/g,"from '$1'");
  assert.equal(native,server,m);
 }
});
test('prepared next full hand persists physical opening counts, enforces the same rules and accounts for all chips',()=>{
 const start=prepareNextHand({...g,current_hand_no:4},'host','scope','native-hand-11111111-1111-4111-8111-111111111111',hash,rh,now);
 assert.equal(start.number,5);assert.equal(pendingHand(start),false);
 assert.throws(()=>addObservation(start,a,now+1));
 assert.throws(()=>startLocalHand(start,1,[[1,100]],now+1));
 let r=startLocalHand(start,1,[[1,100],[2,100]],now+1);
 assert.equal(pendingHand(r),true);assert.deepEqual(r.stack.layout,{capacity:9,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0});
 const move=(i,user,seat,action,chips,street='pre')=>({id:'native-observed-'+String(i).repeat(8)+'-1111-4111-8111-111111111111',user,seat,street,action,chips});
 r=addObservation(r,move(3,'a',1,'post',10),now+2);
 r=addObservation(r,move(4,'b',2,'post',20),now+3);
 assert.throws(()=>addObservation(r,move(5,'b',2,'raise',30),now+4));
 assert.throws(()=>addObservation(r,move(5,'a',1,'allin',91),now+4));
 r=addObservation(r,move(5,'a',1,'allin',90),now+4);
 r=addObservation(r,move(6,'b',2,'allin',80),now+5);
 assert.equal(localAccounting(r).pots.grossChips,200);
 r=recordLocalResult(r,'native-result-11111111-1111-4111-8111-111111111111',[[1,2]],now+6);
 const closed=resultAccounting(r,r.result.choices);
 assert.equal(closed.audit.closing_total,200);assert.equal(closed.audit.unsettled_pot_chips,0);
 assert.deepEqual(closed.audit.stacks.map(s=>s.closing_chips),[100,100]);
 assert.throws(()=>addObservation(r,move(7,'a',1,'check',0),now+7));
 assert.throws(()=>recordLocalResult(r,'native-result-22222222-2222-4222-8222-222222222222',[[1]],now+7));
 assert.equal(clearLocalResult(r,now+7).result,undefined);
 assert.deepEqual(readHandJournal(JSON.stringify(r),'scope',now+8),r);
});

test('offline recorded straddle is explicit, durable and unavailable heads-up',()=>{
 const g3={...g,players:[...g.players,{user_id:'c',seat_number:3,display_name:'C',buy_ins:1}]};
 const start=prepareNextHand(g3,'host','scope','native-hand-11111111-1111-4111-8111-111111111111',hash,rh,now);
 const r=startLocalHand(start,1,[[1,100],[2,100],[3,100]],now+1,1);
 assert.equal(r.stack.layout.straddle,1);
 assert.equal(readHandJournal(JSON.stringify(r),'scope',now+2).stack.layout.straddle,1);
 const duo=prepareNextHand(g,'host','scope','native-hand-22222222-1111-4111-8111-111111111111',hash,rh,now);
 assert.throws(()=>startLocalHand(duo,1,[[1,100],[2,100]],now+1,1));
});

test('new prepared offline hand retains explicit immutable nominal blind amounts',()=>{
 const g3={...g,hand_terms_enabled:true,players:[...g.players,{user_id:'c',seat_number:3,display_name:'C',buy_ins:1}]};
 const start=prepareNextHand(g3,'host','scope','native-hand-11111111-1111-4111-8111-111111111111',hash,rh,now);
 assert.equal(start.termsCapable,true);
 assert.throws(()=>startLocalHand(start,1,[[1,100],[2,2],[3,100]],now+1,0));
 assert.throws(()=>startLocalHand(start,1,[[1,100],[2,2],[3,100]],now+1,0,{nominal_small_blind:10,nominal_big_blind:5}));
 const r=startLocalHand(start,1,[[1,100],[2,2],[3,100]],now+1,0,{nominal_small_blind:1,nominal_big_blind:4});
 assert.equal(readHandJournal(JSON.stringify(r),'scope',now+2).stack.layout.nominal_big_blind,4);
});
