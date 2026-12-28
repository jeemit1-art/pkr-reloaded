import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),asset=p=>readFileSync(new URL('../assets/'+p,import.meta.url));
const hash=p=>createHash('sha256').update(readFileSync(new URL('../../frontend-clean/public/'+p,import.meta.url))).digest('hex');
test('native artwork is derived from the exact approved standalone SVGs',()=>{
 assert.equal(hash('brand.svg'),'6ea2a5fcfb8053da16da28c9f65b84008918f39c3a76b24c4c7dcdd6e0eccbe4');
 assert.equal(hash('reference-table.svg'),'5f2cfa1e33db27dd94fbbaffd7d17b6ed39d50a480456800e3c8fa2317e8f393');
 const gradient=readFileSync(new URL('../../frontend-clean/public/reference-hero.svg',import.meta.url),'utf8');
 for(const colour of ['#21493f','#172e31','#142129','#101923'])assert(gradient.includes(colour));
 for(const [name,w,h] of [['reference-wordmark.png',1110,385],['reference-table-art.png',1320,990],['reference-hero-background.png',1500,750]]){const b=asset(name);assert.equal(b.readUInt32BE(16),w);assert.equal(b.readUInt32BE(20),h)}
});
test('reference-only art must not replace the protected session assets',()=>{
 const theme=read('src/theme.tsx'),home=read('src/V5Home.tsx'),work=read('src/NativeWorkspace.tsx');
 assert(theme.includes('isReferencePalette(palette)&&!alwaysDark')&&theme.includes("require('../assets/pkr-wordmark-light.png')")&&theme.includes("require('../assets/pkr-wordmark-dark.png')"));
 assert(work.includes("isReferencePalette(palette)&&game.status!=='active'")&&work.includes("require('../assets/v5-table-art.png')"));
 assert(home.includes("require('../assets/reference-table-art.png')")&&home.includes("require('../assets/reference-hero-background.png')"));
});
