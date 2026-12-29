import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDraft,reviseDraft,draftState,offlineSyncBody,recoverSeats,seatSnapshot} from '../src/cash-drafts.ts';
const p={game_id:'g',user_id:'a',display_name:'Fixture A',seat_number:1,buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:7};
const g={id:'g',event_id:'r',status:'active',format:'cash',seats:9,scheduled_at:123,players:[p]};
test('repeated offline capture retains original baseline and revision after restart',()=>{
 const first=makeDraft('host',g,p,[2,2000,null]);
 const restored=recoverSeats(seatSnapshot(g,'host','session',1000),'session',2000).game;
 const second=reviseDraft(JSON.parse(JSON.stringify(first)),makeDraft('host',restored,restored.players[0],[3,3000,2500]),restored);
 assert.equal(second.created,first.created);assert.deepEqual(second.before,[1,1000,null]);assert.equal(second.revision,7);
 assert.deepEqual(offlineSyncBody(second,g),{seat_number:1,expected_revision:7,before:[1,1000,null],after:[3,3000,2500]});
});
test('stale, partial, matched and moved server seats cannot be automatically rebased or sent',()=>{
 const d=makeDraft('host',g,p,[2,2000,1000]);
 for(const latest of [{...p,revision:8},{...p,buy_ins:2,buy_in_total:2000,revision:8},{...p,buy_ins:2,buy_in_total:2000,cashout:1000,revision:8},{...p,seat_number:2,revision:8}]){
  const other={...g,players:[latest]};
  assert.notEqual(draftState(d,other),'ready');assert.throws(()=>offlineSyncBody(d,other));
  assert.throws(()=>reviseDraft(d,makeDraft('host',other,latest,[3,3000,2000]),other));
 }
 assert.throws(()=>offlineSyncBody(d,{...g,status:'settled'}));
 const legacy={...g,players:[{...p,revision:undefined}]};
 assert.throws(()=>offlineSyncBody(makeDraft('host',legacy,legacy.players[0],[2,2000,null]),legacy));
});
