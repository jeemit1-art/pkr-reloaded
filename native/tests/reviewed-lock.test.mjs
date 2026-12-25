import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyReviewedLock,sha256} from '../scripts/verify-reviewed-lock.mjs';
const pkg={name:'pkr-native',version:'0.3.0',dependencies:{example:'1.0.0'},engines:{node:'>=22'}};
const specimen=()=>({name:pkg.name,version:pkg.version,lockfileVersion:3,packages:{'':{...pkg},'node_modules/example':{version:'1.0.0',resolved:'https://registry.npmjs.org/example/-/example-1.0.0.tgz',integrity:'sha512-c3ludGhldGlj'}}});
const bytes=lock=>Buffer.from(JSON.stringify(lock));
const review=b=>({schema:1,repository:'jeemit1-art/pkr-reloaded',sourceSha:'a'.repeat(40),lockBytes:b.length,lockSha256:sha256(b)});
test('only exact reviewed native lock with registry integrity and matching dependency groups is accepted',()=>{
 const b=bytes(specimen()),r=review(b);
 assert.equal(verifyReviewedLock(pkg,b,r).packageCount,1);
 assert.throws(()=>verifyReviewedLock(pkg,Buffer.concat([b,Buffer.from(' ')]),r),/reviewed bytes/);
 assert.throws(()=>verifyReviewedLock({...pkg,dependencies:{example:'2.0.0'}},b,r),/differs/);
 for(const patch of [{link:true},{resolved:'https://evil.invalid/example.tgz'},{resolved:'https://user@registry.npmjs.org/example.tgz'},{integrity:undefined}]){
  const s=specimen();Object.assign(s.packages['node_modules/example'],patch);const changed=bytes(s);
  assert.throws(()=>verifyReviewedLock(pkg,changed,review(changed)));
 }
});
