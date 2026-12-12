import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seatAmounts,seatRails,verifyLiveSnapshot,issuedChips,avatarSource} from '../src/lib/member-live-table.ts';
const player={display_name:'A very long player name',seat_number:1,buy_ins:6,buy_in_total:17500,cashout:null,net:null};
test('preserve actual mixed buy-ins and never count outstanding amounts as losses',()=>{
 const a=seatAmounts(player,2500);assert.equal(a.invested,17500);assert.equal(a.net,null);assert.equal(a.status,'inplay');
 assert.equal(issuedChips(player,100,2500),null);
 const z=seatAmounts({...player,cashout:0,net:-17500},2500);assert.equal(z.cashed,true);assert.equal(z.net,-17500);
 assert.equal(seatAmounts({...player,cashout:0,net:null},2500).net,-17500);
 assert.equal(seatAmounts({...player,buy_in_total:null},undefined).invested,null);
});
test('every saved seat occurs once, preserving host numbering on both rails',()=>{
 for(const n of [2,3,6,9,13,15,36]){const r=seatRails(n);assert.deepEqual([r.north,r.south,...r.west,...r.east].sort((a,b)=>a-b),Array.from({length:n},(_,i)=>i+1));}
 assert.deepEqual(seatRails(9),{north:1,south:6,west:[2,3,4,5],east:[9,8,7]});
});
test('reject inconsistent or duplicate snapshots instead of showing false balances',()=>{
 const data={game:{id:'g',event_id:'r',seats:9,status:'active',scheduled_at:1},event:{name:'Fictional'},players:[player],totalIn:17500,totalOut:0,bank:17500,buyInAmt:2500};
 assert.equal(verifyLiveSnapshot(data),data);
 assert.throws(()=>verifyLiveSnapshot({...data,bank:0}));
 assert.throws(()=>verifyLiveSnapshot({...data,players:[player,player]}));
});
test('safe avatars and confirmed standard chip issuance',()=>{
 assert.equal(avatarSource('javascript:alert(1)'),'');assert.equal(avatarSource('//example.invalid/a'),'');assert.equal(avatarSource('https://example.invalid/a'),'https://example.invalid/a');
 assert.equal(issuedChips({...player,buy_ins:2,buy_in_total:5000},200,2500),400);
});
