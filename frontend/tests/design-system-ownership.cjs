'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const app=path.resolve(__dirname,'../src/app');
const canonical=path.join(app,'pkr-personal.css');
const {palette}=require('../scripts/compile-personal-theme.cjs');
assert.equal(palette.dark.canvas,'#0B0D14');assert.equal(palette.light.canvas,'#F5F3EC');
assert.equal(palette.dark.accent,'#C7FF3A');assert.equal(palette.light.accent,'#334155');
assert.equal(palette.dark.hero,palette.light.hero);
assert.equal(palette.dark.hero,'#18243A');
const forbidden=[];
for(const name of fs.readdirSync(app).filter(n=>n.endsWith('.css')&&n!=='pkr-personal.css')){
 const root=postcss.parse(fs.readFileSync(path.join(app,name),'utf8'),{from:name});
 root.walkRules(rule=>{
  // Local on-hero overrides are purposeful. Archived styles may still retain
  // their original palette, but only the canonical private-club root ships.
  if(!/^html\[data-pkr-personal-style="private-club"\]\[data-pkr-personal-theme(?:="(?:light|dark)")?\]:not\(:has\(#gameScreen\)\)$/.test(rule.selector.trim()))return;
  for(const d of rule.nodes||[])if(d.type==='decl'&&d.prop.startsWith('--pkr-personal-'))forbidden.push(name+': '+d.prop);
 });
}
assert.deepEqual(forbidden,[],'Competing palette declarations must not return to the active app root');
const desk=fs.readFileSync(path.resolve(app,'../components/GameNightTools.tsx'),'utf8');
assert(!desk.includes("import './GameNightTools.css'"),'Retired invitation styles must not load');
assert(!/className="[^"]*pkr-rsvp-workflow/.test(desk),'Use the current invitation desk component');
const refinement=fs.readFileSync(path.join(app,'pkr-rsvp-refinement.css'),'utf8');
assert(!refinement.includes('.pkr-rsvp-empty-hero{'),'Retired invitation layout must not return');
for(const name of ['pkr-workspace.css','pkr-tab-contrast.css','pkr-standings-clean.css','pkr-invitation-desk.css','pkr-design-system.css','pkr-light-appearance.css']){
 const c=fs.readFileSync(path.join(app,name),'utf8');
 assert(c.includes('var(--pkr-personal-'),name+' must consume canonical roles');
}
console.log('PASS design ownership: one active palette, canonical role consumers, no retired invitation layout');

assert(!fs.existsSync(path.join(app,'pkr-clubhouse.css')),'Retired theme must not remain in the source tree');
const layout=fs.readFileSync(path.join(app,'layout.tsx'),'utf8');assert(!layout.includes('pkr-clubhouse.css'));
