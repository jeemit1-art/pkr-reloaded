'use strict';
// Synthetic-browser harness only. Wait for actual request completions, not a
// stale document networkidle signal. Keep every pageerror assertion active.
const assert=require('node:assert/strict');
const trackedFixtureRequests=new WeakMap();
const TLS_QUIET_MS=400,ROUTED_QUIET_MS=650,TIMEOUT_MS=12000;
function trackFixtureRequests(page,{base,api,transport}){
 const state={pending:new Set(),changed:Date.now(),base,api,transport};
 trackedFixtureRequests.set(page,state);
 page.on('request',r=>{if(new URL(r.url()).origin===api){state.pending.add(r);state.changed=Date.now()}});
 const settled=r=>{if(state.pending.delete(r))state.changed=Date.now()};
 page.on('requestfinished',settled);page.on('requestfailed',settled);
}
async function waitForFixtureQuiet(read,{quietMs,timeoutMs=TIMEOUT_MS,now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const deadline=now()+timeoutMs;
 for(;;){
  const state=read();
  // A periodic successful refresh does not require the app to stop polling.
  // Both trackers must have zero pending requests for a continuous quiet gap.
  if(state.browserPending.length===0&&state.serverPending.length===0&&
     now()-Math.max(state.browserChanged,state.serverChanged)>=quietMs)return;
  if(now()>=deadline)throw Error('Synthetic API requests did not settle before navigation: '+JSON.stringify(state));
  await sleep(50);
 }
}
async function drainFixtureRequests(page){
 const state=trackedFixtureRequests.get(page);
 if(!state)throw Error('Synthetic API request tracker not installed');
 if(new URL(page.url()).origin!==state.base)return;
 // Run 53251523030 established an approximately 1000 ms recurring burst
 // of successful auth/events reads, lasting about 60 ms. A 1250 ms quiet
 // window is impossible on that page. The paired HTTPS fixture needs a
 // genuine between-burst gap, not the cessation of all future polling.
 await waitForFixtureQuiet(()=>{
  const server=state.transport?.activity();
  return {browserPending:[...state.pending].map(r=>new URL(r.url()).pathname),
   browserChanged:state.changed,serverPending:server?.pending||[],serverChanged:server?.changed||0};
 },{quietMs:state.transport?TLS_QUIET_MS:ROUTED_QUIET_MS});
}
async function selfTest(){
 let t=0;
 const clock={now:()=>t,sleep:async ms=>{t+=ms}};
 const periodic=()=>{const cycle=Math.floor(t/1000)*1000,phase=t-cycle;
  return {browserPending:phase<100?['/auth/me','/events']:[],serverPending:phase<60?['/events']:[],
   browserChanged:cycle+Math.min(phase,100),serverChanged:cycle+Math.min(phase,60)}};
 await waitForFixtureQuiet(periodic,{...clock,quietMs:TLS_QUIET_MS});
 assert.equal(t,500,'Must finish in the genuine idle gap before the next one-second refresh');
 t=0;
 await assert.rejects(()=>waitForFixtureQuiet(periodic,{...clock,quietMs:1250,timeoutMs:3000}),/did not settle/);
 t=0;
 await waitForFixtureQuiet(()=>({browserPending:t<900?['/auth/me']:[],serverPending:t<1100?['/events']:[],
  browserChanged:Math.min(t,900),serverChanged:Math.min(t,1100)}),{...clock,quietMs:TLS_QUIET_MS});
 assert.equal(t,1500,'Both trackers must finish, followed by the full quiet window');
 t=0;
 await assert.rejects(()=>waitForFixtureQuiet(()=>({browserPending:[],serverPending:['/events'],browserChanged:0,serverChanged:0}),
  {...clock,quietMs:TLS_QUIET_MS,timeoutMs:1000}),/did not settle/);
 t=0;
 await assert.rejects(()=>waitForFixtureQuiet(()=>({browserPending:['/auth/me'],serverPending:[],browserChanged:0,serverChanged:0}),
  {...clock,quietMs:TLS_QUIET_MS,timeoutMs:1000}),/did not settle/);
 t=0;
 await waitForFixtureQuiet(()=>({browserPending:[],serverPending:[],browserChanged:0,serverChanged:0}),
  {...clock,quietMs:ROUTED_QUIET_MS});
 assert.equal(t,650,'Preserve original routed-browser quiet interval');
 console.log('PASS request-drain: recurring one-second reads, impossible previous window, late TLS completion, blocked pending requests and original Chromium gap');
}
if(require.main===module)selfTest().catch(error=>{console.error(error);process.exitCode=1});
module.exports={trackFixtureRequests,drainFixtureRequests};
