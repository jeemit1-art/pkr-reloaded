/** Evidence for private engineering artifacts only; never store acceptance. */
import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyAt,sha256} from './verify-reviewed-lock.mjs';
const STAGING='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const ID='app.mypkr.mobile.staging';
const must=(v,m)=>{if(!v)throw Error(m);};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function baseEvidence(env,lock,kind){
 must(env.CI==='true'&&env.GITHUB_REPOSITORY==='jeemit1-art/pkr-reloaded'&&env.EXPO_PUBLIC_API_URL===STAGING,'Engineering build must use the isolated PKR staging environment');
 must(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')&&/^\d+$/.test(env.GITHUB_RUN_ID||'')&&/^\d+$/.test(env.GITHUB_RUN_ATTEMPT||''),'Missing exact CI build provenance');
 must(hash(lock.lockSha256),'Missing reviewed dependency evidence');
 must(['unsigned_js_bundles','disposable_android_apk','unsigned_ios_simulator'].includes(kind),'Unrecognised private build kind');
 const candidate=env.PKR_PR_HEAD_SHA||env.GITHUB_SHA;
 must(/^[a-f0-9]{40}$/.test(candidate),'Missing release candidate provenance');
 return {schema:1,kind,repository:env.GITHUB_REPOSITORY,sourceSha:env.GITHUB_SHA,releaseCandidateSha:candidate,workflowRunId:env.GITHUB_RUN_ID,workflowAttempt:env.GITHUB_RUN_ATTEMPT,
  environment:'staging',apiOrigin:STAGING,applicationId:ID,lockSha256:lock.lockSha256,storeSigned:false,physicalDeviceAccepted:false,commerciallyAccepted:false};
}
export function apkEvidence(badging,signature,bytes,expectedCertificate){
 const match=badging.match(/^package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/m);
 must(match&&match[1]===ID&&/^\d+$/.test(match[2])&&!!match[3],'APK package or version not verified');

 // apksigner verifies the APK before printing its signing certificates. New
 // build-tools versions may use SDK-range signer labels instead of "#1".
 // Match actual DER bytes to the newly generated staging key, never parse a
 // version-dependent human-readable fingerprint label or accept any signer.
 must(Buffer.isBuffer(expectedCertificate)&&expectedCertificate.length>0&&expectedCertificate.length<=65536,'Missing disposable signing certificate');
 must(typeof signature==='string'&&signature.length>0&&signature.length<=1024*1024,'Missing verified APK certificate output');
 const pem=[...signature.matchAll(/-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\r\n \t]+?)\s*-----END CERTIFICATE-----/g)];
 must(pem.length>0&&pem.length<=32,'Verified APK certificate PEM missing or ambiguous');
 const begins=(signature.match(/-----BEGIN CERTIFICATE-----/g)||[]).length;
 const ends=(signature.match(/-----END CERTIFICATE-----/g)||[]).length;
 must(begins===pem.length&&ends===pem.length,'Incomplete verified APK certificate output');
 const signers=[...signature.matchAll(/^\s*Number of signers:\s*(\d+)\s*$/gm)];
 must(signers.length<=1&&signers.every(s=>s[1]==='1'),'Expected one verified APK signer');
 const fingerprint=sha256(expectedCertificate);
 for(const match of pem){
  const encoded=match[1].replace(/\s+/g,'');
  const der=Buffer.from(encoded,'base64');
  must(der.length>0&&der.toString('base64')===encoded&&der.equals(expectedCertificate),'APK signer does not match disposable staging certificate');
 }
 must(Buffer.isBuffer(bytes)&&bytes.length>0,'APK artifact missing');
 return {file:'PKR-Test-staging.apk',sha256:sha256(bytes),bytes:bytes.length,versionCode:match[2],versionName:match[3],signerCertificateSha256:fingerprint,signing:'disposable_staging_only'};
}
export function simulatorEvidence(info,architectures,bytes){
 must(info?.CFBundleIdentifier===ID&&Array.isArray(info.CFBundleSupportedPlatforms)&&info.CFBundleSupportedPlatforms.length===1&&info.CFBundleSupportedPlatforms[0]==='iPhoneSimulator','Not an isolated iOS simulator app');
 must(typeof info.CFBundleShortVersionString==='string'&&typeof info.CFBundleVersion==='string','Missing iOS bundle version');
 const arch=architectures.trim().split(/\s+/);
 must(arch.length>0&&arch.every(a=>a==='arm64'||a==='x86_64'),'Unexpected simulator binary architecture');
 must(Buffer.isBuffer(bytes)&&bytes.length>0,'Simulator archive missing');
 return {file:'PKR-Test-iOS-simulator.zip',sha256:sha256(bytes),bytes:bytes.length,version:info.CFBundleShortVersionString,build:info.CFBundleVersion,architectures:arch,signing:'unsigned_simulator_only'};
}
function filesIn(root,current=root){
 const out=[];
 for(const entry of readdirSync(current,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const p=resolve(current,entry.name);
  must(!entry.isSymbolicLink(),'Unexpected symlink in exported bundle');
  if(entry.isDirectory())out.push(...filesIn(root,p));
  else if(entry.isFile())out.push({path:relative(root,p).replaceAll('\\','/'),sha256:sha256(readFileSync(p)),bytes:statSync(p).size});
  else throw Error('Unexpected export entry');
 }
 return out;
}
export function bundleEvidence(ios,android){
 const result={};
 for(const [platform,dir] of [['ios',ios],['android',android]]){
  const rows=filesIn(resolve(dir));
  must(rows.length>0&&rows.some(f=>f.bytes>0&&/\.(?:js|hbc|bundle)$/.test(f.path)),'Missing exported '+platform+' executable JavaScript bundle');
  result[platform]=rows;
 }
 return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const root=fileURLToPath(new URL('../',import.meta.url)),lock=verifyAt(root);
  const [mode,out,a,b,c,d]=process.argv.slice(2);
  const kind=mode==='apk'?'disposable_android_apk':mode==='bundles'?'unsigned_js_bundles':mode==='simulator'?'unsigned_ios_simulator':null;
  const base=baseEvidence(process.env,lock,kind);
  const proof=mode==='apk'?{artifact:apkEvidence(readFileSync(b,'utf8'),readFileSync(c,'utf8'),readFileSync(a),readFileSync(d))}:mode==='simulator'?{artifact:simulatorEvidence(JSON.parse(readFileSync(b,'utf8')),readFileSync(c,'utf8'),readFileSync(a))}:{bundles:bundleEvidence(a,b)};
  writeFileSync(out,JSON.stringify({...base,...proof},null,2)+'\n',{flag:'wx'});
  console.log('PASS private native artifact evidence; no physical device or commercial acceptance asserted');
 }catch(e){console.error('Native build evidence failed: '+e.message);process.exitCode=1;}
}
