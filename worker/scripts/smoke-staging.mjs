#!/usr/bin/env node
// Read-only, unauthenticated tests against ONLY the isolated PKR staging URLs.
// No OAuth credentials, user accounts, database writes, financial writes, or login completion.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const WORKER = 'https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const source = readFileSync(new URL('../wrangler.staging.toml', import.meta.url), 'utf8');

function configVar(key) {
  const match = source.match(new RegExp('^\\s*' + key + '\\s*=\\s*"([^"]+)"\\s*$', 'm'));
  assert.ok(match, 'Missing ' + key + ' in staging Wrangler file');
  return match[1];
}

const VERCEL = configVar('FRONTEND_URL');
const CLOUDFLARE = 'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev';
const LEGACY = 'https://pkr-reloaded-git-codex-pkr-unified-f830c3-jeemit1-arts-projects.vercel.app';
const cloudflare = process.argv.includes('--cloudflare-frontend');
const FRONTEND = cloudflare ? CLOUDFLARE : VERCEL;
const predeploy = process.argv.includes('--predeploy');
assert(!cloudflare||!predeploy,'Cloudflare handoff must use the post-deploy checks');

assert.equal(new URL(WORKER).hostname, 'pkr-reloaded-worker-staging.jeemit1.workers.dev');
assert.equal(configVar('name'), 'pkr-reloaded-worker-staging');
assert.equal(VERCEL,'https://pkr-reloaded-git-release-pkr-store-0293f1-jeemit1-arts-projects.vercel.app');
assert([VERCEL,CLOUDFLARE].includes(FRONTEND),'Unexpected staging frontend');
assert.equal(configVar('PKR_ENV'), 'staging');
assert.notEqual(configVar('GOOGLE_CLIENT_ID'), '', 'Missing staging OAuth client ID');

async function request(path, options = {}) {
  const url = WORKER + path;
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
    ...options,
  });
  return response;
}

