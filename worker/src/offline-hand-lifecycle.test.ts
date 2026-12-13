
import {describe,it,expect} from 'vitest';
import {reviewedOfflineStart,offlineStartSQL,offlineStartBindings,reviewedOfflineResult,calculateOfflineResult,offlineResultSQL,offlineResultBindings} from './offline-hand-lifecycle';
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
