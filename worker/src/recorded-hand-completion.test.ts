
import {test} from 'vitest';
import assert from 'node:assert/strict';
import {reviewRecordedCompletion} from './recorded-hand-completion';
const opening=[{display_name:'A',seat_number:1,opening_chips:100},{display_name:'B',seat_number:2,opening_chips:100}],hand={dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0};
const a=(display_name:string,action:string,chips=0,street='pre')=>({display_name,action,chips,street});
const posts=[a('A','post',10),a('B','post',20)];
const review=(actions:ReturnType<typeof a>[],stacks=opening)=>reviewRecordedCompletion(9,hand,stacks,actions);
test('cannot record winners with missing blinds, an outstanding call or incomplete later streets',()=>{
 assert.equal(review([]).ready,false);
 assert.equal(review(posts).ready,false);
 assert.equal(review([...posts,a('A','call',10),a('B','check')]).ready,false);
 assert.equal(review([...posts,a('A','allin',90)]).ready,false);
});
test('observed fold-out, fully called all-in and completed river are eligible for review',()=>{
 assert.equal(review([...posts,a('A','fold')]).ready,true);
 assert.equal(review([...posts,a('A','allin',90),a('B','allin',80)]).ready,true);
 assert.equal(review([...posts,a('A','allin',90),a('B','call',80)], [opening[0],{...opening[1],opening_chips:120}]).ready,true);
 const pre=[...posts,a('A','call',10),a('B','check')];
 const streets=['flop','turn','river'].flatMap(s=>[a('B','check',0,s),a('A','check',0,s)]);
 assert.equal(review([...pre,...streets.slice(0,-1)]).ready,false);
 assert.equal(review([...pre,...streets]).ready,true);
});
test('zero balance without explicit all-in requires review; no synthetic actions are added',()=>{
 assert.equal(review(posts,[{...opening[0],opening_chips:10},opening[1]]).ready,false);
 const before=JSON.stringify(posts);review(posts);assert.equal(JSON.stringify(posts),before);
});
