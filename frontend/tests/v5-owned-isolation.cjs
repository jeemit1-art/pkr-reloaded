const assert=require('node:assert/strict');
const postcss=require('postcss');
const isolate=require('../scripts/isolate-v5-owned.cjs');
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
 console.log('V5 exclusive selector ownership: passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