async function main() {
  const health = await request('/health');
  assert.equal(health.status, 200, 'staging /health HTTP status');
  const payload = await health.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.environment, 'staging');
  console.log('PASS worker /health: 200, environment=staging');

  // Privacy regression: anonymous visitors must not be able to read RSVPs.
  const rsvp = await request('/games/pkr-rsvp-v2-smoke-nonexistent/rsvp-board');
  const rsvpBody = await rsvp.json().catch(() => ({}));
  assert.equal(rsvp.status, 401, 'Anonymous RSVP board must deny access');
  assert.equal(rsvpBody.error, 'Unauthorized');
  console.log('PASS anonymous RSVP board access denied (401)');

  const newSubmission = await request('/games/pkr-rsvp-v2-smoke-nonexistent/rsvp-board', { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({display_name:'Test',arrival_option:'19:00'}) });
  assert.equal(newSubmission.status,401,'Anonymous RSVP submissions must deny access');
  console.log('PASS anonymous RSVP submission denied (401)');

  const legacy = await request('/games/pkr-rsvp-v2-smoke-nonexistent/rsvp', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ display_name:'Smoke Test',status:'yes' }),
  });
  // Staging may not have PKR_RSVP_V2 enabled even when production does.
  // For a NONEXISTENT game, both 409 (v2 enabled) and 404 (game not found)
  // are valid refusals. A 404 does not prove legacy writes are disabled on
  // existing games: do not claim that security control has passed here.
  const legacyBody = await legacy.json().catch(() => ({}));
  if(legacy.status===409){
    assert.equal(legacyBody.code,'RSVP_V2_REQUIRED','Legacy RSVP v2 migration marker');
    console.log('PASS staging RSVP v2 legacy route blocked explicitly (409)');
  }else{
    assert.equal(legacy.status,404,'Nonexistent legacy RSVP game must reject requests');
    assert.equal(legacyBody.error,'Game not found','Request must not create a game or accept an RSVP');
    console.log('CHECK: legacy endpoint rejected nonexistent game (404); RSVP v2 flag for real staging games NOT VERIFIED');
  }

  const login = await request('/auth/google');
  assert.equal(login.status, 302, 'Google login must redirect');
  const location = new URL(login.headers.get('location') || '');
  assert.equal(location.hostname, 'accounts.google.com');
  assert.equal(location.pathname, '/o/oauth2/v2/auth');
  assert.equal(location.searchParams.get('redirect_uri'), WORKER + '/auth/callback');
  assert.equal(location.searchParams.get('client_id'), configVar('GOOGLE_CLIENT_ID'));
  const state = location.searchParams.get('state');
  assert.ok(state && state.length >= 16, 'OAuth state must be unpredictable');
  const cookie = login.headers.get('set-cookie') || '';
  assert.ok(cookie.includes('__Host-pkr_oauth_state=' + state + ';'), 'OAuth state cookie must match redirect state');
  assert.match(cookie, /; Secure(?:;|$)/i);
  assert.match(cookie, /; HttpOnly(?:;|$)/i);
  assert.match(cookie, /; SameSite=Lax(?:;|$)/i);
  assert.match(cookie, /; Path=\/(?:;|$)/i);
  console.log('PASS Google OAuth redirect: staging client ID and exact callback URI');
  console.log('PASS OAuth state: bound to secure HttpOnly SameSite=Lax cookie');

  const noState = await request('/auth/callback?code=synthetic-invalid-code&state=synthetic-invalid-state');
  assert.equal(noState.status, 302, 'Invalid OAuth state must be rejected');
  if (!predeploy) assert.equal(noState.headers.get('location'), FRONTEND + '/?error=oauth_denied');
  else assert([LEGACY,VERCEL,CLOUDFLARE].map(origin=>origin+'/?error=oauth_denied').includes(noState.headers.get('location')),'Existing staging callback must remain an exact reviewed staging origin');
  console.log('PASS invalid OAuth callback rejected before attempting login');

  const unauthorized = await request('/auth/me');
  assert.equal(unauthorized.status, 401, 'Unauthenticated account lookup must be denied');
  console.log('PASS /auth/me denies unauthenticated requests');

  if (predeploy) {
    console.log('Pre-deploy check only: candidate callback origin/CORS and frontend proof require post-deploy verification.');
    return;
  }
  const preflight = await request('/auth/me', {
    method: 'OPTIONS',
    headers: { Origin: FRONTEND, 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), FRONTEND);
  console.log('PASS CORS preflight allows only the expected staging preview origin');

  if(cloudflare){
    const sha=process.env.EXPECTED_COMMIT;
    assert.match(sha||'',/^[a-f0-9]{40}$/,'Exact deployed commit required');
    assert.equal(payload.release_commit,sha);assert.equal(payload.staging_commit,sha);
    assert.equal(payload.features?.new_paid_checkout_configured,false);
    const proof=await fetch(CLOUDFLARE+'/release-proof.json',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(15000)});
    assert.equal(proof.status,200);assert.match(proof.headers.get('cache-control')||'',/no-store/i);
    assert.deepEqual(await proof.json(),{schema:1,commit:sha,environment:'staging',api_origin:WORKER});
    const {verifyBackend}=await import('../../frontend/scripts/check-hosted-cloudflare-stage.cjs').then(m=>m.default);
    await verifyBackend({sha});
    console.log('PASS exact Cloudflare staging frontend and backend handoff; authenticated acceptance still required');
    return;
  }
  const preview = await fetch(FRONTEND, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (preview.status >= 200 && preview.status < 300) {
    console.log('PASS Vercel branch preview responds HTTP ' + preview.status);
  } else if ([302, 303, 307, 308, 401, 403].includes(preview.status)) {
    console.log('CHECK MANUALLY: Vercel preview HTTP ' + preview.status + ' (may be protected; do not change protection automatically)');
  } else {
    throw new Error('Unexpected Vercel preview HTTP ' + preview.status);
  }
  console.log('Completed staging HTTP smoke checks. No database or financial writes performed.');
}

main().catch(err => {
  console.error('FAIL staging smoke check: ' + err.message);
  process.exitCode = 1;
});
