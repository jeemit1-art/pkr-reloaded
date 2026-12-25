'use strict';
const assert=require('node:assert/strict');
const {verifyRuntime,HOSTED,LOCAL,BRANDED}=require('../scripts/check-cloudflare-runtime.cjs');
const {verifyBackend}=require('../scripts/check-hosted-cloudflare-stage.cjs');
const {STAGING,BRANDED_STAGING}=require('../scripts/release-proof.cjs');
const sha='a'.repeat(40);
const headers={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-type':'text/html'};
function frontend(patch={},origin=HOSTED,apiOrigin=STAGING){
 return async (url,opts)=>{
  assert.equal(new URL(url).origin,origin);assert.equal(opts.redirect,'manual');
  const p=new URL(url).pathname;
  if(p==='/release-proof.json')return new Response(JSON.stringify({schema:1,commit:patch.commit||sha,environment:'staging',api_origin:apiOrigin}),{headers});
  if(p==='/robots.txt')return new Response('User-agent: *\nDisallow: /\n');
  if(p.includes('definitely-not'))return new Response('',{status:patch.missingStatus||404});
  return new Response('x'.repeat(600),{headers:patch.noIndex?{'cache-control':'no-store','content-type':'text/html'}:headers});
 };
}
function backend(patch={},origin=HOSTED,apiOrigin=STAGING){
 return async (url,opts)=>{
  assert.equal(new URL(url).origin,apiOrigin);assert.equal(opts.redirect,'manual');
  const p=new URL(url).pathname;
  if(p==='/health')return new Response(JSON.stringify({ok:true,environment:'staging',release_commit:sha,staging_commit:sha,features:{new_paid_checkout_configured:!!patch.checkout}}));
  if(p==='/auth/me'&&opts.method==='OPTIONS')return new Response(null,{status:204,headers:{'access-control-allow-origin':patch.badCors?opts.headers.Origin:origin,'access-control-allow-credentials':'true'}});
  if(p==='/auth/me')return new Response('',{status:401,headers:{'access-control-allow-origin':origin}});
  if(p==='/auth/callback')return new Response(null,{status:302,headers:{location:patch.callback||origin+'/?error=oauth_denied'}});
  if(p==='/auth/google'){
   const state='synthetic-state-abcdefghijkl';
   return new Response(null,{status:302,headers:{location:'https://accounts.google.com/o/oauth2/v2/auth?state='+state+'&redirect_uri='+encodeURIComponent(apiOrigin+'/auth/callback'),'set-cookie':'__Host-pkr_oauth_state='+state+'; Secure; HttpOnly; SameSite=Lax; Path=/'}});
  }
  throw Error('Unexpected fixture request');
 };
}
(async()=>{
 const imageCheck=async opts=>assert.equal(opts.origin,HOSTED);
 await verifyRuntime({origin:HOSTED,sha,read:frontend(),verifyImages:imageCheck});
 for(const patch of [{commit:'b'.repeat(40)},{missingStatus:200},{noIndex:true}])await assert.rejects(()=>verifyRuntime({origin:HOSTED,sha,read:frontend(patch),verifyImages:imageCheck}));
 await assert.rejects(()=>verifyRuntime({origin:'https://mypkr.app',sha,read:frontend(),verifyImages:imageCheck}));
 await verifyBackend({sha,read:backend()});
 await verifyRuntime({origin:BRANDED,sha,expectedApi:BRANDED_STAGING,read:frontend({},BRANDED,BRANDED_STAGING),verifyImages:async opts=>assert.equal(opts.origin,BRANDED)});
 await verifyBackend({sha,origin:BRANDED,apiOrigin:BRANDED_STAGING,read:backend({},BRANDED,BRANDED_STAGING)});
 await assert.rejects(()=>verifyBackend({sha,origin:BRANDED,apiOrigin:STAGING,read:backend()}));
 await assert.rejects(()=>verifyRuntime({origin:HOSTED,sha,expectedApi:BRANDED_STAGING,read:frontend(),verifyImages:imageCheck}));
 for(const patch of [{checkout:true},{badCors:true},{callback:'https://mypkr.app/?error=oauth_denied'}])await assert.rejects(()=>verifyBackend({sha,read:backend(patch)}));
 console.log('PASS hosted-stage acceptance checks reject stale commits, production origins, unsafe CORS, checkout and OAuth callbacks');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
