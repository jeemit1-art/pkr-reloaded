import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseEvidence,apkEvidence,bundleEvidence,simulatorEvidence} from '../scripts/native-build-evidence.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const env={CI:'true',GITHUB_REPOSITORY:'jeemit1-art/pkr-reloaded',EXPO_PUBLIC_API_URL:'https://pkr-reloaded-worker-staging.jeemit1.workers.dev',
 GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1'};
const lock={lockSha256:'b'.repeat(64)};
test('engineering build provenance rejects live API or missing source and never claims physical/store acceptance',()=>{
 const r=baseEvidence(env,lock,'disposable_android_apk');
 assert.equal(r.physicalDeviceAccepted,false);assert.equal(r.storeSigned,false);assert.equal(r.commerciallyAccepted,false);
 assert.equal(r.sourceSha,env.GITHUB_SHA);
 for(const patch of [{CI:'false'},{GITHUB_SHA:'main'},{GITHUB_REPOSITORY:'other/repo'},{EXPO_PUBLIC_API_URL:'https://mypkr.app'}])assert.throws(()=>baseEvidence({...env,...patch},lock,'unsigned_js_bundles'));
 assert.throws(()=>baseEvidence(env,{},'unsigned_js_bundles'));
});
test('APK evidence binds exact staging package, verified certificate, version and bytes',()=>{
 const badging="package: name='app.mypkr.mobile.staging' versionCode='3' versionName='0.3.0'";
 const signature='Signer #1 certificate SHA-256 digest: '+'c'.repeat(64);
 const a=apkEvidence(badging,signature,Buffer.from('fictional apk'));
 assert.equal(a.signerCertificateSha256,'c'.repeat(64));assert.equal(a.versionName,'0.3.0');assert.equal(a.sha256.length,64);
 assert.throws(()=>apkEvidence(badging.replace('.staging',''),signature,Buffer.from('x')));
 assert.throws(()=>apkEvidence(badging,'',Buffer.from('x')));
 assert.throws(()=>apkEvidence(badging,signature+'\n'+signature,Buffer.from('x')));
});
test('bundle evidence inventories actual files and rejects missing executable bundle',()=>{
 const root=mkdtempSync(join(tmpdir(),'pkr-bundle-proof-'));
 try{
  const i=join(root,'ios'),a=join(root,'android');mkdirSync(i);mkdirSync(a);
  writeFileSync(join(i,'index.hbc'),'fictional-ios');writeFileSync(join(a,'index.hbc'),'fictional-android');
  const proof=bundleEvidence(i,a);assert.equal(proof.ios[0].path,'index.hbc');assert.equal(proof.android[0].sha256.length,64);
  rmSync(join(a,'index.hbc'));assert.throws(()=>bundleEvidence(i,a));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('simulator evidence cannot be confused with physical iOS distribution',()=>{
 const info={CFBundleIdentifier:'app.mypkr.mobile.staging',CFBundleSupportedPlatforms:['iPhoneSimulator'],CFBundleShortVersionString:'0.3.0',CFBundleVersion:'3'};
 const proof=simulatorEvidence(info,'arm64 x86_64',Buffer.from('fictional zip'));
 assert.deepEqual(proof.architectures,['arm64','x86_64']);assert.equal(proof.signing,'unsigned_simulator_only');
 assert.throws(()=>simulatorEvidence({...info,CFBundleSupportedPlatforms:['iPhoneOS']},'arm64',Buffer.from('x')));
 assert.throws(()=>simulatorEvidence(info,'armv7',Buffer.from('x')));
});
