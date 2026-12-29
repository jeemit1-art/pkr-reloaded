
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareNextHand,startLocalHand,addObservation,recordLocalResult,readHandJournal,cashHandSnapshot,checkCashHand,rosterFingerprint} from '../src/offline-hand.ts';
import {singleHandQueue,appendLocalHand,queueTail,readHandQueue,replaceQueueTail} from '../src/offline-hand-queue.ts';
const now=10000,hash='a'.repeat(64),rh='b'.repeat(64),g={id:'g',event_id:'r',status:'active',format:'cash',seats:9,players:[{user_id:'a',seat_number:1,display_name:'A',buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:2},{user_id:'b',seat_number:2,display_name:'B',buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:2}]};
const hid=i=>'native-hand-'+String(i).repeat(8)+'-1111-4111-8111-111111111111';
const rid='native-result-11111111-1111-4111-8111-111111111111';
const move=(i,user,seat,action,chips)=>({id:'native-observed-'+String(i).repeat(8)+'-1111-4111-8111-111111111111',user,seat,street:'pre',action,chips});
test('cash transition helper is byte-identical to server accounting',()=>{
 assert.equal(readFileSync(new URL('../src/cash-hand-transition.ts',import.meta.url),'utf8'),readFileSync(new URL('../../worker/src/cash-hand-transition.ts',import.meta.url),'utf8'));
});
test('busted cash seat can continue after observed rebuy, with exact recorded cents and revisions',()=>{
 let r=prepareNextHand(g,'host','scope',hid(1),hash,rh,now);
 r=readHandJournal(JSON.stringify({...r,cash:cashHandSnapshot(g)}),'scope',now);
 r=startLocalHand(r,1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid,[[1]],now+3);
 const q=singleHandQueue(r);
 assert.throws(()=>appendLocalHand(q,hid(2),hash,now+4),/no chips/);
 const next=appendLocalHand(q,hid(2),hash,now+4,[[2,100,500]]),tail=queueTail(next);
 assert.deepEqual(tail.cash,[['a',1,1,1000,2],['b',2,2,1500,3]]);
 assert.deepEqual(tail.start.continuation.opening,[[1,200],[2,100]]);
 assert.deepEqual(tail.roster,[['a',1,1],['b',2,2]]);
 checkCashHand(g,tail,true);
 assert.throws(()=>checkCashHand(g,tail));
 const changed={...g,players:[g.players[0],{...g.players[1],buy_ins:2,buy_in_total:1500,revision:3}]};
 checkCashHand(changed,tail);
 assert.equal(rosterFingerprint(g,true),rosterFingerprint(changed,true));
 assert.throws(()=>checkCashHand({...changed,players:[changed.players[0],{...changed.players[1],revision:4}]},tail));
 assert.throws(()=>startLocalHand(tail,2,[[1,200],[2,99]],now+5));
 const started=startLocalHand(tail,2,[[1,200],[2,100]],now+5);
 assert.deepEqual(readHandQueue(JSON.stringify(replaceQueueTail(next,tail,started,now+5)),'scope',now+6).hands[1],started);
 assert.throws(()=>appendLocalHand(q,hid(2),hash,now+4,[[2,100,0]]));
 const tampered=structuredClone(next);tampered.hands[1].cash[1][3]++;
 assert.throws(()=>readHandQueue(JSON.stringify(tampered),'scope',now+5));
});


import {projectCashRebuys,originalCashRows,observedSeatMoves,carriedOpening} from '../src/cash-hand-transition.ts';
test('seat swaps preserve identities, carry chips and record a rebuy against the original player',()=>{
 const before=cashHandSnapshot(g),moves=[[1,2],[2,1]],rebuys=[[2,100,500]];
 const after=projectCashRebuys(before,rebuys,moves,9);
 assert.deepEqual(after,[['b',1,2,1500,4],['a',2,1,1000,4]]);
 assert.deepEqual(originalCashRows(after,rebuys,moves,9),before);
 assert.deepEqual(carriedOpening([[1,200],[2,0]],rebuys,moves),[[1,100],[2,200]]);
 assert.throws(()=>observedSeatMoves([[1,2]],before,9));
 assert.throws(()=>observedSeatMoves([[1,10]],before,9));
 let r=prepareNextHand(g,'host','scope',hid(1),hash,rh,now);
 r=readHandJournal(JSON.stringify({...r,cash:before,cashIdentityVersion:2}),'scope',now);
 r=startLocalHand(r,1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid,[[1]],now+3);
 const next=appendLocalHand(singleHandQueue(r),hid(2),hash,now+4,rebuys,moves),tail=queueTail(next);
 assert.deepEqual(tail.cash,after);assert.deepEqual(tail.roster,[['b',1,2],['a',2,1]]);
 checkCashHand(g,tail,true);
 const changed={...g,players:[{...g.players[0],seat_number:2,revision:4},{...g.players[1],seat_number:1,revision:4,buy_ins:2,buy_in_total:1500}]};
 checkCashHand(changed,tail);
 assert.equal(rosterFingerprint(g,true,2),rosterFingerprint(changed,true,2));
 assert.notEqual(rosterFingerprint(g,true),rosterFingerprint(changed,true));
 assert.throws(()=>startLocalHand(tail,2,[[1,200],[2,100]],now+5));
 const started=startLocalHand(tail,2,[[1,100],[2,200]],now+5);
 assert.equal(readHandQueue(JSON.stringify(replaceQueueTail(next,tail,started,now+5)),'scope',now+6).hands[1].stack.layout.dealer_seat,2);
});
