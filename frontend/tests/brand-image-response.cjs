'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript');
const {generate,inspectPng,images}=require('../scripts/generate-brand-route-images.cjs');
const root=path.resolve(__dirname,'..');
const expected=generate(root);
const read=relative=>fs.readFileSync(path.join(root,relative),'utf8');
const compile=(relative,load)=>{
 const src=read(relative);
 const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const exports={};new Function('exports','require',js)(exports,load);return exports;
};
const helpers=compile('src/lib/brand-image-response.ts',name=>{
 assert.equal(name,'./brand-route-images.generated.json');return expected;
});
(async()=>{
 for(const [route,key] of [['opengraph-image','og'],['icon','icon'],['apple-icon','apple']]){
  const info=images[key];
  const code=read('src/app/'+route+'.tsx');
  assert(!/next\/og|node:fs|node:path|\bfetch\s*\(/.test(code),'No runtime image rendering or network in '+route);
  const mod=compile('src/app/'+route+'.tsx',name=>{
   assert.equal(name,'../lib/brand-image-response');return helpers;
  });
  assert.deepEqual(mod.size,{width:info.width,height:info.height});
  assert.equal(mod.contentType,'image/png');
  const response=await mod.default();
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await response.arrayBuffer());
  inspectPng(bytes,info.width,info.height);
  assert(bytes.equals(fs.readFileSync(path.join(root,'public',info.file))));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),expected[key].sha256);
  const corrupt=Buffer.from(bytes);corrupt[0]=0;assert.throws(()=>inspectPng(corrupt,info.width,info.height));
  assert.throws(()=>inspectPng(bytes,info.width+1,info.height));
 }
 assert.deepEqual(generate(root),expected,'Unchanged artwork produces identical embedded bytes');
 console.log('PASS exact approved PNG metadata responses, dimensions, deterministic generation and no runtime rendering');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
