'use strict';
// Compare actual locally served metadata image bytes with the corresponding
// approved public PNG, on either production build engine. Never contact live PKR.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {inspectPng,images}=require('./generate-brand-route-images.cjs');
const origin='http://127.0.0.1:3000';
const root=path.resolve(__dirname,'..');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function verifyBrandRoutes(){
 for(const [route,key] of [['/opengraph-image','og'],['/icon','icon'],['/apple-icon','apple']]){
  const info=images[key];
  const expected=fs.readFileSync(path.join(root,'public',info.file));
  inspectPng(expected,info.width,info.height);
  for(const url of [route,'/'+info.file]){
   const response=await fetch(origin+url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
   assert.equal(response.status,200,'Local brand image failed '+url);
   assert.match(response.headers.get('content-type')||'',/^image\/png(?:;|$)/i,'Wrong MIME type '+url);
   const actual=Buffer.from(await response.arrayBuffer());
   inspectPng(actual,info.width,info.height);
   assert.equal(sha(actual),sha(expected),'Brand image differs from build artwork '+url);
  }
 }
 console.log('PASS actual metadata image routes and public PNGs: exact approved bytes and dimensions');
}
if(require.main===module)verifyBrandRoutes().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={verifyBrandRoutes};
