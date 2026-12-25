'use strict';
// Source-controlled allowlist of genuinely public, browser-embedded variables.
// Never read or dump all of process.env. Do not put payment or auth secrets here.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {STAGING,PRODUCTION,BRANDED_STAGING,BRANDED_PRODUCTION,validateTarget}=require('./release-proof.cjs');
const keys=['NEXT_PUBLIC_API_URL','NEXT_PUBLIC_PKR_ENV','NEXT_PUBLIC_PKR_CLUB_PLANNING_V1','NEXT_PUBLIC_PKR_CLUB_EXTRAS_V1','NEXT_PUBLIC_PKR_FREE_FIRST_GAME_V1'];
const targets={staging:{api:STAGING,worker:'pkr-reloaded-frontend-staging',origin:'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev'},production:{api:PRODUCTION,worker:'pkr-reloaded-frontend',origin:'https://mypkr.app'}};
function validated(config,target){
 assert.equal(config?.schema,1);assert.equal(config.deploymentApproved,false,'This migration candidate must not approve deployment');
 assert.deepEqual(Object.keys(config.targets).sort(),['production','staging']);
 const expected=targets[target],entry=config.targets[target];assert(expected&&entry,'Unknown Cloudflare target');
 assert.equal(entry.worker,expected.worker);assert.equal(entry.origin,expected.origin);
 assert.deepEqual(Object.keys(entry.variables).sort(),[...keys].sort(),'Only reviewed public variables allowed');
 assert.equal(entry.variables.NEXT_PUBLIC_API_URL,expected.api);assert.equal(entry.variables.NEXT_PUBLIC_PKR_ENV,target);
 for(const key of keys.slice(2))assert(['0','1'].includes(entry.variables[key]),'Invalid public feature flag');
 return entry;
}
function stageEnvironment(config,env,branded=false){
 const entry=validated(config,'staging');
 assert(env.PKR_CLOUDFLARE_PRODUCTION_REVIEW===undefined,'Production review cannot enter a staging package');
 assert(!env.CLOUDFLARE_API_TOKEN&&!env.CLOUDFLARE_API_KEY&&!env.VERCEL_TOKEN&&!env.STRIPE_SECRET_KEY&&!env.JWT_SECRET&&!env.GOOGLE_CLIENT_SECRET,'Credential-free compatibility build required');
 const variables={...entry.variables,...(branded?{NEXT_PUBLIC_API_URL:BRANDED_STAGING}:{})};
 assert(env.PKR_BRANDED_STAGE_BUILD===undefined||(branded&&env.PKR_BRANDED_STAGE_BUILD==='1'),'Conflicting branded stage profile');
 for(const [key,value] of Object.entries(variables))if(env[key]!==undefined)assert.equal(env[key],value,'Conflicting public variable: '+key);
 assert(!env.VERCEL_ENV&&!env.VERCEL_GIT_COMMIT_SHA,'Vercel metadata is not valid in this Cloudflare build');
 return {...variables,PKR_CLOUDFLARE_BUILD:'1',...(branded?{PKR_BRANDED_STAGE_BUILD:'1'}:{}),NEXT_TELEMETRY_DISABLED:'1'};
}
const BRANDED_WORKER='pkr-reloaded-frontend-branded-staging';
const REVIEW_WORKER='pkr-reloaded-frontend-production-review-local';
function productionReviewEnvironment(config,env){
 const entry=validated(config,'production');
 for(const key of ['CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','CLOUDFLARE_API_EMAIL','VERCEL_TOKEN','STRIPE_SECRET_KEY','JWT_SECRET','GOOGLE_CLIENT_SECRET','PKR_STAGE_GOOGLE_CLIENT_SECRET','PKR_STAGE_JWT_SECRET','PKR_STAGE_CONTACT_KEY'])assert(!env[key],'Credential-free production review required');
 assert(!env.VERCEL_ENV&&!env.VERCEL_GIT_COMMIT_SHA&&env.PKR_BRANDED_STAGE_BUILD===undefined,'No staging/Vercel metadata in production review');
 assert(env.PKR_CLOUDFLARE_PRODUCTION_REVIEW===undefined||env.PKR_CLOUDFLARE_PRODUCTION_REVIEW==='1','Conflicting production review marker');
 const variables={...entry.variables,NEXT_PUBLIC_API_URL:BRANDED_PRODUCTION};
 for(const [key,value] of Object.entries(variables))if(env[key]!==undefined)assert.equal(env[key],value,'Conflicting public variable: '+key);
 const result={...variables,PKR_CLOUDFLARE_BUILD:'1',PKR_CLOUDFLARE_PRODUCTION_REVIEW:'1',NEXT_TELEMETRY_DISABLED:'1'};
 assert.equal(validateTarget(result).review_only,true);
 return result;
}
function renderProductionReviewWorker(template,config){
 const entry=validated(config,'production');
 const output=renderWorker(template,config,'production');
 assert.equal(output.split('name: "'+entry.worker+'"').length,2);
 return output.replace('name: "'+entry.worker+'"','name: "'+REVIEW_WORKER+'"');
}
function renderWorker(template,config,target,branded=false){
 assert(!branded||target==='staging','Branded Worker is staging-only');
 const entry=validated(config,target);
 assert.equal(template.split('__PKR_WORKER_NAME__').length,2,'Worker template name placeholder missing');
 const output=template.replace('__PKR_WORKER_NAME__',branded?BRANDED_WORKER:entry.worker);
 assert(!/bindings\.(?:secret|d1|kv|r2|service|queue|durableObject|images)\s*\(/i.test(output),'Unexpected private or additional paid resource');
 return output;
}
if(require.main===module){
 const root=path.resolve(__dirname,'..'),config=require('../cloudflare/public-build-config.json');
 const mode=process.argv[2];
 if(mode==='stage-env'||mode==='stage-branded-env'||mode==='production-review-env'){
  const vars=mode==='production-review-env'?productionReviewEnvironment(config,process.env):stageEnvironment(config,process.env,mode==='stage-branded-env');
  // These values are constrained to fixed URLs, identifiers and 0/1 flags;
  // the emitted file can be sourced by bash without evaluation of input.
  for(const [key,value] of Object.entries(vars)){
   assert(/^[A-Za-z0-9_:/.-]+$/.test(value));console.log('export '+key+'='+value);
  }
 }else if(mode==='stage-config'||mode==='production-review-config'){
  const template=fs.readFileSync(path.join(root,'cloudflare/worker-config.ts.template'),'utf8');
  const review=mode==='production-review-config';
  assert.equal(review,process.env.PKR_CLOUDFLARE_PRODUCTION_REVIEW==='1','Cannot mix review and staging Worker configuration');
  if(review)productionReviewEnvironment(config,process.env);
  const content=review?renderProductionReviewWorker(template,config):renderWorker(template,config,'staging',process.env.PKR_BRANDED_STAGE_BUILD==='1');
  fs.writeFileSync(path.join(root,'cloudflare.config.ts'),content);
 }else throw Error('Only isolated staging or local-only production review configuration is enabled');
}
module.exports={validated,stageEnvironment,renderWorker,targets,BRANDED_WORKER,productionReviewEnvironment,renderProductionReviewWorker,REVIEW_WORKER};
