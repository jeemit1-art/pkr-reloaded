const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const compiler=require('../scripts/compile-personal-theme.cjs'),isolate=require('../scripts/isolate-v5-owned.cjs');
(async()=>{
 const file=path.resolve(__dirname,'../src/app/pkr-workspace-refinement.css');
 const source=fs.readFileSync(file,'utf8');
 const compiled=await postcss([compiler(),isolate()]).process(source,{from:file});
 assert.equal(compiled.css,source,'Canonical polish must survive the real theme pipeline unchanged');
 const guard='html:not(:has(#gameScreen,[data-testid="pkr-member-live"],[data-testid="pkr-tournament-display"])) ';
 let rules=0;
 postcss.parse(source).walkRules(r=>{
  assert(r.selector.startsWith(guard),'Every refinement rule must exclude live gameplay: '+r.selector);
  assert(!r.selector.includes('.live-table')&&!r.selector.includes('.pkr-game-live'),'No live-table selectors');
  rules++;
 });
 assert(rules>=30);
 assert(source.includes('var(--accent)')&&source.includes('var(--onaccent)'));
 const layout=fs.readFileSync(path.resolve(__dirname,'../src/app/layout.tsx'),'utf8');
 assert(layout.indexOf("import './pkr-workspace-refinement.css'")<layout.indexOf("import './pkr-editorial.css'"));
 console.log('PASS canonical non-gameplay polish, exact compiler output and explicit gameplay isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
