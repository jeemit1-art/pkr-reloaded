import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
test('reference avatars hide the fallback only after the requested image has loaded, and compact tabs are reference scoped',()=>{
 const s=readFileSync(new URL('../src/NativeWorkspace.tsx',import.meta.url),'utf8');assert(s.includes('reference=isReferencePalette(palette)'));assert(s.includes('reference&&url&&loaded===url&&!failed?{opacity:0}:null'));assert(s.includes('opacity:loaded===url?1:0'));assert(s.includes('v5Tabs:{...base.v5Tabs,gap:4}'));assert(s.includes('v5Tab:{...base.v5Tab,paddingHorizontal:9}'));
});
