'use strict';
// Production-target compilation ONLY in a disposable review checkout.
// Deliberately independent of the stage-only patcher CLI and publishers.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {apply,checkLock}=require('./patch-cloudflare-dependencies.cjs');
const {prepare}=require('./prepare-cloudflare-production-review.cjs');
const config=require('../cloudflare/public-build-config.json');
const template=fs.readFileSync(path.join(__dirname,'../cloudflare/worker-config.ts.template'),'utf8');
const marker="require('./scripts/release-proof.cjs').validateTarget(process.env);";
const guard="if(process.env.NEXT_PUBLIC_PKR_ENV!=='production'||process.env.NEXT_PUBLIC_API_URL!=='https://pkr-reloaded-worker.jeemit1.workers.dev'||process.env.VERCEL_ENV||process.env.PKR_CLOUDFLARE_BUILD||process.env.PKR_BRANDED_STAGE_BUILD)throw Error('Invalid production review build');";
function convert(source){
 assert.equal(source.split(marker).length,2,'Release guard drift');
 assert.equal(source.split('module.exports = {').length,2,'Next config drift');
 return source.replace(marker,guard).replace('module.exports = {','export default {');
}
function identity(){return {source:process.env.GITHUB_SHA,tree:process.env.PKR_SOURCE_TREE};}
if(process.argv[2]==='--self-test'){
 const src=marker+'\nmodule.exports = { x: 1 };';
 assert.equal(convert(src),guard+'\nexport default { x: 1 };');
 assert.throws(()=>convert('module.exports = {}'));
 assert.throws(()=>convert(src+marker));
 const run=new Function('process',guard);
 run({env:{NEXT_PUBLIC_PKR_ENV:'production',NEXT_PUBLIC_API_URL:config.targets.production.variables.NEXT_PUBLIC_API_URL}});
 for(const bad of [{NEXT_PUBLIC_PKR_ENV:'staging'},{NEXT_PUBLIC_API_URL:'https://api-staging.mypkr.app'},{VERCEL_ENV:'production'},{PKR_CLOUDFLARE_BUILD:'1'},{PKR_BRANDED_STAGE_BUILD:'1'}])
  assert.throws(()=>run({env:{...config.targets.production.variables,...bad}}));
 console.log('PASS production-only config conversion and target rejection');
}else{
 assert(process.cwd().includes('/pkr-production-review.'),'Disposable production review checkout required');
 assert.equal(process.env.CI,'true');
 const p=prepare(config,template,process.env,identity());
 for(const [key,value] of Object.entries(p.publicVariables))assert.equal(process.env[key],value,'Missing exact review variable '+key);
 if(process.argv[2]==='--verify-lock'){
  console.log(checkLock(JSON.parse(fs.readFileSync('package.json')),JSON.parse(fs.readFileSync('package-lock.json'))));
 }else{
  assert.equal(process.argv[2],'--prepare');
  assert(!fs.existsSync('node_modules'));
  fs.writeFileSync('package.json',JSON.stringify(apply(JSON.parse(fs.readFileSync('package.json'))),null,2)+'\n');
  fs.writeFileSync('next.config.mjs',convert(fs.readFileSync('next.config.js','utf8')),{flag:'wx'});
  fs.unlinkSync('next.config.js');
  for(const n of ['postcss','tailwind'])fs.renameSync(n+'.config.js',n+'.config.cjs');
  fs.copyFileSync('cloudflare/vite.config.ts.template','vite.config.ts',fs.constants.COPYFILE_EXCL);
  fs.writeFileSync('cloudflare.config.ts',p.workerConfig,{flag:'wx'});
 }
}
