'use strict';
// Static contract for the active browser CI paths, independent of Docker.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const h=read('frontend/scripts/ci-playwright.sh'),b=read('frontend/scripts/build-cloudflare-candidate.sh');
assert(h.includes('mcr.microsoft.com/playwright:v1.56.1-noble'));
assert(h.includes('timeout --kill-after=15s 360s docker pull'));
assert(h.includes('--pull=never')&&h.includes('--network host'));
assert(h.includes('chromium,webkit')&&h.includes('1.56.1'));
assert(!/--env-file|docker\.sock|apt-get|install --with-deps/.test(h.replace(/#.*$/gm,'')));
assert(b.indexOf('bash scripts/ci-playwright.sh prepare')<b.indexOf('npm run build:vinext'));
for(const file of ['frontend/scripts/build-cloudflare-candidate.sh','.github/workflows/responsive-browser.yml','.github/workflows/game-hub-verification.yml']){
 const s=read(file);assert(!s.includes('install --with-deps'),file);assert(s.includes('ci-playwright.sh prepare'),file);assert(s.includes('ci-playwright.sh run'),file);
}
console.log('PASS preinstalled-browser CI contract, pinned matching client, bounded pull and no host apt installation');
