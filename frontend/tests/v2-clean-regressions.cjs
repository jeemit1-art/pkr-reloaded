'use strict';
// Runs additional existing record-preservation regressions inside the pinned
// browser image. Workdir is the separate clean workspace, not the hosted API.
const assert=require('node:assert/strict'),path=require('node:path'),cp=require('node:child_process');
assert.equal(process.env.CI,'true');
const root=path.resolve(__dirname,'../../frontend-clean');
const failed=[];
for(const test of ['browser-payment-filters.cjs','browser-home-attention.cjs']){
 console.log('::group::'+test);
 const r=cp.spawnSync(process.execPath,[path.join(root,'tests',test)],{cwd:root,stdio:'inherit'});
 if(r.status!==0){failed.push(test);console.error('::error::'+test+' failed')}
 else console.log('PASS '+test);
 console.log('::endgroup::');
}
assert.deepEqual(failed,[],'Every additional payment and attendance regression must pass');
