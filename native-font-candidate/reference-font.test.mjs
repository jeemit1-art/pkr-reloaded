import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fontWeights,referenceFace,applyReferenceFonts} from '../src/reference-font-policy.ts';
test('exact reference face and fallback selection only changes non-game typography',()=>{
 const original={title:{fontSize:28,fontWeight:'700',color:'#fff'},copy:{fontSize:14},code:{fontSize:16,fontFamily:'monospace'},panel:{padding:12}};
 assert.equal(applyReferenceFonts(original,false),original);
 const next=applyReferenceFonts(original,true);
 assert.equal(next.title.fontFamily,'PKRReference740');assert.equal(next.title.fontWeight,'normal');assert.equal(next.copy.fontFamily,'PKRReference400');
 assert.equal(next.code,original.code);assert.equal(next.panel,original.panel);assert.equal(original.title.fontWeight,'700');
 assert.equal(referenceFace('bold'),'PKRReference700');assert.equal(referenceFace('600','buttonLabel'),'PKRReference650');assert.equal(referenceFace('700','statValue'),'PKRReference720');
});
test('generated native font assets match exact source and complete static-face manifest',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../assets/reference-fonts/manifest.json',import.meta.url),'utf8'));
 assert.equal(manifest.sourceGitBlob,'5a8d3e72ad7ffb62af3b146e1b1f54ab5813a212');assert.deepEqual(manifest.faces.map(f=>f.weight),[...fontWeights]);
 for(const f of manifest.faces){const bytes=readFileSync(new URL('../assets/reference-fonts/'+f.alias+'.ttf',import.meta.url));assert.equal(bytes.length,f.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),f.sha256);assert.equal(bytes.subarray(0,4).toString('hex'),'00010000');assert(f.glyphCoverage>100)}
 const theme=readFileSync(new URL('../src/theme.tsx',import.meta.url),'utf8'),app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 assert(theme.includes('referenceFontsReady&&isReferencePalette(palette)'));assert(app.includes('originalPresentation?styles(palette):applyReferenceFonts('));
});
