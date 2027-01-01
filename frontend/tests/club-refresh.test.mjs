import test from 'node:test';
import assert from 'node:assert/strict';
import {clubSummaryMutation,refreshGate,reuseRecords,subscribeClubRefresh} from '../src/lib/club-refresh.ts';
test('P07 only known pre/post-game summary writes invalidate; active gameplay is excluded',()=>{
 for(const [p,m] of [['/games/g/rsvp-board','POST'],['/games/g/seat/u','DELETE'],['/events/c/join-requests/r/decision','POST'],['/events/c/members/u','DELETE'],['/games/g/transfers/t/respond','POST'],['/invitations/v1/clubs/c/i/decide','POST'],['/invitations/v1/games/g/rsvp','POST']])assert(clubSummaryMutation(p,m),p);
 for(const [p,m] of [['/games/g/buyin/u','PUT'],['/games/g/cashout/u','PUT'],['/games/g/hands','POST'],['/games/g/start','POST'],['/events/c/test-push','POST'],['/invitations/v1/clubs/c/i/share','POST'],['/events/c','GET']])assert(!clubSummaryMutation(p,m),p);
});
test('P07 out of order refresh and A-B-A cannot adopt older club data',async()=>{
 let scope='person:A:host',seen=[];const gate=refreshGate(()=>scope);
 let resolveA;const first=new Promise(r=>resolveA=r),validA=gate.begin();
 const pending=first.then(v=>{if(validA())seen.push(v)});
 scope='person:B:member';const validB=gate.begin();assert(validB());seen.push('B saved');
 scope='person:A:host';const validLatest=gate.begin();assert(validLatest());seen.push('A new');
 resolveA('A stale');await pending;assert.deepEqual(seen,['B saved','A new']);assert(!validB());
 scope='person:A:member';assert(!validLatest());const demoted=gate.begin();gate.dispose();assert(!demoted());
});
test('P07 unchanged record list retains identity; changed data reloads dependent ledger',()=>{
 const old=[{id:'g',status:'settled'}];assert.equal(reuseRecords(old,[{id:'g',status:'settled'}]),old);assert.notEqual(reuseRecords(old,[{id:'g',status:'cancelled'}]),old);
});
test('P07 focus, visibility and saved mutation coalesce, hidden app does not poll, teardown cancels callbacks',async()=>{
 const w=new EventTarget(),d=new EventTarget();d.visibilityState='visible';w.setTimeout=setTimeout;w.clearTimeout=clearTimeout;w.setInterval=setInterval;w.clearInterval=clearInterval;
 globalThis.window=w;globalThis.document=d;let calls=0;const pause=()=>new Promise(r=>setTimeout(r,115));let off;
 try{off=subscribeClubRefresh(()=>calls++,0);w.dispatchEvent(new Event('focus'));w.dispatchEvent(new Event('pageshow'));w.dispatchEvent(new Event('pkr:club-summary-changed'));await pause();assert.equal(calls,1);
 d.visibilityState='hidden';w.dispatchEvent(new Event('focus'));await pause();assert.equal(calls,1);
 d.visibilityState='visible';d.dispatchEvent(new Event('visibilitychange'));await pause();assert.equal(calls,2);
 w.dispatchEvent(new Event('pkr:club-summary-changed'));off();await pause();assert.equal(calls,2);
 }finally{off?.();delete globalThis.window;delete globalThis.document}
});
