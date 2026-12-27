'use strict';
// CL01 production build preparation only: no deploy, credentials, network,
// domain assignment, activation or claim that a production build has run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {validated, renderWorker, stageEnvironment} = require('./cloudflare-build-config.cjs');
const {validateTarget} = require('./release-proof.cjs');
const config = require('../cloudflare/public-build-config.json');
const root = path.resolve(__dirname, '..');
const template = fs.readFileSync(path.join(root, 'cloudflare/worker-config.ts.template'), 'utf8');
const reviewedTemplate = '// Generated only in an isolated Cloudflare compatibility build.\n// No API service, secret, database, queue, R2 or KV bindings in the web frontend.\nimport { bindings, defineConfig, defineWorker } from "cf/config";\nexport default defineConfig({\n  accountId: "4b4794b983d6966f4207d2ff4fd8c991",\n  worker: defineWorker({\n    name: "__PKR_WORKER_NAME__",\n    entrypoint: "vinext/server/fetch-handler",\n    compatibilityDate: "2026-11-02",\n    assets: {\n      htmlHandling: "none",\n      notFoundHandling: "none",\n      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],\n    },\n    env: { ASSETS: bindings.assets() },\n  }),\n});\n';
const sha = /^[a-f0-9]{40}$/;
function prepare(c, t, env, identity) {
  assert(sha.test(identity.source) && sha.test(identity.tree), 'Exact source and tree required');
  assert.equal(t, reviewedTemplate, 'Worker template changed; independently review before production preparation');
  const entry = validated(c, 'production');
  assert.equal(entry.worker, 'pkr-reloaded-frontend');
  assert.equal(entry.origin, 'https://mypkr.app');
  assert.equal(entry.variables.NEXT_PUBLIC_API_URL, 'https://pkr-reloaded-worker.jeemit1.workers.dev');
  // Reject all unexpected public variables (including unapproved legal flags)
  // and credential-bearing or deployment-related environment metadata.
  for (const key of Object.keys(env)) {
    if (/^(?:CLOUDFLARE_|CF_API_|VERCEL_|STRIPE_|JWT_|GOOGLE_CLIENT_|PKR_STAGE_|PKR_BRANDED_|PKR_ACCEPTED_|PKR_COMMERCIAL_|PKR_CLOUDFLARE_|PKR_LEGAL_|PKR_PRIVACY_|PKR_STRIPE_)/i.test(key)) {
      assert(env[key] === undefined || env[key] === '', 'Incompatible credential or release environment: '+key);
    }
    if (key.startsWith('NEXT_PUBLIC_') && env[key] !== undefined) {
      assert(Object.hasOwn(entry.variables, key), 'Unreviewed public build variable: '+key);
      assert.equal(env[key], entry.variables[key], 'Conflicting public build variable: '+key);
    }
  }
  const publicVariables = {...entry.variables, NEXT_TELEMETRY_DISABLED:'1'};
  assert.deepEqual(validateTarget(publicVariables), {environment:'production', api_origin:entry.variables.NEXT_PUBLIC_API_URL});
  const workerConfig = renderWorker(t, c, 'production');
  assert.equal(workerConfig, reviewedTemplate.replace('__PKR_WORKER_NAME__','pkr-reloaded-frontend'));
  // This is a review input only. The existing staging-only builder and
  // release-proof Cloudflare guard must still reject production until a
  // separate reviewed production build and publishing path exists.
  return {schema:1, sourceSha:identity.source, sourceTree:identity.tree,
    target:entry.worker, intendedOrigin:entry.origin, publicVariables, workerConfig,
    domainAssignment:false, productionBuildExecuted:false, remoteDeployment:false,
    commercialApproval:false, paidCheckoutAuthorised:false};
}
function selfTest() {
  const id={source:'a'.repeat(40),tree:'b'.repeat(40)};
  const p=prepare(config,template,{},id);
  assert.equal(p.target,'pkr-reloaded-frontend');
  assert.equal(p.publicVariables.NEXT_PUBLIC_PKR_ENV,'production');
  assert.equal(p.remoteDeployment,false);
  assert.equal(p.productionBuildExecuted,false);
  assert.equal(p.domainAssignment,false);
  assert.equal(p.commercialApproval,false);
  assert.equal(p.paidCheckoutAuthorised,false);
  assert.throws(()=>stageEnvironment(config,p.publicVariables));
  assert.throws(()=>validateTarget({...p.publicVariables,PKR_CLOUDFLARE_BUILD:'1'}));
  for (const env of [
    {CLOUDFLARE_API_TOKEN:'fictional'}, {CF_API_TOKEN:'fictional'},
    {STRIPE_SECRET_KEY:'fictional'}, {JWT_SECRET:'fictional'},
    {GOOGLE_CLIENT_SECRET:'fictional'}, {VERCEL_ENV:'production'},
    {PKR_BRANDED_STAGE_BUILD:'1'}, {PKR_CLOUDFLARE_BUILD:'1'},
    {PKR_COMMERCIAL_APPROVED_COMMIT:id.source}, {PKR_STRIPE_NEW_CHECKOUT_V1:'1'},
    {NEXT_PUBLIC_PKR_LEGAL_APPROVED_VERSION:'fictional'},
    {NEXT_PUBLIC_UNREVIEWED:'fictional'}, {NEXT_PUBLIC_PKR_ENV:'staging'},
    {NEXT_PUBLIC_API_URL:'https://api-staging.mypkr.app'}
  ]) assert.throws(()=>prepare(config,template,env,id));
  for (const t of [template.replace('bindings.assets()','bindings.d1({name:"unsafe"})'),
    template.replace('entrypoint:', 'routes: ["mypkr.app/*"], entrypoint:'),
    template.replace('4b4794b983d6966f4207d2ff4fd8c991','0'.repeat(32))])
    assert.throws(()=>prepare(config,t,{},id));
  const wrong=structuredClone(config);wrong.targets.production.worker='pkr-reloaded-worker';
  assert.throws(()=>prepare(wrong,template,{},id));
  assert.throws(()=>prepare(config,template,{}, {...id,source:'main'}));
  console.log('PASS isolated production review configuration, rejected unsafe environments, no routes or private bindings, staging-only gates retained');
}
if (require.main===module) {
  if (process.argv.length===3 && process.argv[2]==='--self-test') selfTest();
  else if (process.argv.length===3 && process.argv[2]==='--review') {
    const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
    const source=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}');
    assert.equal(git('status','--porcelain','--untracked-files=no'),'','Clean tracked source required');
    if(process.env.GITHUB_SHA) assert.equal(process.env.GITHUB_SHA,source);
    console.log(JSON.stringify(prepare(config,template,process.env,{source,tree}),null,2));
  } else throw Error('Use --self-test or --review; no deployment command exists');
}
module.exports={prepare};
