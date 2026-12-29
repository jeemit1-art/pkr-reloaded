#!/usr/bin/env bash
# Credential-free build and synthetic rehearsal ONLY. No deployment command.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test "${CI:-}" = true
test -n "${RUNNER_TEMP:-}"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -z "${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_API_KEY:-}${VERCEL_TOKEN:-}${STRIPE_SECRET_KEY:-}${JWT_SECRET:-}${GOOGLE_CLIENT_SECRET:-}${PKR_BRANDED_STAGE_BUILD:-}"
unset VERCEL_ENV VERCEL_GIT_COMMIT_SHA
profile=production-rehearsal
case "${1:-}" in
 "") ;;
 --candidate)
  test "${GITHUB_EVENT_NAME:-}" = push
  case "$GITHUB_REF" in refs/heads/development/pkr-production-release-engineering-20261229|refs/heads/release/pkr-store-beta-preflight-20261211) ;; refs/heads/main) test "${GITHUB_REF_PROTECTED:-}" = true;; *) exit 1;; esac
  profile=production-candidate
  ;;
 *) exit 1;;
esac
test -z "${PKR_PRODUCTION_REHEARSAL:-}${PKR_PRODUCTION_CANDIDATE:-}"
export PKR_SOURCE_TREE="$(git rev-parse HEAD^{tree})"
work="$(mktemp -d "$RUNNER_TEMP/pkr-cloudflare-candidate.$profile.XXXXXX")"
out="$RUNNER_TEMP/pkr-$profile"
if [ "$profile" = production-rehearsal ]; then out="$RUNNER_TEMP/pkr-production-workspace-rehearsal"; fi
mkdir -p "$out"
server=""
cleanup() { if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi; rm -rf "$work"; }
trap cleanup EXIT
git archive HEAD | tar -x -C "$work"
cd "$work/frontend"
test ! -f .env && test ! -f .env.local && test ! -f .env.production && test ! -f .env.production.local
if [ "$profile" = production-candidate ]; then export PKR_PRODUCTION_CANDIDATE=1; else export PKR_PRODUCTION_REHEARSAL=1; fi
export PKR_CLOUDFLARE_BUILD=1 NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE=1 NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW=1 NEXT_PUBLIC_PKR_ENV=production NEXT_PUBLIC_API_URL=https://pkr-reloaded-worker.jeemit1.workers.dev NEXT_PUBLIC_PKR_CLUB_PLANNING_V1=1 NEXT_PUBLIC_PKR_CLUB_EXTRAS_V1=1 NEXT_PUBLIC_PKR_FREE_FIRST_GAME_V1=1 NEXT_TELEMETRY_DISABLED=1
node tests/cloudflare-build-config.cjs
node tests/release-proof.cjs
node scripts/patch-cloudflare-dependencies.cjs
rm -f package-lock.json
python3 scripts/restore-cloudflare-reviewed-lock.py
node scripts/patch-cloudflare-dependencies.cjs verify
npm ci --no-audit --no-fund
npm audit --audit-level=high --json > "$out/dependency-audit.json"
node -e 'const fs=require("node:fs"),c=require("./scripts/cloudflare-build-config.cjs"),config=require("./cloudflare/public-build-config.json");const template=fs.readFileSync("cloudflare/worker-config.ts.template","utf8");fs.writeFileSync("cloudflare.config.ts",c.renderWorker(template,config,"production") .replace("pkr-reloaded-frontend",process.env.PKR_PRODUCTION_CANDIDATE==="1"?"pkr-reloaded-frontend":"pkr-reloaded-frontend-production-rehearsal"))'
npm run prebuild
node ../frontend-clean/production/build.mjs
node scripts/generate-app-version.cjs
npm run build:vinext 2>&1 | tee "$out/build-log.txt"
if [ "$profile" = production-candidate ]; then
 python3 scripts/package-production-candidate.py snapshot .cloudflare/output/v1 "$out/inventory.json"
fi
npm install --prefix "$work/browser-tools" --no-save --package-lock=false --ignore-scripts playwright@1.56.1
export NODE_PATH="$work/browser-tools/node_modules"
bash scripts/ci-playwright.sh prepare
npm run start:vinext -- --host 127.0.0.1 --port 3000 --strictPort > "$out/local-runtime-log.txt" 2>&1 &
server=$!
ready=0
for attempt in $(seq 1 90); do
 if curl -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:3000/release-proof.json >/dev/null 2>&1; then ready=1; break; fi
 kill -0 "$server" 2>/dev/null || break
 sleep 2
done
test "$ready" = 1
status=0
if [ "$profile" = production-candidate ]; then
 bash scripts/ci-playwright.sh run tests/pkr-production-workspace.cjs candidate | tee "$out/runtime-checks.txt" || status=$?
 cp public/release-proof.json public/pkr-app/workspace-proof.json "$out/"
else
 bash scripts/ci-playwright.sh run tests/pkr-production-workspace.cjs | tee "$out/runtime-checks.txt" || status=$?
 cp public/release-proof.json public/pkr-app/review-proof.json "$out/"
fi
if [ -d artifacts/production-rehearsal ]; then cp -R artifacts/production-rehearsal "$out/"; fi
test "$status" = 0
if [ "$profile" = production-candidate ]; then
 node scripts/check-public-legal.cjs http://127.0.0.1:3000 | tee "$out/public-legal-checks.txt"
 node scripts/check-brand-image-runtime.cjs | tee "$out/brand-runtime-checks.txt"
 test -x node_modules/.bin/cf
 node -e 'if(require("./node_modules/cf/package.json").version!=="1.4.0")throw Error("Unreviewed CLI")'
 node_modules/.bin/cf deploy --prebuilt --dry-run --no-provision 2>&1 | tee "$out/prebuilt-dry-run.txt"
 python3 scripts/package-production-candidate.py package .cloudflare/output/v1 "$out/inventory.json" "$out" "$RUNNER_TEMP/pkr-production-candidate-package"
else
 echo 'PASS credential-free production rehearsal; no publishable output retained'
fi
