'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const config=require('../cloudflare/public-build-config.json'),{validated,stageEnvironment,renderWorker,targets}=require('../scripts/cloudflare-build-config.cjs');
const template=fs.readFileSync(path.join(__dirname,'../cloudflare/worker-config.ts.template'),'utf8');
for(const target of ['staging','production']){
 const c=validated(config,target);assert.equal(c.variables.NEXT_PUBLIC_API_URL,targets[target].api);
 const rendered=renderWorker(template,config,target);assert(rendered.includes(c.worker));assert(!rendered.includes('__PKR_WORKER_NAME__'));
}
const env=stageEnvironment(config,{});
assert.equal(env.NEXT_PUBLIC_PKR_ENV,'staging');assert.equal(env.PKR_CLOUDFLARE_BUILD,'1');assert.equal(env.NEXT_PUBLIC_API_URL,targets.staging.api);
for(const patch of [{CLOUDFLARE_API_TOKEN:'synthetic'},{JWT_SECRET:'synthetic'},{VERCEL_ENV:'preview'},{NEXT_PUBLIC_PKR_ENV:'production'},{NEXT_PUBLIC_API_URL:targets.production.api}])
 assert.throws(()=>stageEnvironment(config,patch));
for(const patch of [{worker:'pkr-reloaded-worker'},{origin:'https://mypkr.app'},{variables:{...config.targets.staging.variables,STRIPE_SECRET_KEY:'synthetic'}},{variables:{...config.targets.staging.variables,NEXT_PUBLIC_API_URL:targets.production.api}}]){
 const c=structuredClone(config);Object.assign(c.targets.staging,patch);assert.throws(()=>validated(c,'staging'));
}
assert.throws(()=>renderWorker(template.replace('bindings.assets()','bindings.d1({name:"unsafe"})'),config,'staging'));
const {apply,checkLock,esmNextConfig}=require('../scripts/patch-cloudflare-dependencies.cjs');
const policy=require('../cloudflare/dependency-overrides.json');
const original={name:'pkr-reloaded',private:true,dependencies:{next:'16.4.6',react:'19.3.1',swr:'^2.2.5'},devDependencies:{tailwindcss:'^3.4.4'},overrides:{'source-map-js':'1.2.2'}};
const patched=apply(original);
assert.deepEqual(patched.dependencies,policy.dependencies);assert.deepEqual(patched.devDependencies,policy.devDependencies);
assert.equal(patched.overrides.browserslist,'4.28.7');assert.equal(patched.overrides.readdirp.picomatch,'2.3.2');
assert.equal(patched.overrides.vite.picomatch,'4.0.7');
assert.equal(original.overrides.browserslist,undefined);
assert.equal(patched.type,'module');assert.equal(patched.scripts['deploy:vinext'],undefined);
assert.throws(()=>apply({...original,dependencies:{next:'16.4.5'}}));
assert.throws(()=>apply({...original,dependencies:{example:'1.2.3'}}));
assert.throws(()=>apply({...original,overrides:{browserslist:'4.28.6'}}));
const fixture={lockfileVersion:3,packages:{'':{dependencies:patched.dependencies,devDependencies:patched.devDependencies}}};
const entry=(name,version)=>({version,resolved:'https://registry.npmjs.org/'+name+'/-/x.tgz',integrity:'sha512-ZmljdGlvbmFs'});
for(const [name,version] of Object.entries({...patched.dependencies,...patched.devDependencies}))fixture.packages['node_modules/'+name]=entry(name,version);
for(const [name,versions] of Object.entries(policy.requiredPatchedVersions))fixture.packages['node_modules/'+name]=entry(name,versions[0]);
assert.equal(checkLock(patched,fixture).patches.length,Object.keys(policy.requiredPatchedVersions).length);
assert.equal(patched.overrides.ws,'8.23.4');
for(const [name,version] of Object.entries({picomatch:'2.3.1',fflate:'0.7.3',semver:'7.8.5','postcss-selector-parser':'6.1.2',ws:'8.23.1'})){
 const bad=structuredClone(fixture);bad.packages['node_modules/'+name].version=version;assert.throws(()=>checkLock(patched,bad));
}
const nested=structuredClone(fixture);nested.packages['node_modules/vite/node_modules/picomatch']=entry('picomatch','4.0.7');checkLock(patched,nested);
nested.packages['node_modules/vite/node_modules/picomatch'].version='2.3.1';assert.throws(()=>checkLock(patched,nested));
const originalConfig="require('./scripts/release-proof.cjs').validateTarget(process.env);\nmodule.exports = {\n};";
const esm=esmNextConfig(originalConfig);
assert(esm.includes("export default {"));assert(!esm.includes("require("));assert(!esm.includes("import releaseProof"));
assert(esm.includes(targets.staging.api));assert.throws(()=>esmNextConfig('unknown config'));
const vm=require('node:vm');
const configCheck=esm.replace('export default {','globalThis.config = {');
vm.runInNewContext(configCheck,{process:{env}});
for(const wrong of [{...env,NEXT_PUBLIC_PKR_ENV:'production'},{...env,NEXT_PUBLIC_API_URL:targets.production.api},{...env,VERCEL_ENV:'preview'},{}])assert.throws(()=>vm.runInNewContext(configCheck,{process:{env:wrong}}));
const registryBad=structuredClone(fixture);registryBad.packages['node_modules/picomatch'].resolved+='?key=fictional';
assert.throws(()=>checkLock(patched,registryBad));
console.log('PASS public-only Cloudflare configuration, exact staging isolation, pinned adapter manifest, nested dependency checks and ESM config conversion');

