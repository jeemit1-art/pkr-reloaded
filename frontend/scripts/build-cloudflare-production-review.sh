#!/usr/bin/env bash
# Local-only production compatibility. No package, deployment, or provider credential.
# This script intentionally cannot publish Workers or change DNS.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test "${GITHUB_REF:-}" = refs/heads/development/pkr-cloudflare-production-review-20261225
test "${CI:-}" = true
test -n "${RUNNER_TEMP:-}"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
export PKR_SOURCE_TREE="$(git rev-parse HEAD^{tree})"
test "$#" -eq 0
export PKR_PACKAGE_PROFILE=production-review
test -z "${PKR_BRANDED_STAGE_BUILD:-}${PKR_CLOUDFLARE_PRODUCTION_REVIEW:-}"
test -z "${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_API_KEY:-}${VERCEL_TOKEN:-}${STRIPE_SECRET_KEY:-}${JWT_SECRET:-}${GOOGLE_CLIENT_SECRET:-}"
unset VERCEL_ENV VERCEL_GIT_COMMIT_SHA
work="$(mktemp -d "$RUNNER_TEMP/pkr-cloudflare-candidate.XXXXXX")"
out="$RUNNER_TEMP/pkr-cloudflare-production-review"
mkdir -p "$out"
server=""
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
# Archive committed source; never carry developer .env files or untracked config.
git ls-files --error-unmatch frontend/cloudflare/package-lock.json >/dev/null
git archive HEAD | tar -x -C "$work"
cd "$work/frontend"
test ! -f .env && test ! -f .env.local && test ! -f .env.production && test ! -f .env.production.local
node tests/cloudflare-build-config.cjs
python3 tests/cloudflare-reviewed-lock.py
python3 tests/cloudflare-stage-package.py
python3 tests/cloudflare-stage-restore.py
python3 tests/cloudflare-branded-stage-package.py
python3 tests/cloudflare-stage-publish.py
node ../worker/scripts/test-stage-public-probe.cjs
node tests/cloudflare-hosted-stage.cjs
node scripts/cloudflare-build-config.cjs production-review-env > "$work/staging.env"
source "$work/staging.env"
# The inspected candidate graph has a clean audit. Restore the exact bytes;
# never repeat resolution after review. The original Next lock is unchanged.
node scripts/patch-cloudflare-dependencies.cjs
rm -f package-lock.json
test ! -d node_modules
# The audited lock is part of this exact Git tree, not an expiring artifact.
python3 scripts/restore-cloudflare-reviewed-lock.py
cp package.json package-lock.json "$out/"
node scripts/patch-cloudflare-dependencies.cjs verify
npm ci --no-audit --no-fund
npx --no-install vinext check | tee "$out/compatibility-report.txt"
# Replace generated Worker config with the exact reviewed staging template.
node scripts/cloudflare-build-config.cjs production-review-config
# Run all existing prebuild gates and generate the identical app/brand
# assets and source metadata as the Next.js/Vercel build.
npm run prebuild
# Retain the exact reviewed dependency graph even if audit or build fails.
cp package.json package-lock.json cloudflare.config.ts "$out/"
for file in vite.config.ts next.config.mjs postcss.config.cjs tailwind.config.cjs tsconfig.json; do
  if [ -f "$file" ]; then cp "$file" "$out/"; fi
done
cp public/release-proof.json "$out/"
(cd "$out" && sha256sum package.json package-lock.json cloudflare.config.ts > SHA256SUMS.txt)
audit_status=0
npm audit --audit-level=high --json > "$out/dependency-audit.json" || audit_status=$?
node -e 'const a=require(process.env.RUNNER_TEMP+"/pkr-cloudflare-production-review"+"/dependency-audit.json");if(!a.metadata?.vulnerabilities)throw Error("Missing audit result");console.log("Cloudflare audit: "+JSON.stringify(a.metadata.vulnerabilities));for(const [name,v] of Object.entries(a.vulnerabilities||{}))console.log(name+": "+v.severity+" "+v.range+" at "+v.nodes.join(", "));'
test "$audit_status" = 0
npm run build:vinext 2>&1 | tee "$out/build-log.txt"
python3 scripts/package-cloudflare-stage.py snapshot --root .cloudflare/output/v1 --snapshot "$out/compiled-output-inventory.json"
# The preview runs the compiled Cloudflare Worker in the local runtime.
npm run start:vinext -- --host 127.0.0.1 --port 3000 --strictPort > "$out/local-runtime-log.txt" 2>&1 &
server=$!
ready=0
for attempt in $(seq 1 90); do
  if curl -fsS --connect-timeout 2 --max-time 5 http://127.0.0.1:3000/release-proof.json >/dev/null 2>&1; then ready=1; break; fi
  kill -0 "$server" 2>/dev/null || break
  sleep 2
done
if [ "$ready" != 1 ]; then
  echo "Cloudflare preview failed to serve its release proof on the fixed IPv4 loopback port." >&2
  tail -n 100 "$out/local-runtime-log.txt" >&2
  exit 1
fi
node scripts/check-cloudflare-production-review.cjs | tee "$out/runtime-checks.txt"
node scripts/check-public-legal.cjs http://127.0.0.1:3000 | tee "$out/public-legal-checks.txt"
# Keep the browser harness separate from the candidate dependency graph.
browser="$work/browser-tools"
npm install --prefix "$browser" --no-save --package-lock=false --ignore-scripts playwright@1.56.1
for source in /etc/apt/sources.list.d/*; do
  if [ -f "$source" ] && grep -q 'packages.microsoft.com' "$source"; then sudo mv "$source" "$source.disabled"; fi
done
node "$browser/node_modules/playwright/cli.js" install --with-deps chromium webkit
export NODE_PATH="$browser/node_modules"
for suite in commercial-journey-browser app-experience app-release-updates; do
  node "tests/$suite.cjs" 2>&1 | tee "$out/$suite.txt"
done
# Evidence only: no executable Worker files or deployment artifacts are retained.
node -e 'const fs=require("node:fs");const p=process.env.RUNNER_TEMP+"/pkr-cloudflare-production-review";const proof=JSON.parse(fs.readFileSync(p+"/release-proof.json"));if(proof.environment!=="production"||proof.api_origin!=="https://api.mypkr.app"||proof.review_only!==true||proof.commit!==process.env.GITHUB_SHA)throw Error("Wrong local-only review proof");fs.writeFileSync(p+"/candidate-evidence.json",JSON.stringify({schema:1,sourceSha:process.env.GITHUB_SHA,sourceTree:process.env.PKR_SOURCE_TREE,runId:process.env.GITHUB_RUN_ID,localRuntimeVerified:true,syntheticBrowserSuites:["commercial-journey-browser","app-experience","app-release-updates"],reviewOnly:true,deployable:false,remoteDeployment:false,commercialApproval:false},null,2)+"\n")'
echo "PASS local-only production compatibility. No deployment package or provider mutation."
