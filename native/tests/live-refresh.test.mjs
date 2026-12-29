import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveRefresh} from '../src/live-refresh.ts';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('background and screen exit discard late responses and coalesce foreground reads',async()=>{
 const requests=[],shown=[];
 const poll=liveRefresh(()=>new Promise(resolve=>requests.push(resolve)),r=>shown.push(r),assert.fail,()=>()=>{});
 poll.foreground(true);poll.foreground(false);poll.foreground(true);void poll.refresh();
 assert.equal(requests.length,1);
 requests[0]('old');await tick();
 assert.deepEqual(shown,[]);assert.equal(requests.length,2);
 requests[1]('new');await tick();assert.deepEqual(shown,['new']);
 void poll.refresh();poll.stop();requests[2]('late');await tick();
 assert.deepEqual(shown,['new']);
});
test('backoff is capped, reset after recovery and cancelled on pause',async()=>{
 const delays=[];let offline=true,cancelled=false;
 const poll=liveRefresh(async()=>{if(offline)throw Error('offline');return 1},()=>{},()=>{},(_,delay)=>{delays.push(delay);return ()=>{cancelled=true}});
 poll.foreground(true);await tick();
 for(let i=0;i<3;i++)await poll.refresh();
 offline=false;await poll.refresh();assert.deepEqual(delays,[30000,60000,120000,120000,15000]);
 cancelled=false;poll.foreground(false);assert.equal(cancelled,true);await poll.refresh();assert.equal(delays.length,5);
});
