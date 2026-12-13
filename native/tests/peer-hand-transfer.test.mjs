import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareNextHand} from '../src/offline-hand.ts';
import {singleHandQueue,queueTail,addPreparedGuest} from '../src/offline-hand-queue.ts';
import {standbyQueue,retireQueue,outgoingCheckpoint,receiveCheckpoint,privateAddress} from '../src/peer-hand-transfer.ts';
import {projectCashGuests,removeCashGuests} from '../src/cash-hand-transition.ts';
const now=10000,hash='a'.repeat(64),rh='b'.repeat(64),pair={pair:'a'.repeat(32),secret:'b'.repeat(64)};
const g={id:'g',event_id:'r',status:'active',format:'cash',seats:9,offline_guests_enabled:true,players:[{user_id:'a',seat_number:1,display_name:'A',buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:2},{user_id:'b',seat_number:2,display_name:'B',buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:2}]};
const guest=['manual_offline_00000000-0000-4000-8000-000000000003',3,'New guest',100,1000];
const cash=[['a',1,1,1000,2],['b',2,1,1000,2]];
const prepared=(scope,id)=>singleHandQueue({...prepareNextHand(g,'host',scope,id,hash,rh,now),cash,cashIdentityVersion:2});
test('new guest cash and seat evidence reverses exactly',()=>{
 const after=projectCashGuests(cash,[guest],9);
 assert.deepEqual(removeCashGuests(after,[guest],9),cash);
 assert.throws(()=>projectCashGuests(cash,[[...guest.slice(0,1),2,...guest.slice(2)]],9));
});
test('one-time explicit handover preserves provisional guest and fences source',()=>{
 const source=prepared('one','native-hand-00000000-0000-4000-8000-000000000001');
 const target=prepared('two','native-hand-00000000-0000-4000-8000-000000000002');
 const observed=addPreparedGuest(source,guest,now+1);
 const reserved=standbyQueue(target,pair,now+1);
 assert.throws(()=>outgoingCheckpoint(observed,now+1));
 const retired=retireQueue(observed,pair,now+2);
 const packet=outgoingCheckpoint(retired,now+2);
 assert.equal(queueTail(retired).peer.role,'retired');
 const imported=receiveCheckpoint(reserved,packet,now+3);
 assert.equal(imported.session,'two');assert.deepEqual(queueTail(imported).start.guests,[guest]);
 assert.equal(queueTail(imported).peer,undefined);
 assert.throws(()=>receiveCheckpoint(imported,packet,now+4));
 assert.throws(()=>retireQueue(retired,{...pair,pair:'c'.repeat(32)},now+3));
 assert.throws(()=>receiveCheckpoint({...reserved,owner:'other'},packet,now+3));
});
test('LAN rejects public and malformed destinations',()=>{
 assert.equal(privateAddress('192.168.1.50'),'192.168.1.50');
 assert.throws(()=>privateAddress('8.8.8.8'));assert.throws(()=>privateAddress('192.168.1.050'));
});
