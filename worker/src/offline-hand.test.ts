
import {describe,it,expect} from 'vitest';
import {reviewedHandContext,observedGuardBindings,observedActionInsertSQL,observedBoardSQL,validObservedId} from './offline-hand';
const b={expected_mode:'full',expected_board:[],expected_pot_chips:0,expected_action_count:0,expected_last_action_id:null,expected_roster:[['a',1,1,'A'],['b',2,1,'B']]};
describe('offline observed hand context',()=>{
 it('checks every exact saved action and roster condition',()=>{
  const v=observedGuardBindings('g','h',reviewedHandContext(b));
  expect(observedActionInsertSQL.match(/\?/g)?.length).toBe(v.length+8);
  expect(observedBoardSQL.match(/\?/g)?.length).toBe(v.length+3);
  expect(validObservedId('native-observed-11111111-1111-4111-8111-111111111111')).toBe(true);
  expect(validObservedId('another-server-action')).toBe(false);
 });
 it('rejects missing history, duplicate seats, bad board, and incomplete roster',()=>{
  for(const bad of [{expected_last_action_id:undefined},{expected_action_count:1},{expected_pot_chips:-1},{expected_board:['A♠','A♠']},{expected_roster:[b.expected_roster[0],b.expected_roster[0]]},{expected_roster:[]}])
   expect(()=>reviewedHandContext({...b,...bad})).toThrow();
 });
});
