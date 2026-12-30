import {describe,it,expect} from 'vitest';
import {verifiedUnusedSeats,reportingUnusedSeats,REPORTING_UNUSED_SQL,reportingFields} from './reporting-unused-seats';
const a={user_id:'a',buy_ins:1,buy_in_total:10000,cashout:15000,net:5000,settled_at:42,audit_exists:0};
const b={...a,user_id:'b',cashout:5000,net:-5000};
const blank={user_id:'unused',buy_ins:0,buy_in_total:0,cashout:null,net:null,settled_at:null,audit_exists:0};
const transfer={from_user:'b',to_user:'a',amount:5000};
const snapshot={settlement_id:'s',game_id:'g',results_token:'token',settled_at:42,results:[a,b],transfers:[{from:'b',to:'a',amount:5000}]};
const fixture=(players:any[]=[a,b,blank],snapshots:any[]=[{id:'s',payload_json:JSON.stringify(snapshot)}],transfers:any[]=[transfer])=>({id:'g',results_token:'token',players_json:JSON.stringify(players),settlements_json:JSON.stringify(snapshots),transfers_json:JSON.stringify(transfers)});
const withSnapshot=(patch:object)=>fixture([a,b,blank],[{id:'s',payload_json:JSON.stringify({...snapshot,...patch})}]);
describe('reporting-only unused seats',()=>{
 it('matches original balanced settlement and exact transfers; preserves source rows',()=>{
  const row=fixture();const before=JSON.stringify(row);
  expect(verifiedUnusedSeats(row)).toEqual(['unused']);
  expect(JSON.stringify(row)).toBe(before);
  expect(verifiedUnusedSeats(fixture([a,b,blank,{...blank,user_id:'another'}]))).toEqual(['another','unused']);
  expect(reportingFields(['unused'])).toEqual({reporting_unused_player_ids:['unused']});
  expect(reportingFields(undefined)).toEqual({});
 });
 it('never assumes missing or zero amounts are unused',()=>{
  for(const patch of [{buy_ins:1},{buy_in_total:1},{cashout:0},{net:0},{settled_at:42},{audit_exists:1},{buy_in_total:null},{net:undefined}])
   expect(verifiedUnusedSeats(fixture([a,b,{...blank,...patch}]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,{...blank,user_id:'a'}]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,blank,{...blank,user_id:'other',buy_ins:1}]))).toEqual([]);
 });
 it('requires exact original settlement identity, amounts, timestamps and roster',()=>{
  for(const patch of [{game_id:'other'},{settlement_id:'other'},{results_token:'other'},{settled_at:43},{variance:1},{results:[a]},{results:[a,b,blank]},{results:[a,{...b,user_id:'foreign'}]},{results:[a,{...b,net:1}]},{results:[a,a]},{transfers:[]}])
   expect(verifiedUnusedSeats(withSnapshot(patch))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,blank],[]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,blank],[{id:'s',payload_json:'invalid'}]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,blank],[{id:'s',payload_json:JSON.stringify(snapshot)},{id:'s2',payload_json:JSON.stringify(snapshot)}]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([{...a,settled_at:99},b,blank]))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([{...a,cashout:15001},b,blank]))).toEqual([]);
 });
 it('requires exact ledger with no unused seat involved; status does not manufacture results',()=>{
  for(const transfers of [[],[{...transfer,amount:5001}],[{...transfer,to_user:'unused'}],[transfer,transfer]])
   expect(verifiedUnusedSeats(fixture([a,b,blank],[{id:'s',payload_json:JSON.stringify(snapshot)}],transfers))).toEqual([]);
  expect(verifiedUnusedSeats(fixture([a,b,blank],[{id:'s',payload_json:JSON.stringify(snapshot)}],[{...transfer,status:'owed'}]))).toEqual(['unused']);
 });
 it('uses a single read scoped by room and optionally game; unavailable proof stays incomplete',async()=>{
  const calls:unknown[][]=[];
  const db={prepare(sql:string){expect(sql).toBe(REPORTING_UNUSED_SQL);return {bind(...params:unknown[]){calls.push(params);return {all:async()=>({results:[fixture()]})}}}}} as unknown as D1Database;
  expect((await reportingUnusedSeats(db,'room','g')).get('g')).toEqual(['unused']);
  expect(calls).toEqual([['room','g','g']]);
  expect((await reportingUnusedSeats({prepare(){throw Error('read unavailable')}} as unknown as D1Database,'room')).size).toBe(0);
 });
});
