#!/usr/bin/env bash
# An isolated, credential-free compatibility candidate, not a deployment.
# This script intentionally cannot publish Workers or change DNS.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test "${CI:-}" = true
test -n "${RUNNER_TEMP:-}"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -z "${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_API_KEY:-}${VERCEL_TOKEN:-}${STRIPE_SECRET_KEY:-}${JWT_SECRET:-}${GOOGLE_CLIENT_SECRET:-}"
unset VERCEL_ENV VERCEL_GIT_COMMIT_SHA
work="$(mktemp -d "$RUNNER_TEMP/pkr-cloudflare-candidate.XXXXXX")"
out="$RUNNER_TEMP/pkr-cloudflare-review"
mkdir -p "$out"
server=""
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
# Archive committed source; never carry developer .env files or untracked config.
git archive HEAD | tar -x -C "$work"
cd "$work/frontend"
test ! -f .env && test ! -f .env.local && test ! -f .env.production && test ! -f .env.production.local
node tests/cloudflare-build-config.cjs
node scripts/cloudflare-build-config.cjs stage-env > "$work/staging.env"
source "$work/staging.env"
npm ci --no-audit --no-fund
# Pin the reviewed candidate adapter. Transitive resolution and generated
# config are review artifacts, not an approved permanent deployment lock.
npm install --save-dev --save-exact --no-audit --no-fund vinext@1.4.9
npx --no-install vinext check | tee "$out/compatibility-report.txt"
# Preserve the existing CommonJS next.config.js when init adds Vite.
node -e 'const fs=require("node:fs");const p=JSON.parse(fs.readFileSync("package.json"));p.type="commonjs";fs.writeFileSync("package.json",JSON.stringify(p,null,2)+"\n")'
npx --no-install vinext init --platform=cloudflare --name pkr-reloaded-frontend-staging --cdn-cache=none --data-cache=none --image-optimization=none
node -e 'const l=require("./package-lock.json");if(l.packages?.["node_modules/vinext"]?.version!=="1.4.9")throw Error("Adapter version drift");if(!l.packages?.["node_modules/@cloudflare/vite-plugin"])throw Error("Missing Cloudflare Vite plugin")'
# Patch the exact vulnerable dependency release lines identified by the first
# audit. Keep the full audit mandatory; do not downgrade or force a fix.
node scripts/patch-cloudflare-dependencies.cjs
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
npm ci --no-audit --no-fund
node -e 'const l=require("./package-lock.json");if(l.packages?.["node_modules/vinext"]?.version!=="1.4.9")throw Error("Adapter version drift after remediation")'
# Replace generated Worker config with the exact reviewed staging template.
node scripts/cloudflare-build-config.cjs stage-config
# Run all existing prebuild gates and generate the identical app/brand
# assets and source metadata as the Next.js/Vercel build.
npm run prebuild
# Retain the exact reviewed dependency graph even if audit or build fails.
cp package.json package-lock.json cloudflare.config.ts "$out/"
for file in vite.config.ts vite.config.js vite.config.mts tsconfig.json; do
  if [ -f "$file" ]; then cp "$file" "$out/"; fi
done
cp public/release-proof.json "$out/"
(cd "$out" && sha256sum package.json package-lock.json cloudflare.config.ts > SHA256SUMS.txt)
npm audit --audit-level=high --json > "$out/dependency-audit.json"
npm run build:vinext 2>&1 | tee "$out/build-log.txt"
# The preview runs the compiled Cloudflare Worker in the local runtime.
npm run start:vinext -- --port 3000 > "$out/local-runtime-log.txt" 2>&1 &
server=$!
ready=0
for attempt in $(seq 1 90); do
  if curl -fsS http://127.0.0.1:3000/release-proof.json >/dev/null; then ready=1; break; fi
  kill -0 "$server" 2>/dev/null || break
  sleep 2
done
test "$ready" = 1
node scripts/check-cloudflare-runtime.cjs | tee "$out/runtime-checks.txt"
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
node -e 'const fs=require("node:fs");const crypto=require("node:crypto");const dir=process.env.RUNNER_TEMP+"/pkr-cloudflare-review";const hash=name=>crypto.createHash("sha256").update(fs.readFileSync(dir+"/"+name)).digest("hex");const proof={schema:1,sourceSha:process.env.GITHUB_SHA,prHeadSha:process.env.PKR_PR_HEAD_SHA||process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,adapter:"vinext@1.4.9",target:"pkr-reloaded-frontend-staging",lockSha256:hash("package-lock.json"),configSha256:hash("cloudflare.config.ts"),localRuntimeVerified:true,syntheticBrowserSuites:["commercial-journey-browser","app-experience","app-release-updates"],remoteDeployment:false,commercialApproval:false};fs.writeFileSync(dir+"/candidate-evidence.json",JSON.stringify(proof,null,2)+"\n")'
