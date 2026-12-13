
import {describe,it,expect} from 'vitest';
import {reviewedOfflineStart,offlineStartSQL,offlineStartBindings,reviewedOfflineResult,calculateOfflineResult,offlineResultSQL,offlineResultBindings,verifyPriorOpening,offlinePriorGuardSQL,offlinePriorBindings,type PriorHand} from './offline-hand-lifecycle';
const roster=[['a',1,1,'A'],['b',2,1,'B']];
const start={client_hand_id:'native-hand-11111111-1111-4111-8111-111111111111',expected_hand_no:0,expected_capacity:9,expected_roster:roster,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,opening_stacks:[['a',1,100],['b',2,100]]};
const history=[{id:'x',user_id:'a',display_name:'A',street:'pre',action:'allin',chips:100},{id:'y',user_id:'b',display_name:'B',street:'pre',action:'allin',chips:100}];
const body={client_result_id:'native-result-11111111-1111-4111-8111-111111111111',expected_mode:'full',expected_board:[],expected_pot_chips:200,expected_action_count:2,expected_last_action_id:'y',expected_roster:roster,expected_capacity:9,expected_dealer:1,expected_sb:1,expected_bb:2,expected_straddle:0,opening_stacks:start.opening_stacks,winner_choices:[['a','b']]};
describe('reviewed offline full hand lifecycle',()=>{
 it('requires the exact roster, durable hand ID and all physical chip counts',()=>{
  const b=reviewedOfflineStart(start);
  expect(offlineStartSQL.match(/\?/g)?.length).toBe(offlineStartBindings('g',b).length);
  for(const bad of [{opening_stacks:[['a',1,100]]},{expected_hand_no:-1},{bb_seat:1},{client_hand_id:'h'}])expect(()=>reviewedOfflineStart({...start,...bad})).toThrow();
 });
 it('uses the same pot and odd-chip calculation for the observed result',()=>{
  const b=reviewedOfflineResult(body),r=calculateOfflineResult(b,history);
  expect(r.audit.closing_total).toBe(200);expect(r.awards[0].split_winners?.map(x=>x.chips)).toEqual([100,100]);
  expect(offlineResultSQL.match(/\?/g)?.length).toBe(offlineResultBindings('g','h',b,history,r).length);
  expect(()=>calculateOfflineResult(b,[{...history[0],chips:101},history[1]])).toThrow();
  expect(()=>reviewedOfflineResult({...body,winner_choices:[['x']]})).toThrow();
  expect(()=>calculateOfflineResult({...b,choices:[['a']]},[{...history[0],action:'fold',chips:0},history[1]])).toThrow();
 });
});

it('a following hand uses exact previous saved closing stacks and durable result identity',()=>{
 const b=reviewedOfflineResult(body),result=calculateOfflineResult(b,history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}];
 const moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const following=reviewedOfflineStart({...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,dealer_seat:2,sb_seat:2,bb_seat:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id});
 const evidence=verifyPriorOpening('g',following,prior,stacks,moves);
 expect(offlinePriorGuardSQL.match(/\?/g)?.length).toBe(offlinePriorBindings('g',following,evidence).length);
 expect(()=>verifyPriorOpening('g',following,{...prior,voided:1},stacks,moves)).toThrow();
 expect(()=>verifyPriorOpening('g',{...following,opening:[['a',1,101],['b',2,99]]},prior,stacks,moves)).toThrow();
 expect(()=>verifyPriorOpening('g',following,{...prior,result_id:'different'},stacks,moves)).toThrow();
});
