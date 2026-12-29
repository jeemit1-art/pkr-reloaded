'use strict';
// Both environments must keep their intended indexing policies. No provider
// requests or live records. This tests the actual Next metadata function.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/robots.ts'),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function policy(label){
 const exports={};
 new Function('exports','process',js)(exports,{env:{NEXT_PUBLIC_PKR_ENV:label}});
 return exports.default();
}
assert.deepEqual(policy('staging'),{rules:[{userAgent:'*',disallow:'/'}]});
const prod=policy('production');
assert.equal(prod.sitemap,'https://mypkr.app/sitemap.xml');
assert.equal(prod.host,'https://mypkr.app');
assert.equal(prod.rules.length,1);
assert.equal(prod.rules[0].userAgent,'*');
assert.equal(prod.rules[0].allow,'/');
for(const route of ['/dashboard','/events/','/games/','/insights','/schedule','/invite/','/phone-invite/','/mobile-login','/invitations/','/invited-games/','/payments','/results','/pkr-app/'])assert(prod.rules[0].disallow.includes(route),'Missing private route exclusion '+route);
console.log('PASS staging blocks all indexing; production preserves public sitemap and private route exclusions');
