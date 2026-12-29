
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {offlineCache,offlineCapacity,offlineLifetime} from '../src/offline-cache.ts';
import {recoverSeats,seatSnapshot,makeDraft,localCashProjection} from '../src/cash-drafts.ts';
function fixture(id='g',count=15){
 return {id,event_id:'room',scheduled_at:123,seats:15,status:'active',format:'cash',players:Array.from({length:count},(_,i)=>({game_id:id,user_id:'fixture-'+i+'-😀'.repeat(45),display_name:'Private name '+i,seat_number:i+1,buy_ins:1,buy_in_total:1000,cashout:null,net:null,revision:4}))};
}
function memory(){
 const values=new Map();let fail='';
 return {values,failAt(k){fail=k},store:{get:async k=>values.get(k)??null,set:async(k,v)=>{if(k===fail)throw Error('simulated shutdown');assert.ok(Buffer.byteLength(v)<=1600);values.set(k,v)},remove:async k=>{values.delete(k)}}};
}
const now=10000;
test('six independent tables survive restart, token rotation scope, and large Unicode identifiers',async()=>{
 const m=memory(),c=offlineCache(m.store,'test');
 for(let i=0;i<offlineCapacity;i++){const g=fixture('g'+i);await c.save('scope',g.id,now+i,seatSnapshot(g,'host','scope',now+i));}
 const after=offlineCache(m.store,'test'),r=await after.list('scope',now+10);
 assert.equal(r.rows.length,6);assert.equal(r.damaged,0);
 assert.equal(recoverSeats(r.rows[0].raw,'scope',now+10).game.players.length,15);
 assert.ok(![...m.values.values()].join('').includes('Private name'));
 assert.equal((await after.list('new-sign-in',now+10)).rows.length,0);
 assert.equal((await after.list('scope',now+offlineLifetime+6)).rows.length,0);
 await assert.rejects(()=>after.save('scope','extra',now+10,seatSnapshot(fixture('extra'),'host','scope',now+10)),/Six tables/);
 await after.forget('scope','g0');assert.equal((await after.list('scope',now+10)).rows.length,5);
 await after.clear();assert.equal(m.values.size,0);
});
test('interrupted replacement preserves previous committed table and can retry',async()=>{
 const m=memory(),c=offlineCache(m.store,'test'),g=fixture();
 await c.save('scope','g',now,seatSnapshot(g,'host','scope',now));
 m.failAt('test.0.head');
 await assert.rejects(()=>c.save('scope','g',now+1,seatSnapshot(g,'host','scope',now+1)));
 assert.equal((await c.list('scope',now+2)).rows[0].at,now);
 m.failAt('');await c.save('scope','g',now+2,seatSnapshot(g,'host','scope',now+2));
 assert.equal((await c.list('scope',now+3)).rows[0].at,now+2);
 await c.clear();assert.equal(m.values.size,0);
});
test('corrupt and duplicated seats fail closed and draft projections do not change saved records',()=>{
 const g=fixture('g',2),d=makeDraft('host',g,g.players[0],[2,2000,500]);
 assert.deepEqual(localCashProjection(g,[d]),{recordedIn:3000,recordedOut:500,missingOut:1,pending:1,conflicts:0,difference:2500});
 assert.equal(g.players[0].buy_in_total,1000);
 const s=JSON.parse(seatSnapshot(g,'host','scope',now));
 s.seats[1][0]=s.seats[0][0];assert.throws(()=>recoverSeats(JSON.stringify(s),'scope',now+1),/duplicated/);
 const changed={...g,players:[{...g.players[0],revision:5},g.players[1]]};
 assert.equal(localCashProjection(changed,[d]).conflicts,1);
 assert.equal(localCashProjection(changed,[d]).recordedIn,2000);
});

test('preserved recovery flags a future-dated journal instead of hiding it',async()=>{
 const m=memory(),cache=offlineCache(m.store,'preserved',true),raw=JSON.stringify({session:'scope',id:'g',at:now});
 await cache.save('scope','g',now,raw);
 assert.equal((await cache.list('scope',now-1,true)).damaged,1);
 assert.equal((await cache.list('scope',now+offlineLifetime+1,true)).rows[0].raw,raw);
 assert.equal((await cache.list('other',now-1,true)).damaged,0);
});
test('silent secure-store part or pointer failures never replace the committed snapshot',async()=>{
 const m=memory();let drop='';
 const cache=offlineCache({...m.store,set:async(k,v)=>{if(k!==drop)await m.store.set(k,v)}},'readback',true);
 const old=JSON.stringify({session:'scope',id:'g',at:now,data:'original'}),next=JSON.stringify({session:'scope',id:'g',at:now,data:'x'.repeat(5000)});
 await cache.save('scope','g',now,old);
 drop='readback.0.1.1';await assert.rejects(()=>cache.save('scope','g',now,next),/not confirmed/);
 assert.equal((await cache.list('scope',now,true)).rows[0].raw,old);
 drop='readback.0.head';await assert.rejects(()=>cache.save('scope','g',now,next),/not confirmed/);
 assert.equal((await cache.list('scope',now,true)).rows[0].raw,old);
 drop='';await cache.save('scope','g',now,next);
 assert.equal((await cache.list('scope',now,true)).rows[0].raw,next);
});
