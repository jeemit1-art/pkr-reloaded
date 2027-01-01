import test from 'node:test';
import assert from 'node:assert/strict';
import {readApprovedClubSummaries,combinedClubBalances} from '../src/lib/cross-club-balances.ts';
const a={id:'a',name:'Fixture A',role:'host',status:'active'},b={id:'b',name:'Fixture B',role:'member',status:'active'};
const balance=(payable,receivable,confirmationPay=0,confirmationReceive=0,disputed=0,disputedCount=0)=>({payable,receivable,awaiting:confirmationPay+confirmationReceive,confirmationPay,confirmationReceive,disputed,disputedCount});
test('PAY05 original $90 / $40 remain separate including directional confirmation and disputed subset',async()=>{
 const values={a:balance(9000,0,1000,0,1000,1),b:balance(0,4000,0,500)};
 const rows=await readApprovedClubSummaries(async()=>[a,b],async r=>({club:r.id,value:values[r.id]}),r=>({club:r.id,value:null}));
 assert.deepEqual(rows,[{club:'a',value:values.a},{club:'b',value:values.b}]);
 assert.deepEqual(combinedClubBalances(rows.map(r=>r.value)),balance(9000,4000,1000,500,1000,1));
});
test('PAY05 membership revoked during the read is removed before publishing; new account refuses results',async()=>{
 let membership=[a,b],seen=[];
 const rows=await readApprovedClubSummaries(async()=>membership,async r=>{seen.push(r.id);if(r.id==='b')membership=[a];return {id:r.id,value:r.id==='a'?9000:4000}},r=>({id:r.id,value:null}));
 assert.deepEqual(rows,[{id:'a',value:9000}]);assert.deepEqual(seen,['a','b','a']);
 let current=true;await assert.rejects(()=>readApprovedClubSummaries(async()=>[a,b],async r=>{current=false;return r.id},r=>r.id,()=>current),/no longer active/);
});
test('PAY05 missing evidence does not become zero or cancel amounts in another club',async()=>{
 const rows=await readApprovedClubSummaries(async()=>[a,b],async r=>{if(r.id==='b')throw Error('Ledger unavailable');return balance(9000,0)},()=>null);
 assert.deepEqual(rows,[balance(9000,0),null]);assert.equal(combinedClubBalances(rows),null);
 assert.equal(combinedClubBalances([balance(Number.MAX_SAFE_INTEGER,0),balance(1,0)]),null);
 assert.equal(combinedClubBalances([{...balance(9000,0),awaiting:5}]),null);
 assert.equal(combinedClubBalances([{...balance(9000,0),disputed:9001}]),null);
});
