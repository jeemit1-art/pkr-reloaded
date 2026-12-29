'use strict';
// Offline review of a proposed production rollback, never an executor.
// Inputs are independently collected private evidence; this code cannot
// authenticate attestations or establish provider eligibility.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const sha = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const account = '4b4794b983d6966f4207d2ff4fd8c991';
const services = {api:'pkr-reloaded-worker',frontend:'pkr-reloaded-frontend'};
function exact(a,b,label){assert.deepEqual(a,b,label);}
function hash(s,pattern,label){assert(typeof s==='string'&&pattern.test(s),label);}
function reference(s,label){assert(typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{2,159}$/.test(s),label);}
function snapshot(s,now,role){
  exact(s.accountId,account,'Wrong Cloudflare account');
  exact(s.service,services[role],'Wrong Worker');
  assert(Number.isSafeInteger(s.observedAt)&&s.observedAt<=now&&now-s.observedAt<=900,'Stale or future provider observation');
  hash(s.deploymentId,uuid,'Invalid deployment ID');
  assert(Array.isArray(s.traffic)&&s.traffic.length===1,'Ambiguous active deployment');
  exact(s.traffic[0].percentage,100,'Not a single-version deployment');
  hash(s.traffic[0].versionId,uuid,'Invalid active version');
  assert(Array.isArray(s.recentVersionIds)&&s.recentVersionIds.length>0&&s.recentVersionIds.length<=100,'Need provider recent-version inventory');
  for(const v of s.recentVersionIds)hash(v,uuid,'Invalid retained version');
  exact(new Set(s.recentVersionIds).size,s.recentVersionIds.length,'Duplicate version');
  hash(s.servedSha,sha,'Missing served source proof');
  hash(s.bindingFingerprint,digest,'Missing reviewed binding fingerprint');
  hash(s.routeFingerprint,digest,'Missing reviewed route fingerprint');
  exact(s.paidCheckoutEnabled,false,'Paid checkout state not held');
}
function review(p,now=Math.floor(Date.now()/1000)){
  exact(p.schema,1,'Unsupported review schema');
  assert(Number.isSafeInteger(now),'Invalid clock');
  hash(p.candidateSha,sha,'Invalid candidate source');
  hash(p.candidateTree,sha,'Invalid candidate tree');
  assert(['initial-cutover','existing-cloudflare'].includes(p.mode),'Unknown cutover mode');
  assert(Number.isSafeInteger(p.reviewedAt)&&p.reviewedAt<=now&&now-p.reviewedAt<=900,'Stale review');
  for(const k of ['schemaCompatibilityRef','backupRestoreRef','financialIntegrityRef','operatorApprovalRef','assetVersionSkewRef','checkoutHoldRef'])reference(p.evidence[k],k);
  // A rollback is a new deployment of old code, not a reversal of storage.
  for(const k of ['databaseRestore','dnsMutation','billingMutation','automaticExecution'])exact(p[k],false,'Forbidden rollback side effect: '+k);
  const targets=[];
  for(const role of ['api','frontend']){
    if(role==='frontend'&&p.mode==='initial-cutover')continue;
    const x=p[role];
    snapshot(x.before,now,role);snapshot(x.recheck,now,role);
    assert(x.recheck.observedAt>=x.before.observedAt,'Out-of-order provider snapshots');
    for(const k of ['accountId','service','deploymentId','traffic','servedSha','bindingFingerprint','routeFingerprint','paidCheckoutEnabled'])
      exact(x.before[k],x.recheck[k],'Provider state changed since rollback review: '+role+'/'+k);
    exact(x.recheck.servedSha,p.candidateSha,'Unexpected currently served source');
    hash(x.target.versionId,uuid,'Invalid rollback target version');
    hash(x.target.sourceSha,sha,'Missing previous source proof');
    assert(x.target.versionId!==x.recheck.traffic[0].versionId,'Target already active');
    assert(x.target.sourceSha!==p.candidateSha,'Target source is not prior source');
    assert(x.before.recentVersionIds.includes(x.target.versionId)&&x.recheck.recentVersionIds.includes(x.target.versionId),'Target not in both current rollback-eligible inventories');
    exact(x.target.bindingFingerprint,x.recheck.bindingFingerprint,'Binding change needs separate provider/schema review');
    exact(x.target.routeFingerprint,x.recheck.routeFingerprint,'Route change requires separate cutover review');
    exact(x.target.paidCheckoutEnabled,false,'Prior version could reopen checkout');
    reference(x.target.proofRef,'Prior version proof required');
    targets.push({service:services[role],activeVersion:x.recheck.traffic[0].versionId,reviewedPriorVersion:x.target.versionId,priorSource:x.target.sourceSha});
  }
  if(p.mode==='initial-cutover'){
    // Worker version rollback cannot undo the first custom-domain assignment.
    // Require an independently reviewed legacy-host restoration path, but
    // do not emit commands, DNS records, provider credentials or write plans.
    const x=p.legacyFrontend;
    exact(x.origin,'https://mypkr.app','Wrong public origin');
    assert(/^dpl_[A-Za-z0-9]{12,}$/.test(x.deploymentId),'Missing legacy Vercel deployment');
    hash(x.sourceSha,sha,'Missing legacy source proof');
    reference(x.domainRestoreRef,'Independent custom-domain/DNS restore review required');
    reference(x.retainedDeploymentRef,'Retained legacy deployment evidence required');
    exact(x.compatibleWithRollbackApi,true,'Legacy host/API compatibility not reviewed');
    assert(!p.frontend,'First cutover is not an existing frontend version rollback');
  }else assert(!p.legacyFrontend,'Ambiguous rollback mode');
  return {schema:1,mode:p.mode,candidateSha:p.candidateSha,candidateTree:p.candidateTree,targets,
    initialDomainRestorationRequiresSeparateApproval:p.mode==='initial-cutover',
    inputValidationPassed:true,providerAttestationsAuthenticated:false,
    executionAuthorised:false,providerOperationExecuted:false,databaseRestore:false,commercialApproval:false};
}
function selfTest(){
  const now=1800000000, hex=n=>n.repeat(40), fp=n=>n.repeat(64), id=n=>n.repeat(8)+'-'+n.repeat(4)+'-'+n.repeat(4)+'-'+n.repeat(4)+'-'+n.repeat(12);
  function pair(role){const before={accountId:account,service:services[role],observedAt:now-40,deploymentId:id('a'),traffic:[{percentage:100,versionId:id('b')}],recentVersionIds:[id('b'),id('c')],servedSha:hex('a'),bindingFingerprint:fp('d'),routeFingerprint:fp('e'),paidCheckoutEnabled:false};return{before,recheck:{...structuredClone(before),observedAt:now-5},target:{versionId:id('c'),sourceSha:hex('b'),bindingFingerprint:fp('d'),routeFingerprint:fp('e'),paidCheckoutEnabled:false,proofRef:'fixture:prior-source'}};}
  const p={schema:1,mode:'existing-cloudflare',candidateSha:hex('a'),candidateTree:hex('c'),reviewedAt:now-10,evidence:Object.fromEntries(['schemaCompatibilityRef','backupRestoreRef','financialIntegrityRef','operatorApprovalRef','assetVersionSkewRef','checkoutHoldRef'].map(k=>[k,'fixture:'+k])),databaseRestore:false,dnsMutation:false,billingMutation:false,automaticExecution:false,api:pair('api'),frontend:pair('frontend')};
  const result=review(p,now);exact(result.targets.length,2);exact(result.executionAuthorised,false);exact(result.providerAttestationsAuthenticated,false);
  const initial=structuredClone(p);initial.mode='initial-cutover';delete initial.frontend;initial.legacyFrontend={origin:'https://mypkr.app',deploymentId:'dpl_FictionalRetainedDeployment',sourceSha:hex('d'),domainRestoreRef:'fixture:domain',retainedDeploymentRef:'fixture:legacy',compatibleWithRollbackApi:true};
  exact(review(initial,now).initialDomainRestorationRequiresSeparateApproval,true);
  const bad=[
    x=>x.api.recheck.observedAt=now-901,x=>x.api.recheck.service='pkr-reloaded-worker-staging',
    x=>x.api.recheck.deploymentId=id('f'),x=>x.api.recheck.traffic.push({percentage:0,versionId:id('f')}),
    x=>x.api.recheck.recentVersionIds=[id('b')],x=>x.frontend.target.paidCheckoutEnabled=true,
    x=>x.api.target.bindingFingerprint=fp('f'),x=>x.frontend.target.routeFingerprint=fp('f'),
    x=>x.api.recheck.servedSha=hex('f'),x=>x.databaseRestore=true,x=>x.dnsMutation=true,x=>x.billingMutation=true,
    x=>x.automaticExecution=true,x=>delete x.evidence.schemaCompatibilityRef,x=>x.reviewedAt=now+1,
    x=>x.api.target.versionId=id('b'),x=>x.mode='initial-cutover',x=>x.legacyFrontend={}
  ];
  for(const mutate of bad){const x=structuredClone(p);mutate(x);assert.throws(()=>review(x,now));}
  delete initial.legacyFrontend.domainRestoreRef;assert.throws(()=>review(initial,now));
  console.log('PASS offline rollback evidence validation: separate initial cutover, exact provider recheck, retained versions, unchanged bindings/routes, paid hold, rejected unsafe fixtures; no provider operation');
}
if(require.main===module){
  if(process.argv.length===3&&process.argv[2]==='--self-test')selfTest();
  else if(process.argv.length===4&&process.argv[2]==='--review'){
    const input=fs.statSync(process.argv[3]);assert(input.isFile()&&input.size<=128*1024,'Invalid review file');
    console.log(JSON.stringify(review(JSON.parse(fs.readFileSync(process.argv[3],'utf8'))),null,2));
  }else throw Error('Use --self-test or --review private-evidence.json; no deployment command exists');
}
module.exports={review};
