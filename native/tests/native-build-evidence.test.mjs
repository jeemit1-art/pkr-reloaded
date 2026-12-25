import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseEvidence,apkEvidence,bundleEvidence,simulatorEvidence} from '../scripts/native-build-evidence.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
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
test('APK evidence binds exact staging package, independently exported certificate, version and bytes',()=>{
 const badging="package: name='app.mypkr.mobile.staging' versionCode='3' versionName='0.3.0'";
 // Fictional DER bytes for parser tests only; real CI obtains the actual
 // certificate from keytool and cryptographically verifies the APK first.
 const cert=Buffer.from('fictional staging certificate'),other=Buffer.from('other certificate');
 const pem=b=>'-----BEGIN CERTIFICATE-----\n'+b.toString('base64')+'\n-----END CERTIFICATE-----';
 const signature='Verifies\nNumber of signers: 1\nSigner #1 certificate DN: CN=PKR Disposable Staging Pilot\n'+pem(cert);
 const bytes=Buffer.from('fictional apk');
 const a=apkEvidence(badging,signature,bytes,cert);
 assert.equal(a.signerCertificateSha256,createHash('sha256').update(cert).digest('hex'));
 assert.equal(a.versionName,'0.3.0');assert.equal(a.sha256.length,64);
 // A repeated identical cert for SDK-dependent signing schemes is safe;
 // different signer bytes, multi-signer reports and malformed PEM are not.
 const ranged='Verifies\nSigner (minSdkVersion=24, maxSdkVersion=32) certificate DN: synthetic\n'+pem(cert)+'\nSigner (minSdkVersion=33, maxSdkVersion=2147483647) certificate DN: synthetic\n'+pem(cert);
 assert.equal(apkEvidence(badging,ranged,bytes,cert).signerCertificateSha256,a.signerCertificateSha256);
 for(const invalid of ['',signature+'\n'+pem(other),signature.replace('signers: 1','signers: 2'),signature+'\n-----BEGIN CERTIFICATE-----',signature.replace(cert.toString('base64'),'A===')]){
  assert.throws(()=>apkEvidence(badging,invalid,bytes,cert));
 }
 assert.throws(()=>apkEvidence(badging.replace('.staging',''),signature,bytes,cert));
 assert.throws(()=>apkEvidence(badging,signature,bytes,other));
 assert.throws(()=>apkEvidence(badging,signature,bytes));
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
