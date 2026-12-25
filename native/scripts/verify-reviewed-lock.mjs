import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
function require(ok,message){if(!ok)throw Error(message);}
const sorted=o=>JSON.stringify(Object.entries(o||{}).sort(([a],[b])=>a.localeCompare(b)));
export function verifyReviewedLock(pkg,lockBytes,review){
 require(review?.schema===1&&review.repository==='jeemit1-art/pkr-reloaded'&&/^[a-f0-9]{40}$/.test(review.sourceSha),'Unrecognised reviewed native lock manifest');
 require(Buffer.isBuffer(lockBytes)&&lockBytes.length===review.lockBytes&&sha256(lockBytes)===review.lockSha256,'Native dependency lock does not match reviewed bytes');
 const lock=JSON.parse(lockBytes.toString('utf8')),root=lock.packages?.[''];
 require(lock.lockfileVersion===3&&lock.name===pkg.name&&lock.version===pkg.version&&root?.name===pkg.name&&root.version===pkg.version,'Native package identity differs from reviewed lock');
 for(const group of ['dependencies','devDependencies','optionalDependencies','peerDependencies','engines']){
  require(sorted(pkg[group])===sorted(root[group]),'Native package '+group+' differs from reviewed lock');
 }
 require(Object.keys(lock.packages).length>1,'Empty native dependency graph');
 for(const [name,entry] of Object.entries(lock.packages)){
  if(!name)continue;
  require(name.startsWith('node_modules/')&&entry&&typeof entry.version==='string'&&entry.link!==true,'Unexpected native dependency link or path');
  let url;try{url=new URL(entry.resolved)}catch{throw Error('Native dependency has no reviewed registry URL');}
  require(url.protocol==='https:'&&url.hostname==='registry.npmjs.org'&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash,'Native dependency uses an unreviewed registry');
  require(typeof entry.integrity==='string'&&/^(?:sha512|sha256|sha1)-[A-Za-z0-9+/]+={0,2}$/.test(entry.integrity),'Native dependency missing package integrity');
 }
 return {lockSha256:review.lockSha256,packageCount:Object.keys(lock.packages).length-1,sourceSha:review.sourceSha};
}
export function verifyAt(root){
 const json=name=>JSON.parse(readFileSync(resolve(root,name),'utf8'));
 return verifyReviewedLock(json('package.json'),readFileSync(resolve(root,'package-lock.json')),json('package-lock.review.json'));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const proof=verifyAt(fileURLToPath(new URL('../',import.meta.url)));console.log('PASS reviewed native lock '+proof.lockSha256+' ('+proof.packageCount+' packages)');}
 catch(e){console.error('Native lock verification failed: '+e.message);process.exitCode=1;}
}
