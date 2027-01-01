import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyInvitedGame,matchesInvitedAction,reviewInvitedAction,saveInvitedAction} from '../src/lib/invited-game-readback.ts';
const fixture=()=>({game:{id:'game',event_id:'club',club:'Club',scheduled_at:2000000000,status:'scheduled',seats:9},club_access:false,choices:[{value:'19:00',label:'19:00',status:'yes'},{value:'later',label:'Later',status:'maybe'},{value:'out',label:'Out',status:'no'}],mine:null,available:8,occupied:[1],waitlist:null,result:null,transfers:[]});
const yes={kind:'rsvp',choice:'19:00',seat:2},maybe={kind:'rsvp',choice:'later',seat:2},join={kind:'waitlist',action:'join'},withdraw={kind:'waitlist',action:'withdraw'};
const mine={id:'rsvp',display_name:'Member',arrival_option:'19:00',status:'yes',seat_number:2};
test('verify exact game and optional club access, and do not accept duplicate reply choices',()=>{
 const d=fixture();assert.equal(verifyInvitedGame(d,'game'),d);
 assert.throws(()=>verifyInvitedGame(d,'wrong'),/authorised/);
 assert.throws(()=>verifyInvitedGame(d,'game','wrong'),/authorised/);
 assert.throws(()=>verifyInvitedGame(d,'game','club',true),/authorised/);
 assert.throws(()=>verifyInvitedGame({...d,choices:[...d.choices,d.choices[0]]},'game'),/verified/);
});
test('review seat availability, cutoff, and original assigned-seat semantics',()=>{
 const d=fixture();assert.deepEqual(reviewInvitedAction(d,maybe,1),{...maybe,seat:null});
 assert.throws(()=>reviewInvitedAction(d,{...yes,seat:1},1),/seat/);
 const closed={...d,planning:{deadline_closed:true}};
 assert.throws(()=>reviewInvitedAction(closed,yes,1),/deadline/);assert.deepEqual(reviewInvitedAction(closed,withdraw,1),withdraw);
 assert(matchesInvitedAction({...d,mine},yes));assert(!matchesInvitedAction({...d,mine:{...mine,seat_number:3}},yes));
 assert(matchesInvitedAction({...d,mine:{...mine,seat_number:null},result:{seat_number:2}},yes));
 assert(!matchesInvitedAction({...d,mine:{...mine,seat_number:null}},yes));
});
test('lost write reply and repeat save require exact readback without duplicate write',async()=>{
 let d=fixture(),writes=0;const read=async()=>d,write=async()=>{writes++;d={...d,mine};throw Error('lost response')};
 assert.equal((await saveInvitedAction(read,write,yes,()=>true,()=>1)).mine.id,'rsvp');
 await saveInvitedAction(read,write,yes,()=>true,()=>1);assert.equal(writes,1);
});
test('waitlist joins and withdrawals are verified; wrong or missing saved state cannot succeed',async()=>{
 let d=fixture(),writes=0;
 const read=async()=>d,write=async a=>{writes++;d={...d,waitlist:{status:a.action==='join'?'offered':'withdrawn',expires_at:null}}};
 assert.equal((await saveInvitedAction(read,write,join,()=>true,()=>1)).waitlist.status,'offered');
 assert.equal((await saveInvitedAction(read,write,withdraw,()=>true,()=>1)).waitlist.status,'withdrawn');
 assert.equal(writes,2);
 await assert.rejects(saveInvitedAction(read,async()=>{},yes,()=>true,()=>1),/not confirmed/);
 let active=true;await assert.rejects(saveInvitedAction(async()=>{active=false;return d},async()=>{writes++},yes,()=>active,()=>1),/changed/);assert.equal(writes,2);
});
