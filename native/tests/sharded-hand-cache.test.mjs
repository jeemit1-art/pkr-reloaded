
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shardedHandCache,sessionHandLimit} from '../src/sharded-hand-cache.ts';
import {offlineCache} from '../src/offline-cache.ts';
const now=Date.now()-1000,identity={session:'scope',id:'table',owner:'host',room:'club',at:now};
const fixture=(count)=>({v:2,...identity,hands:Array.from({length:count},(_,i)=>({v:1,...identity,hand:'hand-'+i,actions:Array.from({length:30},(_,j)=>({id:'action-'+i+'-'+j,chips:j}))}))});
function memory(){
 const values=new Map(),writes=[];let drop='';
 return {values,writes,drop(k){drop=k},store:{get:async k=>values.get(k)??null,set:async(k,v)=>{assert.ok(Buffer.byteLength(v)<=1600);writes.push(k);if(k!==drop)values.set(k,v)},remove:async k=>{values.delete(k)}}};
}
test('full session journal changes only the current encrypted shard and survives restart',async()=>{
 const m=memory(),c=shardedHandCache(m.store,'session'),q=fixture(sessionHandLimit);
 await c.save(q.session,q.id,q.at,JSON.stringify(q));
 const next=structuredClone(q);next.hands.at(-1).actions.push({id:'extra',chips:11});
 m.writes.length=0;
 await c.save(q.session,q.id,q.at,JSON.stringify(next),JSON.stringify(q));
 assert.ok(m.writes.length<12);
 const recovered=shardedHandCache(m.store,'session');
 assert.deepEqual(JSON.parse((await recovered.list(q.session,now+2000,true)).rows[0].raw),next);
 await assert.rejects(()=>c.save(q.session,q.id,q.at,JSON.stringify(q),JSON.stringify(q)),/changed/);
 assert.equal((await recovered.list('other',now+2000,true)).rows.length,0);
 await recovered.clear();assert.equal(m.values.size,0);
});
test('interrupted current-shard update preserves the old manifest and all earlier hands',async()=>{
 const m=memory(),c=shardedHandCache(m.store,'crash'),q=fixture(3);
 await c.save(q.session,q.id,q.at,JSON.stringify(q));
 const next=structuredClone(q);next.hands[2].actions.push({id:'extra',chips:1});
 m.drop('crash.v3.0.head');
 await assert.rejects(()=>c.save(q.session,q.id,q.at,JSON.stringify(next),JSON.stringify(q)),/commit not confirmed/);
 const recovered=shardedHandCache(m.store,'crash');
 assert.deepEqual(JSON.parse((await recovered.list(q.session,now+2000,true)).rows[0].raw),q);
 m.drop('');await recovered.save(q.session,q.id,q.at,JSON.stringify(next),JSON.stringify(q));
 assert.deepEqual(JSON.parse((await recovered.list(q.session,now+2000,true)).rows[0].raw),next);
});
test('legacy queues migrate without losing or duplicating observations; trim and append retain ordering',async()=>{
 const m=memory(),old=offlineCache(m.store,'migration',true,120),q=fixture(3);
 await old.save(q.session,q.id,q.at,JSON.stringify(q));
 const c=shardedHandCache(m.store,'migration');
 assert.deepEqual(JSON.parse((await c.list(q.session,now+2000,true)).rows[0].raw),q);
 const next=structuredClone(q);next.hands.shift();next.hands.push({...next.hands[0],hand:'new'});
 await c.save(q.session,q.id,q.at,JSON.stringify(next),JSON.stringify(q));
 assert.equal((await old.list(q.session,now+2000,true)).rows.length,0);
 assert.deepEqual(JSON.parse((await shardedHandCache(m.store,'migration').list(q.session,now+2000,true)).rows[0].raw),next);
 await c.forget(q.session,q.id,JSON.stringify(next));assert.equal((await c.list(q.session,now+2000,true)).rows.length,0);
 assert.equal(m.values.size,0);
});
