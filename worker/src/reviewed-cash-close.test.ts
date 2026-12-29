import {describe,it,expect} from 'vitest';
import {reviewedCashPositions} from './reviewed-cash-close';
const p=(id:string,seat:number,cashout:number|null,amount=1000,count=1)=>({user_id:id,display_name:id,seat_number:seat,buy_ins:count,buy_in_total:amount,cashout});
describe('reviewed native cash close',()=>{
 it('balances exact saved cents and excludes only wholly unused seats',()=>{
  const r=reviewedCashPositions([p('A',1,1500),p('B',2,500),p('Vacant',3,null,0,0)]);
  expect(r.positions.map(x=>x.net)).toEqual([500,-500]);expect(r.snapshot).toHaveLength(3);
 });
 it('rejects incomplete, duplicated, unbalanced or inferred buy-ins',()=>{
  for(const rows of [[p('A',1,null),p('B',2,1000)],[p('A',1,1500),p('B',1,500)],[p('A',1,1500),p('B',2,501)],[p('A',1,0,0),p('B',2,1000)],[p('A',1,1000),p('B',2,1000),p('Unused',3,0,0,0)]])expect(()=>reviewedCashPositions(rows)).toThrow();
 });
});
