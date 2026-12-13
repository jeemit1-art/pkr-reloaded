
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readHandStage,advanceHandStage,stageTerms,stageChanged} from '../src/hand-stage.ts';
const now=20000,levels=[[1,5,10,0,600,0],[2,0,0,0,300,1],[3,10,20,5,600,0]];
const base=readHandStage({levels,before:['running',1,19000,0],after:['running',1,19000,0]},now);
test('forward playing stages use a fixed schedule and exact observed terms',()=>{
 assert.equal(stageChanged(base),false);
 assert.throws(()=>advanceHandStage(base,2,now));
 const next=advanceHandStage(base,3,now);
 assert.deepEqual(next.after,['paused',3,now,0]);
 assert.equal(stageChanged(next),true);
 stageTerms(next,{nominal_small_blind:10,nominal_big_blind:20,nominal_ante:5});
 assert.throws(()=>stageTerms(next,{nominal_small_blind:5,nominal_big_blind:10}));
 assert.throws(()=>advanceHandStage(next,1,now));
 assert.throws(()=>readHandStage({...next,after:['running',3,now,0]},now));
 assert.deepEqual(advanceHandStage(next,3,now+1).before,next.after);
});
