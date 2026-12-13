
import {test,expect} from 'vitest';
import {reviewRecordedCompletion} from './recorded-hand-completion';
const opening=[{display_name:'A',seat_number:1,opening_chips:100},{display_name:'B',seat_number:2,opening_chips:100}],hand={dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0};
const a=(display_name:string,action:string,chips=0,street='pre')=>({display_name,action,chips,street});
const posts=[a('A','post',10),a('B','post',20)];
const review=(actions:ReturnType<typeof a>[],stacks=opening)=>reviewRecordedCompletion(9,hand,stacks,actions);
test('cannot record winners with missing blinds, an outstanding call or incomplete later streets',()=>{
 expect(review([]).ready).toBe(false);
 expect(review(posts).ready).toBe(false);
 expect(review([...posts,a('A','call',10),a('B','check')]).ready).toBe(false);
 expect(review([...posts,a('A','allin',90)]).ready).toBe(false);
});
test('observed fold-out, fully called all-in and completed river are eligible for review',()=>{
 expect(review([...posts,a('A','fold')]).ready).toBe(true);
 expect(review([...posts,a('A','allin',90),a('B','allin',80)]).ready).toBe(true);
 expect(review([...posts,a('A','allin',90),a('B','call',80)], [opening[0],{...opening[1],opening_chips:120}]).ready).toBe(true);
 const pre=[...posts,a('A','call',10),a('B','check')];
 const streets=['flop','turn','river'].flatMap(s=>[a('B','check',0,s),a('A','check',0,s)]);
 expect(review([...pre,...streets.slice(0,-1)]).ready).toBe(false);
 expect(review([...pre,...streets]).ready).toBe(true);
});
test('zero balance without explicit all-in requires review; no synthetic actions are added',()=>{
 expect(review(posts,[{...opening[0],opening_chips:10},opening[1]]).ready).toBe(false);
 const before=JSON.stringify(posts);review(posts);expect(JSON.stringify(posts)).toBe(before);
});
