import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normaliseRsvpPolicy,reviewRsvpPolicy,savedRsvpPolicy,saveVerifiedRsvpPolicy} from '../src/lib/rsvp-policy-readback.ts';
const at=2000000000,now=at-86400*10,scope={gameId:'game',eventId:'club',scheduledAt:at};
const original={rsvp_deadline_hours:24,reminder_day:true,reminder_soon:true,reminder_deadline:true};
const desired={...original,rsvp_deadline_hours:48,reminder_soon:false};
const board=p=>({event:{id:'club'},game:{id:'game',status:'scheduled',scheduled_at:at},planning:p});
test('normalise open deadline and reject invalid or past cutoffs',()=>{
 assert.deepEqual(normaliseRsvpPolicy({...original,rsvp_deadline_hours:0}),{...original,rsvp_deadline_hours:0,reminder_deadline:false});
 assert.throws(()=>reviewRsvpPolicy({...original,rsvp_deadline_hours:169},at,now));
 assert.throws(()=>reviewRsvpPolicy(original,at,at-3600));
 assert.throws(()=>reviewRsvpPolicy({...original,reminder_day:1},at,now));
});
test('saved policy checks exact club, game, time and pre-game status',()=>{
 assert.deepEqual(savedRsvpPolicy(board(original),'game',at,'club'),original);
 for(const b of [{...board(original),event:{id:'other'}},{...board(original),game:{...board(original).game,id:'other'}},{...board(original),game:{...board(original).game,scheduled_at:at+60}},{...board(original),game:{...board(original).game,status:'active'}},{...board(original),planning:undefined}])assert.throws(()=>savedRsvpPolicy(b,'game',at,'club'));
});
test('lost response and already saved retry do not issue duplicate writes',async()=>{
 let saved=original,writes=0,reads=0;
 const read=async()=>{reads++;return board(saved)},write=async p=>{writes++;saved=p;throw Error('lost reply')};
 assert.deepEqual(await saveVerifiedRsvpPolicy(read,write,scope,original,desired,()=>true,()=>now),desired);
 await saveVerifiedRsvpPolicy(read,write,scope,original,desired,()=>true,()=>now);
 assert.equal(writes,1);assert.equal(reads,3);
});
test('another host or changed session blocks write; exact reminder readback required',async()=>{
 let writes=0;
 await assert.rejects(saveVerifiedRsvpPolicy(async()=>board({...original,reminder_day:false}),async()=>{writes++},scope,original,desired,()=>true,()=>now),/Another host/);assert.equal(writes,0);
 let saved=original;
 await assert.rejects(saveVerifiedRsvpPolicy(async()=>board(saved),async p=>{writes++;saved={...p,reminder_soon:true}},scope,original,desired,()=>true,()=>now),/not confirmed/);assert.equal(writes,1);
 let active=true;
 await assert.rejects(saveVerifiedRsvpPolicy(async()=>{active=false;return board(original)},async()=>{writes++},scope,original,desired,()=>active,()=>now),/changed/);assert.equal(writes,1);
});