const brandedEnv=stageEnvironment(config,{},true);
const brandedWorker=renderWorker(template,config,'staging',true);
assert(brandedWorker.includes('pkr-reloaded-frontend-branded-staging'));
assert(!brandedWorker.includes('pkr-reloaded-frontend-staging'));
assert.throws(()=>renderWorker(template,config,'production',true));
assert.equal(brandedEnv.NEXT_PUBLIC_API_URL,'https://api-staging.mypkr.app');
assert.equal(brandedEnv.PKR_BRANDED_STAGE_BUILD,'1');
vm.runInNewContext(configCheck,{process:{env:brandedEnv}});
for(const bad of [{PKR_BRANDED_STAGE_BUILD:undefined},{NEXT_PUBLIC_API_URL:targets.production.api},{NEXT_PUBLIC_API_URL:targets.staging.api},{VERCEL_ENV:'preview'},{NEXT_PUBLIC_PKR_ENV:'production'}])
 assert.throws(()=>vm.runInNewContext(configCheck,{process:{env:{...brandedEnv,...bad}}}));
assert.throws(()=>stageEnvironment(config,{PKR_BRANDED_STAGE_BUILD:'1'}));
assert.throws(()=>stageEnvironment(config,{NEXT_PUBLIC_API_URL:targets.production.api},true));
console.log('PASS opt-in branded staging build configuration; legacy profile and production remain isolated');

const {verifyPreparation}=require('../scripts/patch-cloudflare-dependencies.cjs');
const rehearsal={CI:'true',PKR_CLOUDFLARE_BUILD:'1',PKR_PRODUCTION_REHEARSAL:'1',NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:'1',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:targets.production.api};
const candidate='/tmp/pkr-cloudflare-candidate.production-rehearsal.fixture/frontend';
assert.equal(verifyPreparation(rehearsal,candidate).environment,'production-rehearsal');
assert.equal(verifyPreparation(env,'/tmp/pkr-cloudflare-candidate.fixture/frontend').environment,'staging');
vm.runInNewContext(configCheck,{process:{env:rehearsal}});
for(const p of [{CI:undefined},{PKR_PRODUCTION_REHEARSAL:undefined},{PKR_PRODUCTION_REHEARSAL:'0'},{NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:undefined},{NEXT_PUBLIC_PKR_ENV:'staging'},{NEXT_PUBLIC_API_URL:targets.staging.api},{PKR_BRANDED_STAGE_BUILD:'1'},{VERCEL_ENV:'production'}]){assert.throws(()=>verifyPreparation({...rehearsal,...p},candidate));assert.throws(()=>vm.runInNewContext(configCheck,{process:{env:{...rehearsal,...p}}}));}
assert.throws(()=>verifyPreparation({...rehearsal,CLOUDFLARE_API_TOKEN:'synthetic'},candidate));assert.throws(()=>verifyPreparation(rehearsal,'/tmp/pkr-cloudflare-candidate.fixture/frontend'));assert.throws(()=>verifyPreparation(env,candidate));
console.log('PASS explicitly marked production rehearsal dependency preparation and strict staging isolation');

const productionCandidate={CI:'true',GITHUB_REPOSITORY:'jeemit1-art/pkr-reloaded',GITHUB_SHA:'a'.repeat(40),PKR_CLOUDFLARE_BUILD:'1',PKR_PRODUCTION_CANDIDATE:'1',NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE:'1',NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW:'1',NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:targets.production.api};
const productionDirectory='/tmp/pkr-cloudflare-candidate.production-candidate.fixture/frontend';
assert.equal(verifyPreparation(productionCandidate,productionDirectory).environment,'production');
vm.runInNewContext(configCheck,{process:{env:productionCandidate}});
for(const p of [{CI:undefined},{GITHUB_REPOSITORY:'other/repo'},{GITHUB_SHA:'main'},{PKR_PRODUCTION_CANDIDATE:undefined},{PKR_PRODUCTION_REHEARSAL:'1'},{NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW:undefined},{NEXT_PUBLIC_API_URL:targets.staging.api},{PKR_BRANDED_STAGE_BUILD:'1'},{CLOUDFLARE_API_TOKEN:'fixture'}]){
 assert.throws(()=>verifyPreparation({...productionCandidate,...p},productionDirectory));assert.throws(()=>vm.runInNewContext(configCheck,{process:{env:{...productionCandidate,...p}}}));}
assert.throws(()=>verifyPreparation(productionCandidate,candidate));assert.throws(()=>verifyPreparation(env,productionDirectory));
console.log('PASS separate credential-free production candidate preparation');
