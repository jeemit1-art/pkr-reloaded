import test from 'node:test';import assert from 'node:assert/strict';
import * as web from '../../frontend/src/lib/batch5-notification-rooms.ts';
import * as native from '../src/batch5-notification-rooms.ts';
import {deliveryEvidence,confirmEvidence} from '../src/device-delivery.ts';
const rooms=[{id:'a',name:'Same club',role:'host',status:'active'},{id:'b',name:'Same club',role:'member',status:'active'},{id:'c',name:'Other club',role:'cohost',status:'active'},{id:'d',name:'Old club',role:'host',status:'ended'},{id:'foreign',name:'Not approved',role:'guest',status:'active'}];
for(const [label,m] of [['web',web],['native',native]]){
 test(label+' independent exact club IDs, namesakes, failures and identity changes',async()=>{
  const calls=[],o={viewer:'owner',readAccount:async()=>({id:'owner'}),readClubs:async()=>rooms,active:()=>true,readStatus:async id=>{calls.push(id);if(id==='c')throw Error('offline');return id==='a'}};
  assert.deepEqual((await m.checkClubRegistrations(o)).map(r=>[r.id,r.registered]),[['a',true],['b',false],['c',null]]);
  assert.deepEqual(calls,['a','b','c']);
  await assert.rejects(m.checkClubRegistrations({...o,readAccount:async()=>({id:'different'})}),/account changed/);
  await assert.rejects(m.checkClubRegistrations({...o,readClubs:async()=>[...rooms,rooms[0]]}),/inventory/);
  let read=0;await assert.rejects(m.checkClubRegistrations({...o,readClubs:async()=>++read===1?rooms:rooms.slice(1)}),/membership changed/);
  let active=true;await assert.rejects(m.checkClubRegistrations({...o,active:()=>active,readStatus:async()=>{active=false;return true}}),/account changed/);
 });
 test(label+' restore only explicit opt-in and verify saved result',async()=>{
  let preference='on',registered=false,active=true,writes=0,reads=0;
  const o={active:()=>active,preference:async()=>preference,authorise:async()=>{},status:async()=>{reads++;return {registered}},register:async()=>{writes++;registered=true;return {registered:true}}};
  for(const opt of ['off',null]){preference=opt;assert.equal(await m.restorePreferredRegistration(o),'skipped')}
  assert.equal(writes,0);assert.equal(reads,0);preference='on';registered=true;
  assert.equal(await m.restorePreferredRegistration(o),'verified');assert.equal(writes,0);
  registered=false;assert.equal(await m.restorePreferredRegistration(o),'restored');assert.equal(writes,1);
  registered=false;await assert.rejects(m.restorePreferredRegistration({...o,status:async()=>({registered:null})}),/could not be verified/);
  await assert.rejects(m.restorePreferredRegistration({...o,authorise:async()=>{throw Error('Permission denied')}}),/Permission denied/);
  assert.equal(writes,1);
  assert.equal(await m.restorePreferredRegistration({...o,status:async()=>{preference='off';return {registered:false}}}),'skipped');assert.equal(writes,1);
  preference='on';await assert.rejects(m.restorePreferredRegistration({...o,status:async()=>({registered:false}),register:async()=>({registered:true})}),/could not be verified/);
  active=false;assert.equal(await m.restorePreferredRegistration(o),'skipped');assert.equal(writes,1);
 });
}
test('provider acceptance is never closed-app receipt',()=>{
 const e=deliveryEvidence({accepted:true,meaning:'expo_queue_accepted_not_device_delivered'},1000);assert.equal(e.receivedAt,null);
 assert.equal(confirmEvidence(e,999,1100),null);assert.equal(confirmEvidence(e,1000,1100)?.receivedAt,1100);
 assert.equal(deliveryEvidence({accepted:true},1000).outcome,'unverified');
});
