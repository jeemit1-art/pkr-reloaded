'use strict';
// Synthetic-browser harness only. Wait for actual request completions, not a
// stale document networkidle signal. Keep every pageerror assertion active.
const trackedFixtureRequests=new WeakMap();
function trackFixtureRequests(page,{base,api,transport}){
 const state={pending:new Set(),changed:Date.now(),base,api,transport};
 trackedFixtureRequests.set(page,state);
 page.on('request',r=>{if(new URL(r.url()).origin===api){state.pending.add(r);state.changed=Date.now()}});
 const settled=r=>{if(state.pending.delete(r))state.changed=Date.now()};
 page.on('requestfinished',settled);page.on('requestfailed',settled);
}
async function drainFixtureRequests(page){
 const state=trackedFixtureRequests.get(page);
 if(!state)throw Error('Synthetic API request tracker not installed');
 if(new URL(page.url()).origin!==state.base)return;
 const deadline=Date.now()+12000;
 // Client refreshes may begin after the document's networkidle has fired.
 // Require an actual quiet interval before changing or replacing the document.
 const busy=()=>{const server=state.transport?.activity();return state.pending.size||(server?.pending.length||0)||Date.now()-Math.max(state.changed,server?.changed||0)<(server?1250:650)};
 while(busy()){
  if(Date.now()>deadline)throw Error('Synthetic API requests did not settle before navigation: '+[...state.pending].map(r=>new URL(r.url()).pathname).join(', ')+'; local TLS: '+JSON.stringify(state.transport?.activity()||null));
  await new Promise(resolve=>setTimeout(resolve,50));
 }
}
module.exports={trackFixtureRequests,drainFixtureRequests};
