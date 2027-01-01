import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readDeletionRecord,canRequestDeletion,deletionStatusText,submitVerifiedDeletion} from '../src/lib/deletion-readback.ts';
const record=(id='r',status='requested',updated_at=100)=>({id,status,requested_at:100,updated_at});
test('distinguish an explicit null from missing, malformed, or unavailable saved status',()=>{
 assert.equal(readDeletionRecord({request:null}),null);assert.equal(canRequestDeletion(null),true);
 for(const v of [null,{}, {request:undefined},{request:{...record(),status:'other'}},{request:{...record(),updated_at:99}},{request:{...record(),id:''}}])assert.throws(()=>readDeletionRecord(v),/verified/);
 for(const s of ['requested','processing','completed'])assert.equal(canRequestDeletion(readDeletionRecord({request:record('r',s)})),false);
 assert.equal(canRequestDeletion(record('r','cancelled')),true);
 assert.equal(deletionStatusText(record('r','processing')),'Current request: processing');
});
test('a lost acknowledgement is confirmed from persisted account records, without another POST',async()=>{
 let current=null,writes=0;
 const read=async()=>({request:current}),write=async()=>{writes++;current=record();throw Error('lost reply')};
 assert.deepEqual(await submitVerifiedDeletion(read,write,null,()=>true),record());
 assert.deepEqual(await submitVerifiedDeletion(read,write,null,()=>true),record());assert.equal(writes,1);
});
test('no mutation on failed pre-read, changed reviewed state, or changed account',async()=>{
 let writes=0;const write=async()=>{writes++};
 await assert.rejects(submitVerifiedDeletion(async()=>{throw Error('offline')},write,null,()=>true),/offline/);
 await assert.rejects(submitVerifiedDeletion(async()=>({request:record('r','cancelled',101)}),write,null,()=>true),/changed/);
 let active=true;await assert.rejects(submitVerifiedDeletion(async()=>{active=false;return {request:null}},write,null,()=>active),/account changed/);
 assert.equal(writes,0);
});
test('unconfirmed write does not claim success; a completed record cannot be submitted again',async()=>{
 let writes=0;const write=async()=>{writes++};
 await assert.rejects(submitVerifiedDeletion(async()=>({request:null}),write,null,()=>true),/No new deletion request/);assert.equal(writes,1);
 assert.equal((await submitVerifiedDeletion(async()=>({request:record('r','completed')}),write,null,()=>true)).status,'completed');assert.equal(writes,1);
 let active=true;await assert.rejects(submitVerifiedDeletion(async()=>({request:null}),async()=>{writes++;active=false},null,()=>active),/account changed/);assert.equal(writes,2);
});
