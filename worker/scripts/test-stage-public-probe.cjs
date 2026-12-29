'use strict';
const assert=require('node:assert/strict');
const {readPublicStageJson}=require('./stage-public-probe.cjs');
(async()=>{
 const json={schema:1,commit:'a'.repeat(40),environment:'staging',api_origin:'https://pkr-reloaded-worker-staging.jeemit1.workers.dev'};
 const reply=body=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json','cache-control':'no-store'}});
 let calls=0;
 const result=await readPublicStageJson('frontend-proof',async(url,opts)=>{
  calls++;assert.equal(url,'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev/release-proof.json');assert.equal(opts.redirect,'manual');assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined);assert.equal(opts.method,undefined);return reply(json);
 });
 assert.deepEqual(result,{status:200,cacheControl:'no-store',body:json});assert.equal(calls,1);
 await readPublicStageJson('api-health',async(url)=>{assert.equal(url,'https://pkr-reloaded-worker-staging.jeemit1.workers.dev/health');return reply({ok:true});});
 for(const status of [302,401,403,404,503]){
  let requests=0;
  assert.deepEqual(await readPublicStageJson('frontend-proof',async()=>{requests++;return new Response('must not relay this response',{status});}),{status});assert.equal(requests,1);
 }
 await assert.rejects(()=>readPublicStageJson('https://mypkr.app',async()=>{throw Error('must never request arbitrary URL');}),/Unknown public staging check/);
 await assert.rejects(()=>readPublicStageJson('frontend-proof',async()=>reply({oversize:'x'.repeat(4097)})),/too large/);
 await assert.rejects(()=>readPublicStageJson('frontend-proof',async()=>new Response('not json')),/Expected public JSON/);
 await assert.rejects(()=>readPublicStageJson('frontend-proof',async()=>reply([])),/Invalid public JSON/);
 console.log('PASS public stage transport: fixed endpoints, no credentials or redirects, 403 denial preserved, bounded JSON');
})().catch(()=>{console.error('Public staging transport test failed');process.exitCode=1;});
