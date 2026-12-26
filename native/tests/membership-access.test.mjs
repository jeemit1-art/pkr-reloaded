import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMembership,membershipView} from '../src/membership-access.ts';
const t=1800000000000,seconds=t/1000;
const base={id:'host',plan:'trial',is_active:false,has_payment:false,free_game_available:false,free_game_in_progress:false,max_groups:1,max_seats:9,plan_expires_at:null,access_checked_at:seconds};
const read=(v={},account='host')=>parseMembership({...base,...v},account,t);
const view=(v={},now=t,connected=true,account='host')=>membershipView(read(v),account,connected,now);
test('verified membership distinguishes free player, first-game offer, paid plans and lifetime',()=>{
 assert.equal(view().state,'player');
 assert.equal(view({is_active:true,free_game_available:true}).state,'free_game');
 assert.equal(view({free_game_in_progress:true}).state,'free_in_progress');
 const starter={plan:'starter',is_active:true,has_payment:true,plan_expires_at:seconds+120};
 assert.equal(view(starter).state,'starter');
 assert.equal(view({...starter,plan:'pro',max_groups:null,max_seats:15}).state,'pro');
 assert.equal(view({plan:'lifetime',is_active:true,max_groups:null,max_seats:15}).state,'lifetime');
 assert.equal(view({has_payment:true}).state,'billing_attention');
});
test('malformed, expired, inconsistent, cross-account and old server responses are not membership proof',()=>{
 for(const patch of [{access_checked_at:undefined},{id:'other'},{plan:'pro',max_groups:null,max_seats:15},
  {is_active:'true'},{max_seats:15},{plan_expires_at:'1800000001'},{free_game_available:true},
  {plan:'starter',is_active:true,has_payment:false,plan_expires_at:seconds+100},
  {plan:'starter',is_active:true,has_payment:true,plan_expires_at:seconds}]){
  assert.equal(read(patch),null);
 }
 assert.equal(read({},'other'),null);
 assert.equal(parseMembership(null,'host',t),null);
});
test('network failure, account changes, clock rollback, stale reads and elapsed paid-through dates cannot display verified access',()=>{
 const paid={plan:'starter',is_active:true,has_payment:true,plan_expires_at:seconds+120};
 assert.equal(view(paid,t,false).state,'unverified');
 assert.equal(view(paid,t,true,'other').state,'unverified');
 assert.equal(view(paid,t-1).state,'unverified');
 assert.equal(view(paid,t+120000).state,'unverified');
 assert.equal(view({},t+300000).state,'unverified');
 assert.equal(view(paid,t+119000).state,'starter');
});
