// Run before store-distribution builds. Local development and the disposable
// GitHub Android pilot intentionally remain independent of store credentials.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {storeBillingGate} from './store-billing-gate.mjs';
import {verifyAt} from './verify-reviewed-lock.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const channel=process.env.PKR_RELEASE_CHANNEL||process.argv[2]||'';
if(!channel){console.log('PKR local/pilot build: store signing preflight not requested.');process.exit(0);}
const fail=m=>{console.error(m);process.exit(1);};
const eas=JSON.parse(fs.readFileSync(path.join(root,'eas.json'),'utf8'));
if(!['testflight','playtest','production'].includes(channel))fail('Unknown PKR store build profile.');
let source=process.env.EAS_BUILD_GIT_COMMIT_HASH||'',hasGitCheckout=false;
try{
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 if(source&&source!==head)fail('EAS source and local checkout differ.');
 source=head;hasGitCheckout=true;
 const dirty=execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 if(dirty)fail('Store release requires a clean reviewed checkout.');
}catch{if(!source)fail('Exact store source could not be verified.');}
try{storeBillingGate(process.env,channel,source);}catch(e){fail(e instanceof Error?e.message:'Store policy evidence could not be verified.');}
const profile=eas.build[channel];
if(profile.distribution!=='store'||profile.env.PKR_RELEASE_CHANNEL!==channel)fail('Invalid store build profile.');
const actual=(process.env.EXPO_PUBLIC_API_URL||profile.env.EXPO_PUBLIC_API_URL).replace(/\/$/,'');
if(actual!==profile.env.EXPO_PUBLIC_API_URL)fail('Store profile API does not match the selected environment.');
const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).expo;
const id=process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
if(!id||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))fail('Connect the owner-controlled Expo EAS project and set EXPO_PUBLIC_EAS_PROJECT_ID before signing.');
if(app.extra?.eas?.projectId&&app.extra.eas.projectId!==id)fail('EAS project ID does not match app.json.');
const lockPath=path.join(root,'package-lock.json');
if(!fs.existsSync(lockPath))fail('Commit the reviewed native package-lock.json before store signing.');
try{verifyAt(root);}catch(e){fail(e.message);}
// Development verification is not independent store-release approval.
const lockReview=JSON.parse(fs.readFileSync(path.join(root,'package-lock.review.json'),'utf8'));
if(lockReview.reviewStatus==='development-verified-release-review-pending')fail('Independent native picker dependency review and physical-device permission acceptance must be recorded before store signing.');
if(hasGitCheckout){
 try{
  const tracked=execFileSync('git',['ls-files','--error-unmatch','package-lock.json'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  if(!tracked)fail('The reviewed lock must be committed before store signing.');
 }catch{fail('The reviewed lock must be committed before store signing.');}
}else{
 // A remote archive without Git metadata cannot prove source tracking by
 // itself. The operator must attest that the exact local tracked preflight ran.
 if(!process.env.EAS_BUILD_GIT_COMMIT_HASH||process.env.PKR_NATIVE_TRACKED_LOCK_APPROVED_SHA!==source)
  fail('Exact tracked lock approval is required for a store build archive.');
}
console.log('PKR '+channel+' configuration and operator-attested policy preflight passed. Actual platform review, signing and device testing remain separate release gates.');
