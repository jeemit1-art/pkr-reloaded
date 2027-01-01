import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmSavedSetting,preferenceMatches,quietMatches} from '../src/lib/notification-setting-readback.ts';
const state=enabled=>({available:true,preferences:[{category:'game',enabled}]});
const match=x=>preferenceMatches(x,'game',true);
test('lost reply and retry do not duplicate a saved setting',async()=>{
 let saved=false,writes=0,reads=0;
 const read=async()=>{reads++;return state(saved)},write=async()=>{writes++;saved=true;throw Error('lost response')};
 assert.equal((await confirmSavedSetting(read,write,match,()=>true)).preferences[0].enabled,true);
 await confirmSavedSetting(read,write,match,()=>true);assert.equal(writes,1);assert.equal(reads,3);
});
test('unconfirmed or unavailable readback never claims saved',async()=>{
 let writes=0,reads=0;
 await assert.rejects(confirmSavedSetting(async()=>{reads++;return state(false)},async()=>{writes++},match,()=>true),/not confirmed/);
 assert.equal(writes,1);assert.equal(reads,2);
 await assert.rejects(confirmSavedSetting(async()=>({available:false,preferences:[]}),async()=>{writes++},match,()=>true),/verified/);
 assert.equal(writes,1);
});
test('scope changes stop write/readback; malformed records fail closed',async()=>{
 let active=true,writes=0,reads=0;
 await assert.rejects(confirmSavedSetting(async()=>{active=false;return state(false)},async()=>{writes++},match,()=>active),/Account or club changed/);assert.equal(writes,0);
 active=true;await assert.rejects(confirmSavedSetting(async()=>{reads++;return state(false)},async()=>{active=false;writes++},match,()=>active),/Account or club changed/);
 assert.equal(reads,1);assert.equal(writes,1);
 assert.throws(()=>match({available:true,preferences:[...state(true).preferences,...state(false).preferences]}),/verified/);
 assert.throws(()=>preferenceMatches(state(true),'missing',true),/unavailable/);
});
test('quiet hours require exact saved window and disabled state',()=>{
 const q={start_hour:22,end_hour:8,timezone:'Australia/Brisbane'};
 assert(quietMatches({available:true,quiet:q},q));assert(!quietMatches({available:true,quiet:{...q,end_hour:7}},q));assert(quietMatches({available:true,quiet:null},null));assert(!quietMatches({available:true,quiet:q},null));
 assert.throws(()=>quietMatches({available:true,quiet:{...q,start_hour:25}},q),/verified/);
});
