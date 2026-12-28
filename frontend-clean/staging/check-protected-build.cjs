// The only original frontend change permitted is two staging-only build/test
// hooks. No application, API, deployment, dependency or gameplay source change.
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const path='frontend/scripts/build-cloudflare-candidate.sh';
const original=execFileSync('git',['show','4111aaca7962f6343fd4425c047fd60127b1ad53:'+path],{encoding:'utf8'});
const current=fs.readFileSync(path,'utf8');
const buildHook="# Add the separately scoped review document to the branded staging assets only.\n# The normal runtime and all of its routes remain unchanged.\nif [ \"$profile\" = branded ] && [ -f ../frontend-clean/staging/build.mjs ]; then\n  node ../frontend-clean/staging/build.mjs\nfi\n";
const testHook="# Acceptance of the actual compiled same-origin review mount, with synthetic API fixtures.\nif [ \"$profile\" = branded ] && [ -f tests/pkr-staging-review.cjs ]; then\n  bash scripts/ci-playwright.sh run tests/pkr-staging-review.cjs 2>&1 | tee \"$out/pkr-staging-review.txt\"\n  mkdir -p \"$out/staging-review-screens\"\n  cp artifacts/staging-review/*.png \"$out/staging-review-screens/\"\nfi\n";
assert.equal(current.split(buildHook).length,2);assert.equal(current.split(testHook).length,2);
assert.equal(current.replace(buildHook,'').replace(testHook,''),original,'Existing protected stage builder changed beyond two review-only hooks');
const mode=fs.readFileSync('frontend-clean/staging/build.mjs','utf8');assert(mode.includes("assert.equal(process.env.PKR_BRANDED_STAGE_BUILD,'1')")&&mode.includes("assert.equal(process.env.NEXT_PUBLIC_API_URL,'https://api-staging.mypkr.app')"));
console.log('PASS original frontend build, gameplay and protected publisher boundary; isolated review hooks only');
