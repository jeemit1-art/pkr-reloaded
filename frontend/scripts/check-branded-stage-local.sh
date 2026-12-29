#!/usr/bin/env bash
# Only the isolated compatibility checkout. Not a publication artifact.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "$GITHUB_REPOSITORY" = jeemit1-art/pkr-reloaded
case "$GITHUB_REF" in refs/heads/development/pkr-branded-staging-20261225|refs/heads/release/pkr-store-beta-preflight-20261211) ;; *) exit 1 ;; esac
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
node tests/cloudflare-build-config.cjs
node tests/release-proof.cjs
node scripts/cloudflare-build-config.cjs stage-branded-env > "$work/staging.env"
source "$work/staging.env"
node scripts/patch-cloudflare-dependencies.cjs
rm package-lock.json
python3 scripts/restore-cloudflare-reviewed-lock.py
node scripts/patch-cloudflare-dependencies.cjs verify
npm ci --no-audit --no-fund
npm audit --audit-level=high
npx --no-install vinext check
node scripts/cloudflare-build-config.cjs stage-config
npm run prebuild
npm run build:vinext
npm run start:vinext -- --host 127.0.0.1 --port 3000 --strictPort > "$RUNNER_TEMP/pkr-branded-stage.log" 2>&1 &
server=$!
ready=0
for attempt in $(seq 1 90); do
 if curl -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:3000/release-proof.json >/dev/null 2>&1; then ready=1; break; fi
 kill -0 "$server" 2>/dev/null || break
 sleep 2
done
if [ "$ready" != 1 ]; then tail -n 60 "$RUNNER_TEMP/pkr-branded-stage.log"; exit 1; fi
node scripts/check-cloudflare-runtime.cjs
node scripts/check-public-legal.cjs http://127.0.0.1:3000
# Do not produce or retain a publishable package: existing deploy gate still
# requires the old exact staging proof. No custom domains or remote deploy.
echo 'PASS branded staging local runtime; no deployment or DNS change'
