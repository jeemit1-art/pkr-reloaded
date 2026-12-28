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
test('reviewed native font manifest matches exact source and protected presentation scope',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../reference-fonts.review.json',import.meta.url),'utf8'));
 assert.equal(manifest.sourceGitBlob,'5a8d3e72ad7ffb62af3b146e1b1f54ab5813a212');assert.deepEqual(manifest.faces.map(f=>f.weight),[...fontWeights]);
 assert.equal(createHash('sha256').update(readFileSync(new URL('../reference-fonts.review.json',import.meta.url))).digest('hex'),'054addc6790ba2a19d6b71e3608681e327212b29814ebf6b72e239838bf2619f');
 assert.equal(createHash('sha256').update(readFileSync(new URL('../../frontend-clean/app/InterVariable.woff2',import.meta.url))).digest('hex'),manifest.sourceSha256);
 for(const f of manifest.faces){assert.equal(f.glyphCoverage,2852);assert.equal(f.alias,'PKRReference'+f.weight);assert(/^[a-f0-9]{64}$/.test(f.sha256))}
 const prep=readFileSync(new URL('../scripts/prepare-brand-assets.mjs',import.meta.url),'utf8');assert(prep.includes("await import('./prepare-reference-fonts.mjs')"));
 const theme=readFileSync(new URL('../src/theme.tsx',import.meta.url),'utf8'),app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
 assert(theme.includes('referenceFontsReady&&isReferencePalette(palette)'));assert(app.includes('originalPresentation?styles(palette):applyReferenceFonts('));
});
