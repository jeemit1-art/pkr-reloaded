import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {validateDraft,validateEvidence,pngDimensions,main} from '../scripts/check-store-submission.mjs';
const json=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url)));
const listing=json('store/listing.en-AU.json'),inventory=json('store/privacy-inventory.json'),app=json('app.json').expo;
const digest=b=>createHash('sha256').update(b).digest('hex');
const source='a'.repeat(40),build='b'.repeat(64);
const context={sourceSha:source,listing,listingSha256:'c'.repeat(64),privacyInventorySha256:'d'.repeat(64)};
test('real candidate metadata fits store fields and stays explicitly unapproved',()=>{
 const r=main(['--draft']);assert.equal(r.listingFormatValid,true);assert.equal(r.submissionApproved,false);
 assert.throws(()=>validateDraft({...listing,apple:{...listing.apple,subtitle:'a'.repeat(31)}},inventory,app));
 assert.throws(()=>validateDraft({...listing,google:{...listing.google,shortDescription:'a'.repeat(81)}},inventory,app));
 assert.throws(()=>validateDraft({...listing,apple:{...listing.apple,description:'Group organiser'}},inventory,app));
 assert.throws(()=>validateDraft({...listing,urls:{...listing.urls,privacy:'https://example.invalid'}},inventory,app));
 assert.throws(()=>validateDraft(listing,{...inventory,rows:inventory.rows.slice(1)},app));
 assert.throws(()=>validateDraft(listing,{...inventory,rows:inventory.rows.map(r=>({...r,appleAnswer:'No data collected'}))},app));
});
function chunk(type,data){
 const payload=Buffer.concat([Buffer.from(type),data]),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);
 let crc=0xffffffff;for(const byte of payload){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([head,payload,tail]);
}
function syntheticPNG(width,height,fill){
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(width,0);hdr.writeUInt32BE(height,4);hdr[8]=8;hdr[9]=2;
 const raw=Buffer.alloc(height*(1+width*3));
 for(let y=0;y<height;y++)raw.fill(fill,y*(1+width*3)+1,(y+1)*(1+width*3));
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
function fixture(){
 const e=json('store/review-evidence.template.json'),captures=new Map();
 Object.assign(e,{sourceSha:source,platform:'ios',channel:'testflight',applicationId:listing.stagingId,version:listing.appVersion,
  buildRef:'fictional-build',buildSha256:build,listingSha256:context.listingSha256,privacyInventorySha256:context.privacyInventorySha256,approvedTerritories:['AU'],ownerSubmissionApproval:true});
 for(const k of Object.keys(e.references))e.references[k]='fictional-review-'+k;
 for(const [i,screen] of ['group','schedule','cash_records','tournament','player','membership','privacy'].entries()){
  // Synthetic solid-colour PNGs exercise integrity checks, not visual acceptance.
  const bytes=syntheticPNG(320,400+i,i+1);
  const path=screen+'.png';captures.set(path,bytes);
  e.screenshots.push({sourceSha:source,applicationId:e.applicationId,buildSha256:build,platform:e.platform,fictionalData:true,captureType:'native_runtime',
   captureRef:'fictional-capture-'+i,deviceClass:i===0?'tablet':'phone',screen,path,sha256:digest(bytes),width:320,height:400+i});
 }
 return {e,read:p=>captures.get(p)};
}
test('private evidence is exact-source/platform/build bound and does not represent external approval',()=>{
 const {e,read}=fixture();
 const r=validateEvidence(e,context,read);assert.equal(r.nativeCaptureCount,7);assert.equal(r.submitted,false);assert.equal(r.externalApprovalIndependentlyVerified,false);
 for(const patch of [{sourceSha:'e'.repeat(40)},{platform:'android'},{channel:'production'},{ownerSubmissionApproval:false},
  {approvedTerritories:[]},{listingSha256:'e'.repeat(64)},{references:{...e.references,accountDeletion:null}},{buildSha256:'f'.repeat(64)}])
  assert.throws(()=>validateEvidence({...e,...patch},context,read));
 assert.throws(()=>validateEvidence(json('store/review-evidence.template.json'),context,read));
});
test('screenshots cannot substitute web artwork, stale build, mismatched dimensions or missing device coverage',()=>{
 const {e,read}=fixture();
 for(const patch of [{captureType:'web_mockup'},{buildSha256:'e'.repeat(64)},{fictionalData:false},{width:999},{sha256:'f'.repeat(64)},{deviceClass:'phone'}]){
  const shots=e.screenshots.map((s,i)=>i===0?{...s,...patch}:s);
  assert.throws(()=>validateEvidence({...e,screenshots:shots},context,read));
 }
 assert.throws(()=>validateEvidence({...e,screenshots:e.screenshots.slice(1)},context,read));
 assert.throws(()=>pngDimensions(Buffer.from('not a PNG')));
 const good=syntheticPNG(320,400,1);assert.throws(()=>pngDimensions(good.subarray(0,33)));
 const corrupt=Buffer.from(good);corrupt[45]^=1;assert.throws(()=>pngDimensions(corrupt));
});
