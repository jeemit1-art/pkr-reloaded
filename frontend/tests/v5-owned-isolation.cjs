const assert=require('node:assert/strict');
const postcss=require('postcss');
const isolate=require('../scripts/isolate-v5-owned.cjs');
const compiler=require('../scripts/compile-personal-theme.cjs');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
 const guard=':where(:not([data-pkr-v5-owned],[data-pkr-v5-owned] *))';
 const raw='.legacy .row,.legacy button::before,html:has(.x) .card{color:red}@keyframes spin{from{opacity:0}to{opacity:1}}';
 const result=await postcss([isolate()]).process(raw,{from:'old.css'});
 assert(result.css.includes('.legacy .row'+guard));
 assert(result.css.includes('.legacy button'+guard+'::before'));
 assert(result.css.includes('html:has(.x) .card'+guard));
 assert(result.css.includes('@keyframes spin{from{opacity:0}to{opacity:1}}'));
 const owned='/* PKR CANONICAL V5 OWNED SURFACE */\n.v5-owned-home .hero{color:red}';
 assert.equal((await postcss([isolate()]).process(owned,{from:'pkr-v5-owned.css'})).css,owned);
 // Protect the actual route styles from the legacy compiler, not just a
 // synthetic sample. Their mode-aware palette must survive the same pipeline.
 for(const file of ['src/app/account/account-redesign.css','src/app/payments/payment-workspace.css']){
  const source=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
  const compiled=await postcss([compiler(),isolate()]).process(source,{from:file});
  assert.equal(compiled.css,source,file+' must retain exclusive canonical V5 ownership and paint');
  const prefix=file.includes('/account/')?'':'v5-';
  assert(source.includes('var(--'+prefix+'accent)')&&source.includes('var(--'+prefix+'onaccent)'),file+' must use paired canonical tokens');
 }
 console.log('V5 exclusive selector ownership and Account/Payments palette: passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
