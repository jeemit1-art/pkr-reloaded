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
console.log('PASS public-only Cloudflare configuration, exact staging/production isolation and credential-free build');
