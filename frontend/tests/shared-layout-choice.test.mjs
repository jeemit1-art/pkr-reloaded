import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sharedLayoutPreview,verifiedSharedLayout,saveVerifiedSharedLayout} from '../src/lib/shared-layout-choice.ts';
const record=(layout,event_id='club')=>({event_id,layout,updated_at:null});
test('the preview describes the same game-first order, changing only summary and record priorities',()=>{
 const command=sharedLayoutPreview('command'),live=sharedLayoutPreview('live');
 assert.equal(command[0],live[0]);assert.equal(command[1],live[2]);assert.equal(command[2],live[1]);
 assert.equal(new Set(command).size,3);
});
test('lost acknowledgement and already-saved retry verify the exact club without duplicate writes',async()=>{
 let current=record('command'),writes=0,reads=0;
 const read=async()=>{reads++;return current},write=async layout=>{writes++;current=record(layout);throw Error('lost reply')};
 assert.equal(await saveVerifiedSharedLayout(read,write,'club','command','live',()=>true),'live');
 assert.equal(await saveVerifiedSharedLayout(read,write,'club','command','live',()=>true),'live');
 assert.equal(writes,1);assert.equal(reads,3);
});
test('unavailable, foreign or unconfirmed readback cannot claim a saved layout',async()=>{
 let writes=0;
 assert.throws(()=>verifiedSharedLayout(record('other'),'club'),/verified/);
 await assert.rejects(saveVerifiedSharedLayout(async()=>record('command','foreign'),async()=>{writes++},'club','command','live',()=>true),/verified/);
 assert.equal(writes,0);
 await assert.rejects(saveVerifiedSharedLayout(async()=>record('command'),async()=>{writes++},'club','command','live',()=>true),/not confirmed/);
 assert.equal(writes,1);
 let active=true;await assert.rejects(saveVerifiedSharedLayout(async()=>{active=false;return record('command')},async()=>{writes++},'club','command','live',()=>active),/changed/);
 assert.equal(writes,1);
});
test('changed scope after write prevents success and readback for a different club',async()=>{
 let active=true,reads=0,writes=0;
 await assert.rejects(saveVerifiedSharedLayout(async()=>{reads++;return record('command')},async()=>{writes++;active=false},'club','command','live',()=>active),/changed/);
 assert.equal(reads,1);assert.equal(writes,1);
});
