'use strict';
// Exercise the actual built Worker locally; no provider requests, no real data.
const assert=require('node:assert/strict');
const {STAGING}=require('./release-proof.cjs');
const origin='http://127.0.0.1:3000',sha=process.env.GITHUB_SHA;
assert(/^[a-f0-9]{40}$/.test(sha||''),'Exact candidate SHA required');
async function request(path){
 const response=await fetch(origin+path,{redirect:'manual',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200,'Local Worker failed '+path);
 return response;
}
(async()=>{
 const proof=await request('/release-proof.json');
 assert.match(proof.headers.get('cache-control')||'',/no-store/,'Release proof must not be cached');
 assert.deepEqual(await proof.json(),{schema:1,commit:sha,environment:'staging',api_origin:STAGING});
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
 const og=await request('/opengraph-image');assert.match(og.headers.get('content-type')||'',/image\/png/);assert((await og.arrayBuffer()).byteLength>5000);
 const missing=await fetch(origin+'/definitely-not-a-pkr-route-20261225',{redirect:'manual'});
 assert.equal(missing.status,404,'Missing URLs must not silently become successful pages');
 console.log('PASS actual local Cloudflare Worker: public/private routes, release proof, indexing, install assets, social image and 404');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
