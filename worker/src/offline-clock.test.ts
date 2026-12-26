
import {describe,it,expect} from 'vitest';
import {reviewedOfflineClock,offlineClockSQL,offlineClockBindings} from './offline-clock';
const fixture={prepared_at:1000,base:['running',1,980,0],levels:[[1,25,50,0,60,0],[2,50,100,0,60,0]],entries:[],eliminations:[],seats:[['a',1,1,1000,null],['b',2,1,1000,null]],desired:[2,5]};
describe('offline reviewed tournament clock',()=>{
 it('binds exact evidence and uses server time for the paused clock',()=>{
  const b=reviewedOfflineClock(fixture,1050),v=offlineClockBindings('g',b,1050);
  expect(v.slice(0,8)).toEqual([2,1045,5,'g','running',1,980,0]);
  expect(offlineClockSQL.match(/\?/g)?.length).toBe(v.length);
 });
 it('rejects stale, backwards, invalid or overlong clock records',()=>{
  for(const bad of [{prepared_at:1051},{prepared_at:-1,base:['running',1,1,0]},{desired:[1,19]},{desired:[2,61]},{desired:[3,0]},{base:['setup',1,980,0]},{seats:[fixture.seats[0],fixture.seats[0]]}])expect(()=>reviewedOfflineClock({...fixture,...bad},1050)).toThrow();
  expect(()=>reviewedOfflineClock(fixture,44200)).toThrow();
 });
});
