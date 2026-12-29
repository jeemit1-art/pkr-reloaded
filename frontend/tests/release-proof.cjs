'use strict';
const assert=require('node:assert/strict');
const {validateTarget,createProof,STAGING,PRODUCTION}=require('../scripts/release-proof.cjs');
const a='a'.repeat(40),b='b'.repeat(40);
const stage={VERCEL_ENV:'preview',NEXT_PUBLIC_PKR_ENV:'staging',NEXT_PUBLIC_API_URL:STAGING,VERCEL_GIT_COMMIT_SHA:a};
const prod={VERCEL_ENV:'production',NEXT_PUBLIC_API_URL:PRODUCTION,VERCEL_GIT_COMMIT_SHA:a};
assert.deepEqual(createProof(stage,()=>a),{schema:1,commit:a,environment:'staging',api_origin:STAGING});
assert.deepEqual(createProof(prod,()=>null),{schema:1,commit:a,environment:'production',api_origin:PRODUCTION});
assert.equal(createProof({},()=>null).environment,'local');
assert.equal(createProof({...stage,VERCEL_GIT_COMMIT_SHA:undefined,GITHUB_SHA:a},()=>a).commit,a);
for(const env of [{...stage,NEXT_PUBLIC_API_URL:PRODUCTION},{...stage,NEXT_PUBLIC_API_URL:STAGING+'.evil.test'},
  {...stage,NEXT_PUBLIC_API_URL:STAGING+'/path'},{...stage,NEXT_PUBLIC_API_URL:STAGING+'/'},{...stage,NEXT_PUBLIC_PKR_ENV:undefined},
  {...prod,NEXT_PUBLIC_API_URL:STAGING},{...prod,NEXT_PUBLIC_API_URL:undefined},{...prod,NEXT_PUBLIC_PKR_ENV:'staging'},
  {...prod,NEXT_PUBLIC_API_URL:'http://localhost:8787'},{VERCEL_ENV:'custom'}])
  assert.throws(()=>validateTarget(env));
assert.throws(()=>createProof(stage,()=>b),/differs/);
assert.throws(()=>createProof({...stage,GITHUB_SHA:b},()=>null),/Conflicting/);
assert.throws(()=>createProof({...stage,VERCEL_GIT_COMMIT_SHA:'main'},()=>null),/Invalid/);
assert.throws(()=>createProof({...stage,VERCEL_GIT_COMMIT_SHA:undefined},()=>null),/exact source/);
assert.deepEqual(Object.keys(createProof({...stage,UNRELATED_SECRET:'synthetic'},()=>a)).sort(),
  ['api_origin','commit','environment','schema']);
assert.equal(validateTarget({PKR_CLOUDFLARE_BUILD:'1',NEXT_PUBLIC_PKR_ENV:'staging',NEXT_PUBLIC_API_URL:STAGING}).environment,'staging');
for(const bad of [{PKR_CLOUDFLARE_BUILD:'1'},{PKR_CLOUDFLARE_BUILD:'1',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:PRODUCTION},{...stage,PKR_CLOUDFLARE_BUILD:'1'}])assert.throws(()=>validateTarget(bad));
console.log('PASS exact hosted Worker origin, source identity, local fallback and public-only release proof');

const branded={PKR_CLOUDFLARE_BUILD:'1',PKR_BRANDED_STAGE_BUILD:'1',NEXT_PUBLIC_PKR_ENV:'staging',NEXT_PUBLIC_API_URL:'https://api-staging.mypkr.app',GITHUB_SHA:a};
assert.deepEqual(createProof(branded,()=>a),{schema:1,commit:a,environment:'staging',api_origin:'https://api-staging.mypkr.app'});
for(const bad of [{PKR_BRANDED_STAGE_BUILD:undefined},{PKR_BRANDED_STAGE_BUILD:'0'},{PKR_CLOUDFLARE_BUILD:undefined},{VERCEL_ENV:'preview'},{NEXT_PUBLIC_PKR_ENV:'production'},{NEXT_PUBLIC_API_URL:'https://api.mypkr.app'},{NEXT_PUBLIC_API_URL:STAGING},{NEXT_PUBLIC_API_URL:'https://api-staging.mypkr.app.evil.test'}])
 assert.throws(()=>validateTarget({...branded,...bad}));
console.log('PASS exact opt-in branded staging compatibility proof; existing production and publisher gates unchanged');

const rehearsal={CI:'true',PKR_PRODUCTION_REHEARSAL:'1',PKR_CLOUDFLARE_BUILD:'1',NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:'1',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:PRODUCTION,GITHUB_SHA:a};
assert.deepEqual(createProof(rehearsal,()=>a),{schema:1,commit:a,environment:'production-rehearsal',api_origin:PRODUCTION});
for(const patch of [{CI:undefined},{PKR_PRODUCTION_REHEARSAL:undefined},{PKR_PRODUCTION_REHEARSAL:'0'},{NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:undefined},{NEXT_PUBLIC_API_URL:STAGING},{NEXT_PUBLIC_PKR_ENV:'staging'},{VERCEL_ENV:'production'},{PKR_BRANDED_STAGE_BUILD:'1'}])assert.throws(()=>validateTarget({...rehearsal,...patch}));
console.log('PASS non-publishable production rehearsal proof and exact origin binding');

const candidate={CI:'true',GITHUB_REPOSITORY:'jeemit1-art/pkr-reloaded',GITHUB_SHA:a,PKR_PRODUCTION_CANDIDATE:'1',PKR_CLOUDFLARE_BUILD:'1',NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:'1',NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW:'1',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:PRODUCTION};
assert.deepEqual(createProof(candidate,()=>a),{schema:1,commit:a,environment:'production',api_origin:PRODUCTION});
for(const bad of [{CI:undefined},{GITHUB_REPOSITORY:'fictional/other'},{GITHUB_SHA:'main'},{PKR_PRODUCTION_CANDIDATE:undefined},{PKR_PRODUCTION_CANDIDATE:'0'},{PKR_PRODUCTION_REHEARSAL:'1'},{NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:undefined},{NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW:undefined},{NEXT_PUBLIC_API_URL:STAGING},{PKR_BRANDED_STAGE_BUILD:'1'},{VERCEL_ENV:'production'},{CLOUDFLARE_API_TOKEN:'fixture'}])assert.throws(()=>validateTarget({...candidate,...bad}));
console.log('PASS explicit credential-free production candidate identity; rehearsal and staging proofs remain separate');
