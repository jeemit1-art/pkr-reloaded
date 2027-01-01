'use strict';
// Fast pre-build contract for every existing browser journey that changes the
// shared layout. The real browser tests still verify the fixture write count,
// readback, permissions, layout geometry and screenshots. Never substitute
// this source check for the compiled runtime tests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const mutating=[
 'scripts/capture-launch-gallery.cjs',
 'tests/app-experience.cjs',
 'tests/viewport-smoke.cjs',
 'tests/shared-dashboard-layout-browser.cjs',
 'tests/game-night-polish.cjs'
];
for(const name of mutating){
 const source=read(name);
 assert.match(source,/require\(['"][^'"]*shared-layout-browser-journey\.cjs['"]\)/,name+' must import the shared preview/save journey');
 assert.match(source,/await reviewAndSaveLayout\(/,name+' must use the actual verified explicit-save journey');
 assert.doesNotMatch(source,/getByRole\(['"]button['"],\s*\{name:new RegExp\(mode==='live'\?'Live Poker':'Command Centre'\)\}\)\.click\(/,name+' cannot revert to the retired one-click layout save');
}
const helper=read('tests/shared-layout-browser-journey.cjs');
assert.match(helper,/await choice\.click\(\)/);
assert.match(helper,/Unsaved preview:/);
assert.match(helper,/getAttribute\('data-layout'\),before/);
assert.match(helper,/getByRole\('button',\{name:'Save shared layout',exact:true\}\)\.click\(\)/);
assert.match(helper,/saved for this club/);
assert.match(helper,/getAttribute\('data-layout'\),mode/);
console.log('PASS all five existing shared layout mutation journeys use explicit preview, save and verified readback');
