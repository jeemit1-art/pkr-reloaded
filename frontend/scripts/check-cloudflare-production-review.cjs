'use strict';
// Local-only compiled production review: never issue requests to a public host.
const assert=require('node:assert/strict');
const {BRANDED_PRODUCTION}=require('./release-proof.cjs');
const {verifyBrandRoutes}=require('./check-brand-image-runtime.cjs');
const LOCAL='http://127.0.0.1:3000';
async function verify({sha,read=fetch,verifyImages=verifyBrandRoutes}){
 assert(/^[a-f0-9]{40}$/.test(sha||''));
 const request=(path)=>read(LOCAL+path,{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
 async function page(path,privatePage){
  const res=await request(path);assert.equal(res.status,200,'Local route '+path);
  assert.match(res.headers.get('content-type')||'',/text\/html/);
  const robots=res.headers.get('x-robots-tag')||'';
  if(privatePage)assert.match(robots,/noindex/i,'Private route must not be indexed: '+path);
  else assert(!/noindex/i.test(robots),'Public route must not inherit staging headers: '+path);
  const html=await res.text();assert(html.length>500,'Missing application HTML '+path);
 }
 const proof=await request('/release-proof.json');
 assert.equal(proof.status,200);assert.match(proof.headers.get('cache-control')||'',/no-store/i);
 assert.deepEqual(await proof.json(),{schema:1,commit:sha,environment:'production',api_origin:BRANDED_PRODUCTION,review_only:true});
 for(const p of ['/','/pricing','/install','/support','/privacy','/terms','/responsible-use'])await page(p,false);
 for(const p of ['/dashboard','/games/launch-live/play','/games/launch-live/tv','/games/results/launch-results-0','/invite/launch-fictional-invite','/phone-invite/launch-fictional-invite','/mobile-login'])await page(p,true);
 for(const p of ['/app-version.json','/sw.js','/manifest.json','/icon-192.png','/icon-512.png','/apple-touch-icon.png']){
  const res=await request(p);assert.equal(res.status,200);assert.match(res.headers.get('cache-control')||'',/no-store/i);assert((await res.arrayBuffer()).byteLength>20);
 }
 const robots=await request('/robots.txt');assert.equal(robots.status,200);
 const rules=await robots.text();assert.match(rules,/Allow:\s*\/\s*(?:\n|$)/i);assert(!/Disallow:\s*\/\s*(?:\n|$)/i.test(rules));assert.match(rules,/Sitemap:\s*https:\/\/mypkr\.app\/sitemap\.xml/i);
 for(const p of ['/dashboard','/games/','/invite/','/phone-invite/','/mobile-login'])assert(rules.includes('Disallow: '+p),'Missing private exclusion '+p);
 const sitemap=await request('/sitemap.xml');assert.equal(sitemap.status,200);const xml=await sitemap.text();assert(xml.includes('https://mypkr.app/'));assert(!xml.includes('staging.mypkr.app'));assert(!xml.includes('https://mypkr.app/dashboard'));
 await verifyImages({origin:LOCAL,fetch:read});
 assert.equal((await request('/definitely-not-a-pkr-route-20261225')).status,404);
 console.log('PASS local-only production review routes, public SEO, private noindex, legal/PWA assets and review-only proof');
}
if(require.main===module)verify({sha:process.env.GITHUB_SHA}).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={verify};
