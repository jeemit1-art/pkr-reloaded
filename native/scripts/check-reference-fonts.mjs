// Verify deterministic generated font files against the successful candidate.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function checkReferenceFonts(){
 const expected=readFileSync(new URL('../reference-fonts.review.json',import.meta.url));
 assert.equal(hash(expected),'054addc6790ba2a19d6b71e3608681e327212b29814ebf6b72e239838bf2619f','Reviewed font manifest differs from candidate');
 const manifest=JSON.parse(expected.toString('utf8'));
 assert.equal(hash(readFileSync(new URL('../../frontend-clean/app/InterVariable.woff2',import.meta.url))),manifest.sourceSha256,'Original web reference font differs');
 assert.deepEqual(JSON.parse(readFileSync(new URL('../assets/reference-fonts/manifest.json',import.meta.url),'utf8')),manifest);
 for(const face of manifest.faces){
  const data=readFileSync(new URL('../assets/reference-fonts/'+face.alias+'.ttf',import.meta.url));
  assert.equal(data.length,face.bytes,face.alias);assert.equal(hash(data),face.sha256,face.alias);
  assert.equal(data.subarray(0,4).toString('hex'),'00010000',face.alias);
 }
 return manifest.faces.length;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log('PASS '+checkReferenceFonts()+' exact reviewed native font faces');
