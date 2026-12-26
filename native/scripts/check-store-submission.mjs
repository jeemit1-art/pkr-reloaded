// Read-only review-pack validation. This cannot verify the authenticity of
// operator/platform decisions and never signs, uploads, submits or publishes.
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const must=(v,m)=>{if(!v)throw Error(m);};
const sha=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const reference=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{5,159}$/.test(v);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const text=(v,n,min=1)=>typeof v==='string'&&v.trim()===v&&v.length>=min&&Array.from(v).length<=n;
const requiredRefs=['classification','billing','legal','privacyForms','privacyPolicy','accountDeletion','reviewerAccess',
 'deviceAcceptance','ageRating','exportCompliance','screenshotSpecs','operatorIdentity','storeSigning','publicLinks'];
const privacyIds=['identity','contacts','group_records','game_financial_records','subscription_records','device_credentials','notification_data','offline_storage','support_and_logs'];
const screens=['group','schedule','cash_records','tournament','player','membership','privacy'];
const expectedUrls={support:'https://mypkr.app/support',privacy:'https://mypkr.app/privacy',deletion:'https://mypkr.app/account/deletion',terms:'https://mypkr.app/terms',responsibleUse:'https://mypkr.app/responsible-use'};

export function validateDraft(listing,inventory,app){
 must(listing?.schema===1&&listing.status==='draft_not_approved'&&listing.locale==='en-AU','Expected unapproved Australian English listing draft');
 must(listing.appVersion===app.version&&listing.productionId===app.ios?.bundleIdentifier&&listing.productionId===app.android?.package&&listing.stagingId==='app.mypkr.mobile.staging','Listing identity does not match app configuration');
 const a=listing.apple,g=listing.google;
 must(text(a?.name,30,2)&&text(a.subtitle,30)&&text(a.promotionalText,170)&&text(a.description,4000)&&text(a.keywords,100)&&Buffer.byteLength(a.keywords,'utf8')<=100&&a.keywords.split(',').every(k=>k.trim().length>2),'Apple metadata length or format invalid');
 must(text(g?.name,30)&&text(g.shortDescription,80)&&text(g.fullDescription,4000),'Google metadata length or format invalid');
 must(a.releaseMethod==='manual'&&g.releaseMethod==='managed_publishing_review_required','No automatic publication authorised');
 for(const [key,value] of Object.entries(expectedUrls))must(listing.urls?.[key]===value,'Unexpected public '+key+' URL');
 for(const d of [a.description,g.fullDescription])for(const detail of ['buy-ins','cash-outs','settlement','browser','does not host online poker','does not currently provide native purchases'])
  must(d.includes(detail),'Material listing disclosure missing: '+detail);
 must(Array.isArray(listing.unresolved)&&listing.unresolved.length>0,'Draft must record unresolved review items');
 must(inventory?.schema===1&&inventory.status==='draft_not_submittable'&&Array.isArray(inventory.rows),'Expected draft privacy inventory');
 const ids=inventory.rows.map(r=>r.id);
 must(ids.length===privacyIds.length&&new Set(ids).size===ids.length&&privacyIds.every(id=>ids.includes(id)),'Incomplete privacy data inventory');
 for(const row of inventory.rows)must(text(row.data,1000)&&text(row.source,1000)&&text(row.purpose,1000)&&text(row.review,1500)&&
  row.appleAnswer===null&&row.googleAnswer===null&&row.retention===null&&row.providerSharing===null&&row.status==='review_required','Privacy inventory must not claim unverified form answers');
 return {listingFormatValid:true,privacyInventoryCompleteForReview:true,privacyFormsApproved:false,submissionApproved:false};
}

