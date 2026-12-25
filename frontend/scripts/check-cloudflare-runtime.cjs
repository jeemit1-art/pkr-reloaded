'use strict';
// Exercise the actual built Worker locally; no provider requests, no real data.
const assert=require('node:assert/strict');
const {STAGING,BRANDED_STAGING}=require('./release-proof.cjs');
const {verifyBrandRoutes}=require('./check-brand-image-runtime.cjs');
const LOCAL='http://127.0.0.1:3000';
const HOSTED='https://pkr-reloaded-frontend-staging.jeemit1.workers.dev';
const BRANDED='https://staging.mypkr.app';
async function verifyRuntime({origin=LOCAL,sha,publicRoot,read=fetch,verifyImages=verifyBrandRoutes,expectedApi=STAGING}){
 assert([LOCAL,HOSTED,BRANDED].includes(origin),'Unexpected frontend origin');
 assert(origin===BRANDED?expectedApi===BRANDED_STAGING:origin===HOSTED?expectedApi===STAGING:[STAGING,BRANDED_STAGING].includes(expectedApi),'Unexpected frontend/API pairing');
 assert(/^[a-f0-9]{40}$/.test(sha||''),'Exact candidate SHA required');
 async function request(path){
  const response=await read(origin+path,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
  assert.equal(response.status,200,'Frontend Worker failed '+path);
  return response;
 }
 const proof=await request('/release-proof.json');
 assert.match(proof.headers.get('cache-control')||'',/no-store/,'Release proof must not be cached');
 assert.deepEqual(await proof.json(),{schema:1,commit:sha,environment:'staging',api_origin:expectedApi});
 for(const path of ['/','/pricing','/install','/dashboard','/account','/account/deletion','/support','/terms','/privacy','/responsible-use','/games/launch-live/play','/games/launch-live/tv','/games/results/launch-results-0','/invite/launch-fictional-invite','/phone-invite/launch-fictional-invite','/mobile-login']){
  const response=await request(path);
  assert.match(response.headers.get('content-type')||'',/text\/html/,'Expected HTML for '+path);
  assert.match(response.headers.get('x-robots-tag')||'',/noindex/i,'Cloudflare staging route must not be indexed: '+path);
  const html=await response.text();assert(html.length>500,'Missing application HTML for '+path);
 }
 for(const path of ['/app-version.json','/sw.js','/manifest.json','/icon-192.png','/icon-512.png','/apple-touch-icon.png']){
  const response=await request(path);assert.match(response.headers.get('cache-control')||'',/no-store/,'Installed app asset must be fresh: '+path);
  assert((await response.arrayBuffer()).byteLength>20);
 }
 const robots=await request('/robots.txt');assert.match(await robots.text(),/Disallow:\s*\/\s*(?:\n|$)/i);
 await verifyImages({origin,publicRoot,fetch:read});
 const missing=await read(origin+'/definitely-not-a-pkr-route-20261225',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
 assert.equal(missing.status,404,'Missing URLs must not silently become successful pages');
 console.log('PASS '+(origin===LOCAL?'actual local':'hosted staging')+' Cloudflare Worker: public/private routes, release proof, indexing, install assets, social image and 404');
}
if(require.main===module)verifyRuntime({sha:process.env.GITHUB_SHA,expectedApi:process.env.PKR_BRANDED_STAGE_BUILD==='1'?BRANDED_STAGING:STAGING}).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={verifyRuntime,LOCAL,HOSTED,BRANDED};
