import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {brand,palettes,validAppearance,resolveAppearance} from '../src/theme-tokens.ts';
const read=(p)=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const luminance=(hex)=>{
 const s=hex.replace('#','');const c=[0,2,4].map(i=>parseInt(s.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*c[0]+.7152*c[1]+.0722*c[2];
};
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
test('official final palette and mode defaults match current web identity',()=>{
 assert.deepEqual(brand,{midnight:'#101416',citron:'#B9EBCE',paper:'#F5F5EF',slate:'#14382F',panel:'#1A2224',border:'#303C3E'});
 assert.equal(resolveAppearance('dark','light'),'dark');assert.equal(resolveAppearance('light','dark'),'light');
 assert.equal(resolveAppearance('system','dark'),'dark');assert.equal(resolveAppearance('system','light'),'light');
 assert.equal(validAppearance('sepia'),false);
});
test('native text and money colours retain readable contrast in both modes',()=>{
 for(const p of Object.values(palettes)){
  for(const [a,b] of [[p.ink,p.paper],[p.muted,p.paper],[p.ink,p.bg],[p.ink,p.field],[p.muted,p.field],[p.accentText,p.accent],[p.accentOnSurface,p.paper],[p.chromeMuted,p.chrome],[p.selectedInk,p.selected],[p.positive,p.paper],[p.negative,p.paper],[p.link,p.paper]])assert.ok(contrast(a,b)>=4.5,a+' on '+b+' = '+contrast(a,b));
  assert.notEqual(p.accent,p.negative);
 }
});
test('native Clubhouse mark is rendered from the approved prototype in both modes',()=>{
 const src=read('../src/theme.tsx');
 for(const mode of ['dark','light']){
  const png=fs.readFileSync(new URL('../assets/pkr-clubhouse-mark-'+mode+'.png',import.meta.url));
  assert.equal(png.readUInt32BE(16),88);assert.equal(png.readUInt32BE(20),92);
  assert(src.includes('pkr-clubhouse-mark-'+mode+'.png'));
 }
 const web=read('../../frontend/src/components/ClubhouseBrand.tsx');
 assert(web.includes('M22 1.5 42.5 23 22 44.5 1.5 23Z'));
 assert(src.includes('accessibilityLabel="PKR"'));
});
