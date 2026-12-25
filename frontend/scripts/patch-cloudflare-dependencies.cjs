'use strict';
// Apply only the reviewed same-release-line fixes to the temporary adapter
// project. Never use npm audit fix --force or change the retained Next build.
const fs=require('node:fs'),assert=require('node:assert/strict');
const policy=require('../cloudflare/dependency-overrides.json');
function apply(pkg,review=policy){
 assert.equal(review.schema,1);
 assert.equal(review.appliesOnlyTo,'isolated Cloudflare migration candidate');
 assert.equal(pkg.devDependencies?.vinext,'1.4.9','Expected pinned compatibility adapter');
 assert.deepEqual(review.overrides,policy.overrides,'Unexpected dependency override policy');
 const copy=structuredClone(pkg);copy.overrides??={};
 for(const [range,version] of Object.entries(review.overrides)){
  assert(!Object.hasOwn(copy.overrides,range)||copy.overrides[range]===version,'Conflicting package override: '+range);
  copy.overrides[range]=version;
 }
 return copy;
}
if(require.main===module){
 assert.equal(process.env.PKR_CLOUDFLARE_BUILD,'1');
 assert.equal(process.env.NEXT_PUBLIC_PKR_ENV,'staging');
 assert(process.cwd().includes('/pkr-cloudflare-candidate.'),'Must run in temporary compatibility checkout');
 const p=JSON.parse(fs.readFileSync('package.json','utf8'));
 fs.writeFileSync('package.json',JSON.stringify(apply(p),null,2)+'\n');
}
module.exports={apply};
