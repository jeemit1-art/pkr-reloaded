'use strict';
const assert=require('node:assert/strict'),{webPlan,cleanWorkspaceRequired,brandedOnly,shards,v5}=require('./pkr-ci-plan.cjs');
const full=webPlan(['frontend/src/app/account/page.tsx'],false);
assert.equal(full.mode,'full');assert.deepEqual(full.include,shards);
for(const files of [null,[],['frontend/src/app/pkr-v5-owned.css'],['frontend/src/lib/api.ts'],['frontend/tests/premium-theme.cjs'],['.github/workflows/responsive-browser.yml'],['native/App.tsx'],['frontend/src/app/account/page.tsx','unknown']]){
 const p=webPlan(files,true);assert.equal(p.mode,'full');assert.deepEqual(p.include,[...shards,...v5]);
}
const account=webPlan(['frontend/src/app/account/page.tsx'],true);
assert.equal(account.mode,'affected');assert(account.include.some(x=>x.name==='v5-account'));assert(!account.include.some(x=>x.name==='gameplay'));
const game=webPlan(['frontend/src/app/games/[id]/play/page.tsx'],true);
assert.equal(game.mode,'affected');assert(game.include.some(x=>x.name==='gameplay'));assert(game.include.some(x=>x.name==='all-viewports'));
const combined=webPlan(['frontend/src/app/account/page.tsx','frontend/src/app/games/[id]/play/page.tsx'],true);
assert(combined.include.some(x=>x.name==='v5-account')&&combined.include.some(x=>x.name==='gameplay'));assert.equal(new Set(combined.include.map(x=>x.name)).size,combined.include.length);
const head='a'.repeat(40),parent='b'.repeat(40),ref='refs/heads/release/pkr-store-beta-preflight-20261211';
const request={schema:1,operation:'update_existing_branded_frontend_only',base_sha:parent,branch:ref.slice(11),target:'pkr-reloaded-frontend-branded-staging',requires_environment_review:true,allow_production:false,allow_api_publish:false,allow_billing:false,allow_domain_changes:false,previous_api:{sha:'c'.repeat(40)},previous_frontend:{sha:'d'.repeat(40)}};
const good={event:{before:parent,after:head,ref,forced:false,created:false,deleted:false},ref,repository:'jeemit1-art/pkr-reloaded',protectedRef:'true',head,parent,changed:['.github/pkr-branded-frontend-update.json'],request,apiChanged:false};
assert.equal(brandedOnly(good),true);
for(const bad of [{ref:'refs/heads/main'},{protectedRef:'false'},{repository:'other/repo'},{apiChanged:true},{apiChanged:undefined},{changed:['.github/pkr-branded-frontend-update.json','frontend/src/app/page.tsx']},{changed:['.github/pkr-stage-publish-request.json']},{event:{...good.event,forced:true}},{event:{...good.event,before:head}},{request:{...request,allow_production:true}},{request:{...request,allow_api_publish:true}},{request:{...request,allow_billing:true}},{request:{...request,allow_domain_changes:true}},{request:{...request,requires_environment_review:false}},{request:{...request,target:'pkr-reloaded-frontend'}},{request:{...request,base_sha:head}}])assert.equal(brandedOnly({...good,...bad}),false,JSON.stringify(bad));
console.log('PASS conservative affected-scope selection, full fallback, exact branded-only release selection and unchanged protected scope');

for(const files of [null,[],['frontend-clean/app/workspace.tsx'],['frontend/src/lib/api.ts'],['worker/src/routes/auth.ts'],['frontend/package-lock.json'],['native/package-lock.json'],['native/App.tsx','unknown'],['.github/workflows/responsive-browser.yml']])assert.equal(cleanWorkspaceRequired(files,'pull_request'),true);
assert.equal(cleanWorkspaceRequired(['native/App.tsx','native/src/NativeAccount.tsx','native/tests/native-fixture.test.mjs'],'pull_request'),false);
assert.equal(cleanWorkspaceRequired(['native/App.tsx'],'workflow_dispatch'),true);

assert.equal(cleanWorkspaceRequired(['native/App.tsx','worker/src/index.ts'],'pull_request'),true);
assert.equal(cleanWorkspaceRequired(['native/src/fixture.ts\nworker/src/index.ts'],'pull_request'),true);
