'use strict';
// Prepare a candidate from the observed adapter manifest. Use a clean lock
// resolution once in an isolated CI archive, never in a credentialed deploy.
const fs=require('node:fs'),assert=require('node:assert/strict');
const policy=require('../cloudflare/dependency-overrides.json');
function apply(pkg,review=policy){
 assert.deepEqual(review,policy,'Unexpected dependency override policy');
 assert.equal(review.schema,2);
 assert.equal(review.appliesOnlyTo,'isolated Cloudflare migration candidate');
 assert.equal(pkg.name,'pkr-reloaded');assert.equal(pkg.private,true);
 const copy=structuredClone(pkg);copy.overrides??={};
 for(const group of ['dependencies','devDependencies']){
  for(const [name,version] of Object.entries(pkg[group]||{})){
   const pin=review[group][name];
   assert(pin,'Unreviewed direct dependency: '+name);
   // Preserve exact original dependencies; permit a previously resolved
   // compatible version only for a range already present in this source.
   if(/^\d+\.\d+\.\d+$/.test(version))assert.equal(pin,version,'Exact original dependency changed: '+name);
   else assert(/^[~^]\d+(?:\.\d+){0,2}$/.test(version)&&pin.split('.')[0]===version.slice(1).split('.')[0],'Unexpected direct dependency range: '+name);
  }
  copy[group]={...review[group]};
 }
 for(const [range,version] of Object.entries(review.overrides)){
  if(Object.hasOwn(copy.overrides,range))assert.deepEqual(copy.overrides[range],version,'Conflicting package override: '+range);
  copy.overrides[range]=version;
 }
 copy.type='module';
 copy.scripts={...copy.scripts,'dev:vinext':'vite dev --port 3001','build:vinext':'vite build','start:vinext':'vite preview'};
 // No deploy script in the unaccepted candidate.
 return copy;
}
function checkLock(pkg,lock,review=policy){
 assert.equal(lock.lockfileVersion,3);
 const root=lock.packages?.[''];assert(root,'Missing candidate lock root');
 for(const group of ['dependencies','devDependencies']){
  assert.deepEqual(root[group],pkg[group],'Lock root does not match candidate package: '+group);
  for(const [name,version] of Object.entries(pkg[group]))assert.equal(lock.packages['node_modules/'+name]?.version,version,'Direct version drift: '+name);
 }
 const seen=new Set();
 for(const [key,entry] of Object.entries(lock.packages)){
  if(!key)continue;
  assert(key.startsWith('node_modules/')&&!entry.link,'Unexpected linked dependency: '+key);
  assert(typeof entry.resolved==='string'&&typeof entry.integrity==='string','Missing registry integrity: '+key);
  const url=new URL(entry.resolved);assert(url.protocol==='https:'&&url.hostname==='registry.npmjs.org'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash,'Unexpected dependency registry: '+key);
  const name=key.split('node_modules/').at(-1),allowed=review.requiredPatchedVersions[name];
  if(allowed){
   assert(allowed.includes(entry.version),'Unpatched or unreviewed dependency '+name+' '+entry.version+' at '+key);
   seen.add(name);
  }
 }
 for(const name of Object.keys(review.requiredPatchedVersions))assert(seen.has(name),'Missing expected audited package '+name);
 return {packages:Object.keys(lock.packages).length-1,patches:[...seen].sort()};
}
function verifyPreparation(env,cwd){
 const proof=require('./release-proof.cjs').validateTarget(env);
 assert.equal(env.PKR_CLOUDFLARE_BUILD,'1');
 if(env.PKR_PRODUCTION_CANDIDATE==='1'){
  assert.equal(proof.environment,'production');assert(cwd.includes('/pkr-cloudflare-candidate.production-candidate.'));
 }else if(proof.environment==='production-rehearsal'){
  assert.equal(env.CI,'true');assert(cwd.includes('/pkr-cloudflare-candidate.production-rehearsal.'));
  assert(!env.CLOUDFLARE_API_TOKEN&&!env.CLOUDFLARE_API_KEY&&!env.VERCEL_TOKEN&&!env.STRIPE_SECRET_KEY&&!env.JWT_SECRET&&!env.GOOGLE_CLIENT_SECRET,'Credential-free production rehearsal required');
 }else{assert.equal(proof.environment,'staging');assert(cwd.includes('/pkr-cloudflare-candidate.'));assert(!cwd.includes('/pkr-cloudflare-candidate.production-rehearsal.')&&!cwd.includes('/pkr-cloudflare-candidate.production-candidate.'))}
 return proof;
}
function esmNextConfig(source){
 assert.equal(source.split("require('./scripts/release-proof.cjs').validateTarget(process.env);").length,2);
 assert.equal(source.split('module.exports = {').length,2);
 // Vite's module runner evaluates imported local .cjs as ESM. Use an
 // inline staging-only invariant rather than importing a CommonJS script.
 // The existing full release-proof validator also runs in prebuild.
 return source.replace("require('./scripts/release-proof.cjs').validateTarget(process.env);",
  "if(process.env.PKR_PRODUCTION_CANDIDATE!==undefined){if(process.env.PKR_PRODUCTION_CANDIDATE!=='1'||process.env.PKR_PRODUCTION_REHEARSAL!==undefined||process.env.PKR_CLOUDFLARE_BUILD!=='1'||process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!=='1'||process.env.NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW!=='1'||process.env.PKR_BRANDED_STAGE_BUILD!==undefined||process.env.VERCEL_ENV||process.env.NEXT_PUBLIC_PKR_ENV!=='production'||process.env.NEXT_PUBLIC_API_URL!=='https://pkr-reloaded-worker.jeemit1.workers.dev'||process.env.CI!=='true'||process.env.GITHUB_REPOSITORY!=='jeemit1-art/pkr-reloaded'||!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||'')||['CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','VERCEL_TOKEN','STRIPE_SECRET_KEY','JWT_SECRET','GOOGLE_CLIENT_SECRET'].some(k=>process.env[k]))throw Error('Invalid isolated production candidate configuration');}else{if(process.env.PKR_PRODUCTION_REHEARSAL!==undefined){if(process.env.PKR_PRODUCTION_REHEARSAL!=='1'||process.env.PKR_CLOUDFLARE_BUILD!=='1'||process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!=='1'||process.env.PKR_BRANDED_STAGE_BUILD||process.env.VERCEL_ENV||process.env.NEXT_PUBLIC_PKR_ENV!=='production'||process.env.NEXT_PUBLIC_API_URL!=='https://pkr-reloaded-worker.jeemit1.workers.dev'||process.env.CI!=='true')throw Error('Invalid isolated production rehearsal configuration');}else{if(process.env.PKR_CLOUDFLARE_BUILD!=='1'||process.env.NEXT_PUBLIC_PKR_ENV!=='staging'||process.env.VERCEL_ENV|| (process.env.PKR_BRANDED_STAGE_BUILD==='1'?process.env.NEXT_PUBLIC_API_URL!=='https://api-staging.mypkr.app':process.env.PKR_BRANDED_STAGE_BUILD!==undefined||process.env.NEXT_PUBLIC_API_URL!=='https://pkr-reloaded-worker-staging.jeemit1.workers.dev'))throw Error('Invalid isolated Cloudflare build configuration');if(process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!==undefined)throw Error('Unexpected production workspace marker');}}").replace('module.exports = {','export default {');
}
if(require.main===module){
 verifyPreparation(process.env,process.cwd());
 const p=JSON.parse(fs.readFileSync('package.json','utf8'));
 if(process.argv[2]==='verify'){
  const result=checkLock(p,JSON.parse(fs.readFileSync('package-lock.json','utf8')));
  console.log('PASS exact candidate direct versions and patched dependency nodes ('+result.packages+' packages)');
 }else{
  assert.equal(process.argv.length,2);
  fs.writeFileSync('package.json',JSON.stringify(apply(p),null,2)+'\n');
  fs.writeFileSync('next.config.mjs',esmNextConfig(fs.readFileSync('next.config.js','utf8')),{flag:'wx'});
  fs.unlinkSync('next.config.js');
  for(const name of ['postcss','tailwind'])fs.renameSync(name+'.config.js',name+'.config.cjs');
  fs.copyFileSync('cloudflare/vite.config.ts.template','vite.config.ts',fs.constants.COPYFILE_EXCL);
 }
}
module.exports={apply,checkLock,esmNextConfig,verifyPreparation};
