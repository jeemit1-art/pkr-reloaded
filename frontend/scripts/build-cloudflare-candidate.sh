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
# The inspected candidate graph has a clean audit. Restore the exact bytes;
# never repeat resolution after review. The original Next lock is unchanged.
node scripts/patch-cloudflare-dependencies.cjs
rm -f package-lock.json
test ! -d node_modules
if [ -f cloudflare/package-lock.json ]; then
  python3 scripts/restore-cloudflare-reviewed-lock.py
else
  # Transitional read-only CI recovery; NOT permitted for a deployment.
  test -n "${GH_TOKEN:-}"
  artifact="$(node -e 'const r=require("./cloudflare/package-lock.review.json");if(r.repository!=="jeemit1-art/pkr-reloaded"||!Number.isSafeInteger(r.artifactId)||r.artifactId<1)throw Error("Invalid reviewed artifact");process.stdout.write(String(r.artifactId))')"
  gh api --method GET "repos/jeemit1-art/pkr-reloaded/actions/artifacts/$artifact/zip" > "$work/reviewed-lock.zip"
  unset GH_TOKEN
  python3 scripts/restore-cloudflare-reviewed-lock.py "$work/reviewed-lock.zip"
  rm "$work/reviewed-lock.zip"
fi
unset GH_TOKEN
cp package.json package-lock.json "$out/"
node scripts/patch-cloudflare-dependencies.cjs verify
# One-time handoff of only the non-secret, registry-verified npm dependency
# graph to the connected repository writer. No environment or other files.
# Emit numbered, bounded base64 lines and verify the exact blob again before
# tracking. Remove this handoff after permanent lock tracking.
if [ ! -f cloudflare/package-lock.json ]; then
  node -e 'const fs=require("node:fs"),crypto=require("node:crypto");const b=fs.readFileSync("package-lock.json"),m=require("./cloudflare/package-lock.review.json");if(crypto.createHash("sha256").update(b).digest("hex")!==m.lockSha256||b.length!==m.lockBytes)throw Error("Unreviewed handoff");const str=b.toString("base64");for(let i=0;i<str.length;i+=768)console.log("PKR_PUBLIC_LOCK "+String(i/768).padStart(4,"0")+" "+str.slice(i,i+768));console.log("PKR_PUBLIC_LOCK_END "+m.lockSha256+" "+b.length);'
fi
npm ci --no-audit --no-fund
npx --no-install vinext check | tee "$out/compatibility-report.txt"
# Replace generated Worker config with the exact reviewed staging template.
node scripts/cloudflare-build-config.cjs stage-config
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
node -e 'const a=require(process.env.RUNNER_TEMP+"/pkr-cloudflare-review/dependency-audit.json");if(!a.metadata?.vulnerabilities)throw Error("Missing audit result");console.log("Cloudflare audit: "+JSON.stringify(a.metadata.vulnerabilities));for(const [name,v] of Object.entries(a.vulnerabilities||{}))console.log(name+": "+v.severity+" "+v.range+" at "+v.nodes.join(", "));'
test "$audit_status" = 0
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
