
import {test,expect} from 'vitest';
import {readHandStage,advanceHandStage,stageTerms,stageChanged} from './hand-stage';
const now=20000,levels=[[1,5,10,0,600,0],[2,0,0,0,300,1],[3,10,20,5,600,0]];
const base=readHandStage({levels,before:['running',1,19000,0],after:['running',1,19000,0]},now);
test('forward playing stages use a fixed schedule and exact observed terms',()=>{
 expect(stageChanged(base)).toBe(false);
 expect(()=>advanceHandStage(base,2,now)).toThrow();
 const next=advanceHandStage(base,3,now);
 expect(next.after).toEqual(['paused',3,now,0]);
 expect(stageChanged(next)).toBe(true);
 stageTerms(next,{nominal_small_blind:10,nominal_big_blind:20,nominal_ante:5});
 expect(()=>stageTerms(next,{nominal_small_blind:5,nominal_big_blind:10})).toThrow();
 expect(()=>advanceHandStage(next,1,now)).toThrow();
 expect(()=>readHandStage({...next,after:['running',3,now,0]},now)).toThrow();
 expect(advanceHandStage(next,3,now+1).before).toEqual(next.after);
});
