'use strict';
// Build-only, deterministic embedding of the same PNGs served under public/.
// These are approved, public artwork, never request data or credentials.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const images={
 og:{file:'og-image.png',width:1200,height:630},
 icon:{file:'icon-512.png',width:512,height:512},
 apple:{file:'apple-touch-icon.png',width:180,height:180},
};
function inspectPng(buffer,width,height){
 assert(buffer.length>1000&&buffer.length<2*1024*1024,'Unexpected approved brand PNG length');
 assert(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'Expected PNG signature');
 assert.equal(buffer.readUInt32BE(8),13);assert.equal(buffer.toString('ascii',12,16),'IHDR');
 assert.equal(buffer.readUInt32BE(16),width);assert.equal(buffer.readUInt32BE(20),height);
}
function generate(root){
 const records={};
 for(const [key,info] of Object.entries(images)){
  const buffer=fs.readFileSync(path.join(root,'public',info.file));
  inspectPng(buffer,info.width,info.height);
  records[key]={base64:buffer.toString('base64'),sha256:crypto.createHash('sha256').update(buffer).digest('hex')};
 }
 const target=path.join(root,'src/lib/brand-route-images.generated.json');
 const data=JSON.stringify(records)+'\n';
 if(!fs.existsSync(target)||fs.readFileSync(target,'utf8')!==data)fs.writeFileSync(target,data);
 return records;
}
if(require.main===module){
 generate(path.resolve(__dirname,'..'));
 console.log('Prepared three exact approved brand PNGs for portable metadata routes');
}
module.exports={generate,inspectPng,images};
