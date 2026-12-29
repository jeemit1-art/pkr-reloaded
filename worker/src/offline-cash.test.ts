import {describe,it,expect} from 'vitest';
import {reviewedOfflineSeat,offlineSeatBindings,offlineSeatSQL} from './offline-cash';
const fixture={seat_number:1,expected_revision:2,before:[1,1000,null],after:[3,3000,2500]};
describe('reviewed offline cash record',()=>{
 it('preserves exact cents, null and the original revision in the SQL bindings',()=>{
  const b=reviewedOfflineSeat(fixture);
  const bindings=offlineSeatBindings('g','p',b);
  expect(bindings).toEqual([3,3000,2500,'g','p',1,1,1000,null,'g','g','p',2,'g','g','g','g','g']);
  expect(offlineSeatSQL.match(/\?/g)?.length).toBe(bindings.length);
 });
 it('rejects missing revisions, fractional amounts, unused cashouts, invalid seats and no-ops',()=>{
  for(const bad of [{expected_revision:undefined},{expected_revision:-1},{expected_revision:Number.MAX_SAFE_INTEGER},{seat_number:16},{after:[1,1.2,null]},{after:[0,0,0]},{after:[1,0,null]},{after:fixture.before}])
   expect(()=>reviewedOfflineSeat({...fixture,...bad})).toThrow();
 });
});
