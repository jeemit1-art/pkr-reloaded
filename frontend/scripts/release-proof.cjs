'use strict';
// Public, non-secret provenance. Separate from the installed-app content hash.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const STAGING='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const PRODUCTION='https://pkr-reloaded-worker.jeemit1.workers.dev';
const BRANDED_STAGING='https://api-staging.mypkr.app';
const SHA=/^[a-f0-9]{40}$/;
function validateTarget(env){
  const vercel=env.VERCEL_ENV||'';
  const label=env.NEXT_PUBLIC_PKR_ENV||'';
  const api=env.NEXT_PUBLIC_API_URL||'';
  // A production-target candidate is built in an isolated, credential-free
  // CI archive. This identifies a target, not an authorisation to publish.
  if(env.PKR_PRODUCTION_CANDIDATE!==undefined){
    if(env.PKR_PRODUCTION_CANDIDATE!=='1'||env.PKR_PRODUCTION_REHEARSAL!==undefined||env.PKR_CLOUDFLARE_BUILD!=='1'||env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!=='1'||env.NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW!=='1'||env.PKR_BRANDED_STAGE_BUILD!==undefined||vercel||label!=='production'||api!==PRODUCTION||env.CI!=='true'||env.GITHUB_REPOSITORY!=='jeemit1-art/pkr-reloaded'||!SHA.test(env.GITHUB_SHA||'')||['CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','VERCEL_TOKEN','STRIPE_SECRET_KEY','JWT_SECRET','GOOGLE_CLIENT_SECRET'].some(k=>env[k]))throw Error('Invalid isolated production candidate.');
    return {environment:'production',api_origin:PRODUCTION};
  }
  // Production compatibility rehearsal is not a publishable release proof.
  if(env.PKR_PRODUCTION_REHEARSAL!==undefined){
    if(env.PKR_PRODUCTION_REHEARSAL!=='1'||env.PKR_CLOUDFLARE_BUILD!=='1'||env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!=='1'||env.PKR_BRANDED_STAGE_BUILD||vercel||label!=='production'||api!==PRODUCTION||env.CI!=='true')throw Error('Invalid credential-free production workspace rehearsal.');
    return {environment:'production-rehearsal',api_origin:PRODUCTION};
  }
  if(env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE!==undefined)throw Error('Production workspace build is held outside the approved rehearsal.');
  // A branded compatibility build is intentionally non-publishable by the
  // existing legacy staging package validators. No production enablement.
  if(env.PKR_BRANDED_STAGE_BUILD!==undefined&&env.PKR_BRANDED_STAGE_BUILD!=='1')throw Error('Invalid branded staging marker.');
  if(env.PKR_BRANDED_STAGE_BUILD==='1'){
    if(env.PKR_CLOUDFLARE_BUILD!=='1'||vercel||label!=='staging'||api!==BRANDED_STAGING)
      throw Error('Branded PKR builds require the exact isolated Cloudflare staging origin.');
    return {environment:'staging',api_origin:BRANDED_STAGING};
  }
  if(env.PKR_CLOUDFLARE_BUILD==='1'){
    if(vercel||label!=='staging'||api!==STAGING)throw Error('Cloudflare migration builds are staging-only until separately accepted.');
    return {environment:'staging',api_origin:STAGING};
  }
  if(vercel==='preview'||label==='staging'){
    if(vercel==='production'||label!=='staging'||api!==STAGING)
      throw Error('PKR staging requires the exact isolated Worker and staging environment.');
    return {environment:'staging',api_origin:STAGING};
  }
  if(vercel==='production'||label==='production'){
    if(vercel==='preview'||(label&&label!=='production')||api!==PRODUCTION)
      throw Error('PKR production requires the exact production Worker.');
    return {environment:'production',api_origin:PRODUCTION};
  }
  if(vercel&&vercel!=='development')throw Error('Unsupported hosted PKR environment.');
  if(label)throw Error('Unknown PKR environment label.');
  return {environment:'local',api_origin:null};
}
function createProof(env,gitHead){
  const target=validateTarget(env);
  const candidates=[env.VERCEL_GIT_COMMIT_SHA,env.GITHUB_SHA].filter(Boolean);
  if(candidates.some(value=>!SHA.test(value)))throw Error('Invalid release source SHA.');
  if(new Set(candidates).size>1)throw Error('Conflicting release source metadata.');
  const head=gitHead();
  if(head&&!SHA.test(head))throw Error('Invalid checkout SHA.');
  if(head&&candidates.length&&head!==candidates[0])throw Error('Release metadata differs from checked-out source.');
  const commit=candidates[0]||head||null;
  if(target.environment!=='local'&&!commit)throw Error('Hosted PKR release must identify its exact source.');
  return {schema:1,commit,...target};
}
function generate(root,env=process.env){
  const proof=createProof(env,()=>{
    try{return execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}
    catch{return null;}
  });
  const file=path.join(root,'public','release-proof.json');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(proof,null,2)+'\n');
  console.log('Prepared PKR '+proof.environment+' release proof: '+(proof.commit||'local').slice(0,12));
  return proof;
}
if(require.main===module)generate(path.resolve(__dirname,'..'));
module.exports={validateTarget,createProof,generate,STAGING,PRODUCTION,BRANDED_STAGING};
