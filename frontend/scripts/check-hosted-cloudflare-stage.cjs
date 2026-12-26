'use strict';
// Read-only hosted acceptance. No login completion, account writes or payments.
// Frontend verification and backend handoff verification are separate outcomes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {verifyRuntime,HOSTED,BRANDED}=require('./check-cloudflare-runtime.cjs');
const {STAGING,BRANDED_STAGING}=require('./release-proof.cjs');
const {images,inspectPng}=require('./generate-brand-route-images.cjs');
const SHA=/^[a-f0-9]{40}$/;
async function verifyBackend({sha,read=fetch,origin=HOSTED,apiOrigin=STAGING}){
 assert((origin===HOSTED&&apiOrigin===STAGING)||(origin===BRANDED&&apiOrigin===BRANDED_STAGING),'Unapproved staging pair');
 assert(SHA.test(sha||''),'Exact deployed API commit required');
 const request=(route,options={})=>read(apiOrigin+route,{...options,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const health=await request('/health');
 assert.equal(health.status,200);
 const h=await health.json();
 assert.equal(h.ok,true);assert.equal(h.environment,'staging');
 assert.equal(h.release_commit,sha);assert.equal(h.staging_commit,sha);
 assert.equal(h.features?.new_paid_checkout_configured,false,'Staging paid acquisition must remain disabled');
 for(const candidate of [origin,origin===HOSTED?BRANDED:HOSTED,'https://not-pkr.invalid','https://pkr-reloaded-frontend.jeemit1.workers.dev','https://mypkr.app','https://pkr-reloaded-test-jeemit1-arts-projects.vercel.app','http://localhost:3000','http://localhost:3001',origin+'.evil.invalid']){
  const res=await request('/auth/me',{method:'OPTIONS',headers:{Origin:candidate,'Access-Control-Request-Method':'GET'}});
  assert.equal(res.status,204);
  if(candidate===origin){assert.equal(res.headers.get('access-control-allow-origin'),origin);assert.equal(res.headers.get('access-control-allow-credentials'),'true');}
  else assert(![candidate,'*'].includes(res.headers.get('access-control-allow-origin')),'Unsafe CORS origin accepted');
 }
 const anon=await request('/auth/me',{headers:{Origin:origin}});
 assert.equal(anon.status,401);assert.equal(anon.headers.get('access-control-allow-origin'),origin);
 const invalid=await request('/auth/callback?code=synthetic-invalid-code&state=synthetic-invalid-state');
 assert.equal(invalid.status,302);
 assert.equal(invalid.headers.get('location'),origin+'/?error=oauth_denied','OAuth callback still points away from Cloudflare staging');
 const login=await request('/auth/google');
 assert.equal(login.status,302);
 const target=new URL(login.headers.get('location')||'');
 assert.equal(target.origin,'https://accounts.google.com');assert.equal(target.pathname,'/o/oauth2/v2/auth');
 assert.equal(target.searchParams.get('redirect_uri'),apiOrigin+'/auth/callback');
 const state=target.searchParams.get('state');assert(state&&state.length>=16);
 const cookie=login.headers.get('set-cookie')||'';
 assert(cookie.includes('__Host-pkr_oauth_state='+state+';'));
 for(const pattern of [/; Secure(?:;|$)/i,/; HttpOnly(?:;|$)/i,/; SameSite=Lax(?:;|$)/i,/; Path=\/(?:;|$)/i])assert.match(cookie,pattern);
 console.log('PASS hosted stage API identity, acquisition held, exact CORS, unauthenticated access denial and OAuth handoff; no authenticated acceptance claimed');
}
function findPublicAssets(root){
 const matches=[];
 function walk(dir){
  for(const row of fs.readdirSync(dir,{withFileTypes:true})){
   const entry=path.join(dir,row.name);
   assert(!row.isSymbolicLink(),'Unexpected symbolic link');
   if(row.isDirectory())walk(entry);
   else if(row.name==='release-proof.json'){
    const base=path.dirname(entry);
    if(Object.values(images).every(x=>fs.existsSync(path.join(base,x.file))))matches.push(base);
   }
  }
 }
 walk(root);
 assert.equal(matches.length,1,'Expected exactly one reviewed public asset root');
 for(const info of Object.values(images))inspectPng(fs.readFileSync(path.join(matches[0],info.file)),info.width,info.height);
 return matches[0];
}
async function main(args){
 const branded=args[0]==='--branded';if(branded)args=args.slice(1);
 assert(args.length===2||args.length===3,'Usage: check-hosted-cloudflare-stage.cjs [--branded] <frontend-source-sha> <verified-output-directory> [api-release-sha]');
 const origin=branded?BRANDED:HOSTED,apiOrigin=branded?BRANDED_STAGING:STAGING;
 const [sha,root,api]=args;
 assert(SHA.test(sha||'')&&(!api||SHA.test(api)),'Exact release SHA required');
 const publicRoot=findPublicAssets(root);
 const proof=JSON.parse(fs.readFileSync(path.join(publicRoot,'release-proof.json'),'utf8'));
 assert.deepEqual(proof,{schema:1,commit:sha,environment:'staging',api_origin:apiOrigin});
 await verifyRuntime({origin,sha,publicRoot,expectedApi:apiOrigin});
 if(api)await verifyBackend({sha:api,origin,apiOrigin});
 else console.log('Frontend-only hosted verification; backend handoff not accepted.');
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={verifyBackend,findPublicAssets};
