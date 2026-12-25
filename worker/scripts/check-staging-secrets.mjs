#!/usr/bin/env node
// Fail closed BEFORE changing the staging Worker if OAuth/session secrets are
// missing. Never print secret values or touch the production Worker.
import { execFileSync } from 'node:child_process';
const required = ['PKR_STAGE_GOOGLE_CLIENT_SECRET','PKR_STAGE_JWT_SECRET','PKR_STAGE_CONTACT_KEY'];
let items;
try {
  const raw = execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['wrangler', 'secret', 'list', '--config', 'wrangler.staging.toml'], {
      cwd: process.cwd(), encoding: 'utf8',
      stdio: ['ignore','pipe','pipe'], timeout: 45000
    });
  items = JSON.parse(raw);
} catch {
  console.error('STAGING DEPLOY BLOCKED: Could not verify staging Worker secret names.');
  process.exit(1);
}
if (!Array.isArray(items)) {
  console.error('STAGING DEPLOY BLOCKED: Invalid secret-list response.');
  process.exit(1);
}
const missing = required.filter(name=>items.filter(item=>item.name===name&&item.type==='secret_text').length!==1||items.filter(item=>item.name===name).length!==1);
if(missing.length) {
  console.error('STAGING DEPLOY BLOCKED: Missing required staging secrets: '+missing.join(', '));
  console.error('Set them on pkr-reloaded-worker-staging before triggering an isolated staging deployment.');
  process.exit(1);
}
console.log('PASS: Staging OAuth and session secret names exist (values not accessed).');
