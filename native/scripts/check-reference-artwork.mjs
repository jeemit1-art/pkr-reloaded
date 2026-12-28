// Runs after npm ci/postinstall, not in the pre-install pure unit suite.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
for(const [name,w,h] of [['reference-wordmark.png',1110,385],['reference-table-art.png',1320,990],['reference-hero-background.png',1500,750]]){
 const b=readFileSync(new URL('../assets/'+name,import.meta.url));
 assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a',name);
 assert.equal(b.readUInt32BE(16),w,name);assert.equal(b.readUInt32BE(20),h,name);assert(b.length>1000,name);
}
console.log('PASS generated reference artwork dimensions and PNG signatures');