function pngCRC(bytes){
 let crc=0xffffffff;
 for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
export function pngDimensions(bytes){
 must(Buffer.isBuffer(bytes)&&bytes.length>=33&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.readUInt32BE(8)===13&&bytes.toString('ascii',12,16)==='IHDR','Expected a native PNG capture');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 must(width>=320&&height>=320&&width<=10000&&height<=10000,'Implausible screenshot dimensions');
 // Validate bounded PNG chunk structure and checksums. A header-only file
 // or altered capture cannot stand in for a real image. This is not a
 // pixel-content or platform screenshot-specification audit.
 let offset=8,hasImage=false,ended=false,count=0;
 while(offset<bytes.length){
  must(++count<=100000&&bytes.length-offset>=12,'Truncated PNG chunk');
  const n=bytes.readUInt32BE(offset),end=offset+12+n;
  must(end<=bytes.length,'Truncated PNG payload');
  const type=bytes.toString('ascii',offset+4,offset+8);
  must(pngCRC(bytes.subarray(offset+4,end-4))===bytes.readUInt32BE(end-4),'Invalid PNG checksum');
  if(type==='IDAT'&&n>0)hasImage=true;
  if(type==='IEND'){must(n===0&&end===bytes.length&&hasImage,'Invalid PNG end or missing image data');ended=true;break;}
  offset=end;
 }
 must(ended,'PNG image is incomplete');
 return {width,height};
}
function screenshotBytes(directory,path){
 must(typeof path==='string'&&/^[A-Za-z0-9][A-Za-z0-9_./-]{0,179}\.png$/.test(path)&&!path.split('/').some(p=>p==='..'||p==='.'||!p),'Invalid private screenshot path');
 const root=realpathSync(directory),file=realpathSync(resolve(root,path));
 must(file.startsWith(root+sep)&&extname(file)==='.png'&&statSync(file).isFile()&&statSync(file).size<=30*1024*1024,'Screenshot must be a bounded local PNG inside private evidence directory');
 return readFileSync(file);
}
export function validateEvidence(evidence,context,readCapture){
 const e=evidence,c=context;
 must(e?.schema===1&&sha(c.sourceSha)&&e.sourceSha===c.sourceSha,'Review evidence must cover exact source');
 must(['ios','android'].includes(e.platform)&&['testflight','playtest','production'].includes(e.channel)&&
  (e.channel==='production'||(e.channel==='testflight'?e.platform==='ios':e.platform==='android')),'Invalid platform/channel evidence');
 must(e.applicationId===(e.channel==='production'?c.listing.productionId:c.listing.stagingId)&&e.version===c.listing.appVersion,'Review build identity/version mismatch');
 must(reference(e.buildRef)&&hash(e.buildSha256),'Exact signed build evidence required');
 must(e.listingSha256===c.listingSha256&&e.privacyInventorySha256===c.privacyInventorySha256,'Metadata or privacy inventory changed after review');
 must(Array.isArray(e.approvedTerritories)&&e.approvedTerritories.length>0&&new Set(e.approvedTerritories).size===e.approvedTerritories.length&&e.approvedTerritories.every(t=>typeof t==='string'&&/^[A-Z]{2}$/.test(t)),'Approved distribution territory evidence required');
 for(const key of requiredRefs)must(reference(e.references?.[key]),'Missing independent review evidence: '+key);
 must(e.ownerSubmissionApproval===true,'Explicit owner submission approval required');
 must(Array.isArray(e.screenshots)&&e.screenshots.length>=screens.length&&e.screenshots.length<=30,'Native capture evidence incomplete');
 const captures=new Set(),covered=new Set(),categories=new Set(),digests=new Set();
 for(const s of e.screenshots){
  must(s?.sourceSha===e.sourceSha&&s.applicationId===e.applicationId&&s.buildSha256===e.buildSha256&&s.platform===e.platform&&s.fictionalData===true&&s.captureType==='native_runtime'&&reference(s.captureRef),'Native capture must use exact reviewed build and fictional data');
  must(['phone','tablet'].includes(s.deviceClass)&&screens.includes(s.screen)&&hash(s.sha256)&&!captures.has(s.path)&&!digests.has(s.sha256),'Duplicate or unrecognised native capture');
  const bytes=readCapture(s.path);
  must(digest(bytes)===s.sha256,'Native capture digest differs');
  const dimensions=pngDimensions(bytes);
  must(dimensions.width===s.width&&dimensions.height===s.height,'Native capture dimensions differ');
  captures.add(s.path);digests.add(s.sha256);covered.add(s.screen);categories.add(s.deviceClass);
 }
 must(screens.every(s=>covered.has(s))&&categories.has('phone')&&categories.has('tablet'),'Required phone/tablet screen coverage incomplete');
 // References and capture metadata are attestations. An operator must still
 // check actual screenshot content, console size rules and the signed binary.
 return {metadataAndEvidenceFormatValid:true,sourceSha:e.sourceSha,platform:e.platform,channel:e.channel,
  nativeCaptureCount:e.screenshots.length,externalApprovalIndependentlyVerified:false,submitted:false,published:false};
}

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function main(args=process.argv.slice(2)){
 const listingBytes=readFileSync(resolve(root,'store/listing.en-AU.json')),privacyBytes=readFileSync(resolve(root,'store/privacy-inventory.json'));
 const listing=JSON.parse(listingBytes),inventory=JSON.parse(privacyBytes),app=JSON.parse(readFileSync(resolve(root,'app.json'))).expo;
 const draft=validateDraft(listing,inventory,app);
 if(!args.length||args[0]==='--draft'){
  must(args.length<=1,'Unexpected draft arguments');
  return {...draft,listingSha256:digest(listingBytes),privacyInventorySha256:digest(privacyBytes),outstanding:listing.unresolved};
 }
 must(args.length===2&&args[0]==='--evidence','Usage: --draft or --evidence /private/path/review.json');
 const privateFile=realpathSync(args[1]),e=JSON.parse(readFileSync(privateFile,'utf8'));
 // No dirty tracked source and no caller-supplied source override.
 const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 const sourceSha=git('rev-parse','HEAD');
 must(!git('status','--porcelain','--untracked-files=no'),'Tracked source changed after review');
 return validateEvidence(e,{sourceSha,listing,listingSha256:digest(listingBytes),privacyInventorySha256:digest(privacyBytes)},p=>screenshotBytes(dirname(privateFile),p));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(main(),null,2));}
 catch(e){console.error('PKR store evidence check failed: '+(e instanceof Error?e.message:'Unknown error'));process.exitCode=1;}
}
