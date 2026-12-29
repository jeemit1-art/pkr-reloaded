'use strict';
const assert=require('node:assert/strict');
const {palette}=require('../scripts/compile-personal-theme.cjs');
const lum=hex=>hex.slice(1).match(/../g).slice(0,3).map(x=>{const n=parseInt(x,16)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
for(const [mode,p] of Object.entries(palette)){
 for(const [fg,bg] of [['ink','canvas'],['ink','surface'],['ink','raised'],['muted','canvas'],['muted','surface'],['muted','raised'],['accent','accentSurface'],['gain','surface'],['gain','gainSurface'],['loss','surface'],['loss','lossSurface'],['warning','warningSurface'],['onDark','primary'],['onDark','hero'],['onDark','heroLiveGlow'],['onDark','dangerFill'],['onGold','goldFill']]){
  assert(contrast(p[fg],p[bg])>=4.5,mode+' '+fg+'/'+bg+' ratio '+contrast(p[fg],p[bg]).toFixed(2));
 }
 assert(contrast(p.control,p.surface)>=3,mode+' input control boundary');
}
console.log('PASS both personal palettes: text, status, controls, primary action and hero contrast');

const postcss=require('postcss');
const {transform,PERSONAL,LEGACY}=require('../scripts/compile-personal-theme.cjs');
const sample=postcss.parse(`
@layer pkr-lounge {
 html.pkr-lounge .card { background:#fff!important;color:#1b1f2a!important;padding:12px; }
 html[data-pkr-room-experience="live"] {--pkr-ex-accent:#66e6a2;--pkr-ex-page:#0b2018}
 html[data-pkr-room-experience="command"] {--pkr-ex-accent:#e9bf76;--pkr-ex-page:#061410}
}
:is(html,body) {background:#fff}
button {background:#3e63dd;color:#fff}
#gameScreen .seat {color:#ffc53d}
@keyframes sampleGlow {from{background:#14242c}to{background:#fff}}
.test {animation:sampleGlow 1s linear}
`);
transform(sample);
let modernCards=0,legacyCards=0;
sample.walkRules(rule=>{
 if(rule.selector.includes('.card')){
  assert(rule.selector.includes(PERSONAL)||rule.selector.includes(LEGACY),'Old card paint must not match both modes');
  if(rule.selector.includes(PERSONAL)){
   modernCards++;
   assert(rule.toString().includes('var(--pkr-personal-surface)'));
   assert(rule.toString().includes('var(--pkr-personal-ink)'));
   assert(!rule.toString().includes('#1b1f2a'));
  }else{legacyCards++;assert(rule.toString().includes('#1b1f2a'));}
  assert(rule.toString().includes('padding:12px'));
 }
 if(rule.selector.includes(PERSONAL)&&rule.selector.includes('data-pkr-room-experience')){
  assert(rule.toString().includes('--pkr-ex-accent:var(--pkr-personal-accent)'));
  assert(rule.toString().includes('--pkr-ex-page:var(--pkr-personal-canvas)'));
 }
});
assert.equal(modernCards,1);assert.equal(legacyCards,1);
assert(sample.toString().includes('@keyframes pkr-personal-sampleGlow'));
assert(sample.toString().includes('animation:pkr-personal-sampleGlow 1s linear'));
console.log('PASS original paint is unreachable on personal routes; room layouts use one palette; shared geometry and legacy game paint preserved.');

const fs=require('node:fs'),path=require('node:path');
const editorialFile=path.resolve(__dirname,'../src/app/pkr-editorial.css');
const editorialSource=fs.readFileSync(editorialFile,'utf8');
const editorial=postcss.parse(editorialSource,{from:editorialFile});
assert(editorialSource.includes('PKR EXCLUSIVE PAINT COMPILED'),'Editorial palette explicitly owns its paint');
transform(editorial);
assert.equal(editorial.toString(),editorialSource,'Build compiler must not recolour scoped editorial CSS');
assert(editorialSource.includes('--ed-accent:var(--pkr-personal-accent)'),'All workspaces consume canonical roles');
console.log('PASS remaining secondary workspaces use canonical roles and retain compiler isolation');
const componentFile=path.resolve(__dirname,'../src/components/ProductWorkspace.module.css');
const componentSource=fs.readFileSync(componentFile,'utf8');
const scoped=postcss.parse(componentSource,{from:componentFile});transform(scoped);
assert.equal(scoped.toString(),componentSource,'Component-scoped canonical CSS must not be recoloured');
assert(!/!important|:global\(|#[a-fA-F0-9]{3,8}\b|@layer/.test(componentSource),'New workspace cannot add a theme, global selector or importance escalation');
assert(componentSource.includes('var(--pkr-personal-gold-fill)')&&componentSource.includes('var(--pkr-personal-on-gold)'));
console.log('PASS scoped workspace ownership and paired canonical action colours');

const accountFile=path.resolve(__dirname,'../src/app/account/account-redesign.css');
const accountSource=fs.readFileSync(accountFile,'utf8');
const accountCss=postcss.parse(accountSource,{from:accountFile});
transform(accountCss);
assert.equal(accountCss.toString(),accountSource,'Account V5 paint must not be transformed by the legacy palette compiler');
assert(accountSource.includes('PKR CANONICAL V5 OWNED SURFACE'));
accountCss.walkRules(rule=>{
 if(rule.selector.includes('.pa-primary')&&rule.nodes.some(d=>d.type==='decl'&&d.prop==='background')){
  const paint=Object.fromEntries(rule.nodes.filter(d=>d.type==='decl').map(d=>[d.prop,d.value]));
  assert.equal(paint.background,'var(--accent)');assert.equal(paint.color,'var(--onaccent)');
 }
});
console.log('PASS Account primary controls retain paired Power Play tokens through the actual theme compiler');
