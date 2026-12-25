#!/usr/bin/env bash
# Real credential-free compatibility build of the main-based legal release.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$GITHUB_REPOSITORY" = jeemit1-art/pkr-reloaded
test "$CI" = true
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -z "${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_API_KEY:-}${VERCEL_TOKEN:-}${STRIPE_SECRET_KEY:-}${JWT_SECRET:-}${GOOGLE_CLIENT_SECRET:-}"
unset VERCEL_ENV VERCEL_GIT_COMMIT_SHA
work="$(mktemp -d "$RUNNER_TEMP/pkr-cloudflare-candidate.XXXXXX")"
server=""
cleanup(){ if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi; rm -rf "$work"; }
trap cleanup EXIT
git archive HEAD | tar -x -C "$work"
cd "$work/frontend"
test ! -f .env && test ! -f .env.local && test ! -f .env.production && test ! -f .env.production.local
node scripts/cloudflare-build-config.cjs stage-env > "$work/staging.env"
source "$work/staging.env"
python3 - <<'PY'
from pathlib import Path
p=Path("next.config.js")
p.write_text("require('./scripts/release-proof.cjs').validateTarget(process.env);\n"+p.read_text())
PY
node scripts/patch-cloudflare-dependencies.cjs
rm package-lock.json
python3 scripts/restore-cloudflare-reviewed-lock.py
node scripts/patch-cloudflare-dependencies.cjs verify
npm ci --no-audit --no-fund
npm audit --audit-level=high
npx --no-install vinext check
node scripts/cloudflare-build-config.cjs stage-config
node scripts/release-proof.cjs
npm run prebuild
npm run build:vinext
npm run start:vinext -- --host 127.0.0.1 --port 3000 --strictPort > "$RUNNER_TEMP/pkr-legal-cloudflare.log" 2>&1 &
server=$!
ready=0
for attempt in $(seq 1 90); do
 if curl -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:3000/release-proof.json >/dev/null 2>&1; then ready=1; break; fi
 kill -0 "$server" 2>/dev/null || break
 sleep 2
done
if [ "$ready" != 1 ]; then tail -n 60 "$RUNNER_TEMP/pkr-legal-cloudflare.log"; exit 1; fi
node scripts/check-public-legal.cjs http://127.0.0.1:3000
node -e 'const assert=require("node:assert/strict");fetch("http://127.0.0.1:3000/release-proof.json").then(async r=>{assert.equal(r.status,200);const p=await r.json();assert.deepEqual(p,{schema:1,commit:process.env.GITHUB_SHA,environment:"staging",api_origin:"https://pkr-reloaded-worker-staging.jeemit1.workers.dev"});console.log("PASS exact isolated adapter release proof")}).catch(e=>{console.error(e.message);process.exitCode=1})'
test -x node_modules/.bin/cf
node_modules/.bin/cf deploy --prebuilt --dry-run --no-provision
