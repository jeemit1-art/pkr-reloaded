// Generate reproducible candidate evidence; never replace the committed
// reviewed lock or fabricate a review attestation. Logs contain registry
// metadata only, not credentials or user data.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {verifyReviewedLock,sha256} from '../native/scripts/verify-reviewed-lock.mjs';
const root=process.cwd(),native=resolve(root,'native'),out=process.env.RUNNER_TEMP+'/pkr-picker-candidate';
const path=resolve(native,'package-lock.json'),pkgPath=resolve(native,'package.json');
const baseBytes=execFileSync('git',['show','HEAD:native/package-lock.json']),base=JSON.parse(baseBytes),nextBytes=readFileSync(path),next=JSON.parse(nextBytes),pkgBytes=readFileSync(pkgPath),pkg=JSON.parse(pkgBytes);
const review={schema:1,repository:'jeemit1-art/pkr-reloaded',sourceSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),lockBytes:nextBytes.length,lockSha256:sha256(nextBytes)};
const checked=verifyReviewedLock(pkg,nextBytes,review);
const changed={},removed=[];
for(const [k,v] of Object.entries(next.packages))if(JSON.stringify(v)!==JSON.stringify(base.packages[k]))changed[k]=v;
for(const k of Object.keys(base.packages))if(!(k in next.packages))removed.push(k);
const {packages,...top}=next;
const delta={baseSha256:sha256(baseBytes),candidateSha256:review.lockSha256,lockBytes:review.lockBytes,sourceSha:review.sourceSha,packageJson:pkgBytes.toString('utf8'),top,packageOrder:Object.keys(packages),changed,removed};
const reconstructed=JSON.stringify({...top,packages:Object.fromEntries(delta.packageOrder.map(k=>[k,changed[k]??base.packages[k]]))},null,2)+'\n';
if(reconstructed!==nextBytes.toString('utf8'))throw Error('Candidate lock reconstruction is not byte exact.');
mkdirSync(out,{recursive:true});writeFileSync(out+'/package-lock.json',nextBytes);writeFileSync(out+'/package.json',pkgBytes);writeFileSync(out+'/lock-delta.json',JSON.stringify(delta,null,2)+'\n');writeFileSync(out+'/candidate-evidence.json',JSON.stringify({...checked,sourceSha:review.sourceSha,lockBytes:review.lockBytes,baseLockSha256:delta.baseSha256,changedCount:Object.keys(changed).length,removedCount:removed.length,reviewStatus:'candidate-not-approved'},null,2)+'\n');
const b64=Buffer.from(JSON.stringify(delta)).toString('base64'),parts=b64.match(/.{1,3000}/g);
console.log('PKR_PICKER_CANDIDATE_PARTS '+parts.length+' SHA256 '+createHash('sha256').update(Buffer.from(JSON.stringify(delta))).digest('hex'));
for(let i=0;i<parts.length;i++)console.log('PKR_PICKER_DELTA '+(i+1)+'/'+parts.length+' '+parts[i]);
console.log('Candidate lock validated structurally only; independent review required before committing it.');
