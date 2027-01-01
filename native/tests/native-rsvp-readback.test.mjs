import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeRsvpChoices,scopedRsvpBoard,reviewNativeRsvp,verifiedNativeRsvp} from '../src/native-rsvp-readback.ts';
const selection={choice:'19:00',status:'yes',seat:2};
const guest={id:'self',display_name:'Same name',status:'yes',arrival_option:'19:00',seat_number:2};
const board=()=>({account_bound:true,my_rsvp_id:'self',event:{id:'club'},game:{id:'game',status:'scheduled',seats:9,scheduled_at:2000000000},options:['19:00','20:30'],responses:[{value:'late',label:'After work',status:'yes'},{value:'maybe',label:'Maybe later',status:'maybe'},{value:'not-coming',label:'Out',status:'no'}],guests:[guest],players:[]});
const receipt={ok:true,id:'self',account_bound:true,status:'yes',arrival_option:'19:00',seat_number:2};
test('preserve configured time and custom responses, including Maybe',()=>{
 assert.deepEqual(nativeRsvpChoices(board()).map(c=>[c.value,c.status]),[['19:00','yes'],['20:30','yes'],['late','yes'],['maybe','maybe'],['not-coming','no']]);
 assert(nativeRsvpChoices({...board(),responses:[]}).some(c=>c.value==='maybe'));
 assert.deepEqual(nativeRsvpChoices({...board(),options:['wrong']}),[]);
 assert.deepEqual(nativeRsvpChoices({...board(),options:['19:00','19:00']}),[]);
});
test('scope, exact choice meaning, deadline and seat validity',()=>{
 const b=board();assert.equal(scopedRsvpBoard(b,'club','game'),b);assert.throws(()=>scopedRsvpBoard(b,'other','game'),/verified/);
 assert.throws(()=>scopedRsvpBoard({...b,guests:[guest,guest]},'club','game'),/verified/);
 assert.deepEqual(reviewNativeRsvp(b,selection,1),selection);
 assert.deepEqual(reviewNativeRsvp(b,{choice:'maybe',status:'maybe',seat:2},1),{choice:'maybe',status:'maybe',seat:null});
 assert.throws(()=>reviewNativeRsvp(b,{...selection,status:'no'},1),/changed/);
 assert.throws(()=>reviewNativeRsvp({...b,planning:{deadline_at:1}},selection,1),/closed/);
 assert.throws(()=>reviewNativeRsvp(b,{...selection,seat:10},1),/seat/);
});
test('account-bound saved ID and choice, not name, confirms an uncertain response',()=>{
 const b=board();assert.equal(verifiedNativeRsvp(b,selection).id,'self');
 assert.equal(verifiedNativeRsvp(b,selection,receipt,'self').id,'self');
 assert.equal(verifiedNativeRsvp({...b,my_rsvp_id:'someone'},selection),null);
 assert.equal(verifiedNativeRsvp(b,selection,{...receipt,id:'other'}),null);
 assert.equal(verifiedNativeRsvp(b,selection,null,'other'),null);
 assert.equal(verifiedNativeRsvp({...b,guests:[{...guest,seat_number:3}]},selection),null);
});
test('legacy requires server receipt and original edit proof, never name-only; assigned seat is explicit',()=>{
 const b={...board(),account_bound:false,my_rsvp_id:null};
 assert.equal(verifiedNativeRsvp(b,selection),null);
 assert.equal(verifiedNativeRsvp(b,selection,{...receipt,account_bound:false,edit_token:'a'.repeat(64)}).id,'self');
 assert.equal(verifiedNativeRsvp(b,selection,{...receipt,account_bound:false,edit_token:'bad'}),null);
 const assigned={...board(),guests:[{...guest,seat_number:null}],players:[{display_name:'Same name',seat_number:2}]};
 assert.equal(verifiedNativeRsvp(assigned,selection,receipt).id,'self');
 assert.equal(verifiedNativeRsvp(assigned,selection),null);
});
