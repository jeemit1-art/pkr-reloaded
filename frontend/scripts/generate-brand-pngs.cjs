'use strict';
// Produce current Power Play icons while retaining legacy versioned assets for older installations.
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const root=path.resolve(__dirname,'../public');
const jobs=[
 // Keep the previous versioned assets for existing installs and notification push payloads.
 ['brand/pkr-option-c-icon-v1.svg','brand/pkr-option-c-icon-v1-192.png',192,192],
 ['brand/pkr-option-c-icon-v1.svg','brand/pkr-option-c-icon-v1-180.png',180,180],
 ['brand/pkr-option-c-icon-v1.svg','brand/pkr-option-c-icon-v1-512.png',512,512],
 ['brand/pkr-option-c-icon-v1.svg','brand/pkr-option-c-icon-v1-1024.png',1024,1024],
 ['brand/pkr-option-c-maskable-v1.svg','brand/pkr-option-c-maskable-v1-512.png',512,512],
 ['brand/pkr-option-c-icon-v2.svg','brand/pkr-option-c-icon-v2-192.png',192,192],
 ['brand/pkr-option-c-icon-v2.svg','brand/pkr-option-c-icon-v2-180.png',180,180],
 ['brand/pkr-option-c-icon-v2.svg','brand/pkr-option-c-icon-v2-512.png',512,512],
 ['brand/pkr-option-c-icon-v2.svg','brand/pkr-option-c-icon-v2-1024.png',1024,1024],
 ['brand/pkr-option-c-maskable-v2.svg','brand/pkr-option-c-maskable-v2-512.png',512,512],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-192.png',192,192],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-180.png',180,180],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-512.png',512,512],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-1024.png',1024,1024],
 ['brand/pkr-wordmark-maskable-v4.svg','brand/pkr-powerplay-maskable-v3-512.png',512,512],
 // Fresh URLs prompt installed browsers to review the approved logo update.
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-r2-192.png',192,192],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-r2-180.png',180,180],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v3-r2-512.png',512,512],
 ['brand/pkr-wordmark-maskable-v4.svg','brand/pkr-powerplay-maskable-v3-r2-512.png',512,512],
 // Current installed artwork is the complete owner-supplied PKR wordmark.
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v4-192.png',192,192],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v4-180.png',180,180],
 ['brand/pkr-wordmark-icon-v4.svg','brand/pkr-powerplay-icon-v4-512.png',512,512],
 ['brand/pkr-wordmark-maskable-v4.svg','brand/pkr-powerplay-maskable-v4-512.png',512,512],
 ['brand/pkr-notification-badge-v1.svg','brand/pkr-notification-badge-v1.png',96,96],
 ['brand/pkr-wordmark-icon-v4.svg','icon-192.png',192,192],
 ['brand/pkr-wordmark-icon-v4.svg','icon-512.png',512,512],
 ['brand/pkr-wordmark-icon-v4.svg','apple-touch-icon.png',180,180],
 ['brand/pkr-night-cover.svg','og-image.png',1200,630],
];
(async()=>{
 for(const [src,dst,w,h] of jobs){
  const buffer=await sharp(path.join(root,src),{density:288}).resize(w,h,{fit:'fill'}).png({compressionLevel:9}).toBuffer();
  const target=path.join(root,dst);
  if(!fs.existsSync(target)||!fs.readFileSync(target).equals(buffer))fs.writeFileSync(target,buffer);
 }
 require('./generate-brand-route-images.cjs').generate(path.resolve(__dirname,'..'));
 console.log('PKR Power Play: generated '+jobs.length+' PNGs from approved SVG masters and prepared portable metadata images');
})().catch(error=>{console.error(error);process.exitCode=1;});
