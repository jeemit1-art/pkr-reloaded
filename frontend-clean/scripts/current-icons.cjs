'use strict';
// Render the already approved shared logo using Next's reviewed sharp
// dependency. Do not create another brand design or alter PWA identity.
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),brand=path.resolve(root,'../frontend/public/brand'),dest=path.join(root,'public');
const jobs=[
 ['pkr-wordmark-icon-v4.svg',192,['pkr-icon-192.png','pkr-icon-v3-r2-192.png','pkr-icon-v4-192.png']],
 ['pkr-wordmark-icon-v4.svg',512,['pkr-icon-512.png','pkr-icon-v3-r2-512.png','pkr-icon-v4-512.png']],
 ['pkr-wordmark-icon-v4.svg',180,['pkr-apple-touch.png','pkr-apple-touch-v3-r2.png','pkr-apple-touch-v4.png']],
 ['pkr-wordmark-maskable-v4.svg',512,['pkr-maskable-v3-r2-512.png','pkr-maskable-v4-512.png']],
];
(async()=>{
 for(const [master,size,files] of jobs){
  const bytes=await sharp(path.join(brand,master),{density:288}).resize(size,size,{fit:'fill'}).png({compressionLevel:9}).toBuffer();
  assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
  for(const name of files)fs.writeFileSync(path.join(dest,name),bytes);
 }
 console.log('PASS approved Power Play standalone icon, home-screen icon, maskable icon and legacy aliases');
})().catch(e=>{console.error(e);process.exitCode=1});
