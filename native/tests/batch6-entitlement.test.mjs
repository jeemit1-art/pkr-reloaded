import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as native from '../src/membership-access.ts';
import * as web from '../../frontend/src/lib/membership-access.ts';
const t=1800000000000,sec=t/1000;
const base={id:'a',plan:'trial',is_active:false,has_payment:false,billing_portal_available:false,free_game_available:false,free_game_in_progress:false,max_groups:1,max_seats:9,plan_expires_at:null,access_checked_at:sec};
for(const [label,m] of [['web',web],['native',native]]){
 const read=patch=>m.parseMembership({...base,...patch},'a',t),e=(patch,now=t)=>m.entitlementEvidence(read(patch),'a',true,now);
 test(label+' lifetime, active paid, expired, player and missing evidence preserve entitlement boundaries',()=>{
  const life={plan:'lifetime',is_active:true,max_groups:null,max_seats:15,has_payment:true,billing_portal_available:true,plan_expires_at:sec+100};
  assert.deepEqual([e(life).source,e(life).date,e(life).manageExisting],['Complimentary lifetime access','Not applicable',false]);
  const paid={plan:'pro',is_active:true,has_payment:true,billing_portal_available:true,max_groups:null,max_seats:15,plan_expires_at:sec+100};
  assert.equal(e(paid).dateLabel,'Recorded paid-through');assert.equal(e(paid).manageExisting,true);assert.equal(e(paid,sec*1000+100000),null);
  const expired={has_payment:true,billing_portal_available:true,plan_expires_at:sec-60};assert.equal(e(expired).status,'Recorded access expiry has passed');assert.equal(e(expired).dateLabel,'Saved access expiry');
  assert.equal(e({}).source,'No paid billing link verified');assert.equal(e({is_active:true,free_game_available:true}).status,'Introductory first-game offer');
  assert.equal(e({id:'b'}),null);assert.equal(e({billing_portal_available:'yes'}),null);assert.equal(e({},t+300000),null);
 });
 test(label+' recovery rechecks exact signed-in account before and after the authoritative plan read; failed or cancelled reads do not unlock',async()=>{
  let calls=0;const identity=async()=>{calls++;return {id:'a'}},plan=async()=>base,now=()=>t;
  const saved=await m.readOwnEntitlement('a',identity,plan,()=>true,now);assert.equal(saved.accountId,'a');assert.equal(calls,2);
  await assert.rejects(m.readOwnEntitlement('a',async()=>({id:'b'}),async()=>{throw Error('should not read plan')},()=>true,now),/account changed/);
  let i=0;await assert.rejects(m.readOwnEntitlement('a',async()=>({id:++i===1?'a':'b'}),plan,()=>true,now),/account or saved entitlement changed/);
  await assert.rejects(m.readOwnEntitlement('a',identity,async()=>({...base,id:'b'}),()=>true,now),/could not be verified/);
  await assert.rejects(m.readOwnEntitlement('a',identity,async()=>{throw Error('offline')},()=>true,now),/offline/);
  let active=true;await assert.rejects(m.readOwnEntitlement('a',identity,async()=>{active=false;return base},()=>active,now));
 });
}
