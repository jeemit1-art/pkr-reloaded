#!/usr/bin/env bash
# An isolated, credential-free compatibility candidate, not a deployment.
# This script intentionally cannot publish Workers or change DNS.
set -euo pipefail
cd "$(dirname "$0")/../.."
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test "${CI:-}" = true
test -n "${RUNNER_TEMP:-}"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
export PKR_SOURCE_TREE="$(git rev-parse HEAD^{tree})"
profile="${1:-legacy}"
case "$profile" in
 legacy) test -z "${PKR_BRANDED_STAGE_BUILD:-}"; env_mode=stage-env; suffix="" ;;
 branded) test -z "${PKR_BRANDED_STAGE_BUILD:-}"; env_mode=stage-branded-env; suffix="-branded" ;;
 *) echo "Invalid staging package profile" >&2; exit 1 ;;
esac
export PKR_PACKAGE_PROFILE="$profile"
test -z "${CLOUDFLARE_API_TOKEN:-}${CLOUDFLARE_API_KEY:-}${VERCEL_TOKEN:-}${STRIPE_SECRET_KEY:-}${JWT_SECRET:-}${GOOGLE_CLIENT_SECRET:-}"
unset VERCEL_ENV VERCEL_GIT_COMMIT_SHA
work="$(mktemp -d "$RUNNER_TEMP/pkr-cloudflare-candidate.XXXXXX")"
out="$RUNNER_TEMP/pkr-cloudflare-review$suffix"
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
node scripts/cloudflare-build-config.cjs "$env_mode" > "$work/staging.env"
source "$work/staging.env"
# Keep the browser client separate from the audited candidate graph.
browser="$work/browser-tools"
npm install --prefix "$browser" --no-save --package-lock=false --ignore-scripts playwright@1.56.1
export NODE_PATH="$browser/node_modules"
node tests/ci-playwright-contract.cjs
bash scripts/ci-playwright.sh prepare | tee "$out/browser-runtime.txt"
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
node scripts/cloudflare-build-config.cjs stage-config
# Run all existing prebuild gates and generate the identical app/brand
# assets and source metadata as the Next.js/Vercel build.
npm run prebuild
# Add the separately scoped review document to the branded staging assets only.
# The normal runtime and all of its routes remain unchanged.
if [ "$profile" = branded ] && [ -f ../frontend-clean/staging/build.mjs ]; then
  node ../frontend-clean/staging/build.mjs
fi
# Retain the exact reviewed dependency graph even if audit or build fails.
cp package.json package-lock.json cloudflare.config.ts "$out/"
for file in vite.config.ts next.config.mjs postcss.config.cjs tailwind.config.cjs tsconfig.json; do
  if [ -f "$file" ]; then cp "$file" "$out/"; fi
done
cp public/release-proof.json "$out/"
(cd "$out" && sha256sum package.json package-lock.json cloudflare.config.ts > SHA256SUMS.txt)
audit_status=0
npm audit --audit-level=high --json > "$out/dependency-audit.json" || audit_status=$?
node -e 'const a=require(process.env.RUNNER_TEMP+"/pkr-cloudflare-review"+(process.env.PKR_PACKAGE_PROFILE==="branded"?"-branded":"")+"/dependency-audit.json");if(!a.metadata?.vulnerabilities)throw Error("Missing audit result");console.log("Cloudflare audit: "+JSON.stringify(a.metadata.vulnerabilities));for(const [name,v] of Object.entries(a.vulnerabilities||{}))console.log(name+": "+v.severity+" "+v.range+" at "+v.nodes.join(", "));'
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
node scripts/check-cloudflare-runtime.cjs | tee "$out/runtime-checks.txt"
node scripts/check-public-legal.cjs http://127.0.0.1:3000 | tee "$out/public-legal-checks.txt"
# Reuse the prepared browser image; the compiled Worker stays on host loopback.
# Run every independent suite, but never emit a package if any suite fails.
browser_failures=()
node tests/fixture-https-transport.cjs | tee "$out/fixture-transport.txt"
node tests/fixture-request-drain.cjs | tee "$out/fixture-request-drain.txt"
for suite in commercial-journey-browser app-experience app-release-updates scheduled-game-start-browser; do
  if ! bash scripts/ci-playwright.sh run "tests/$suite.cjs" 2>&1 | tee "$out/$suite.txt"; then
    browser_failures+=("$suite")
  fi
done
# Acceptance of the actual compiled same-origin review mount, with synthetic API fixtures.
if [ "$profile" = branded ] && [ -f tests/pkr-staging-review.cjs ]; then
  if ! bash scripts/ci-playwright.sh run tests/pkr-staging-review.cjs 2>&1 | tee "$out/pkr-staging-review.txt"; then
    browser_failures+=("pkr-staging-review")
  fi
  mkdir -p "$out/staging-review-screens"
  if compgen -G 'artifacts/staging-review/*.png' >/dev/null; then
    cp artifacts/staging-review/*.png "$out/staging-review-screens/"
  else
    browser_failures+=("pkr-staging-review-screenshot-evidence")
  fi
fi
if [ -d ../artifacts/app-experience ]; then
  mkdir -p "$out/app-experience-screens"
  cp -r ../artifacts/app-experience/. "$out/app-experience-screens/"
fi
if (( ${#browser_failures[@]} )); then
  printf 'FAILED browser suite: %s\n' "${browser_failures[@]}" >&2
  exit 1
fi
node -e 'const fs=require("node:fs");const crypto=require("node:crypto");const branded=process.env.PKR_PACKAGE_PROFILE==="branded";const dir=process.env.RUNNER_TEMP+"/pkr-cloudflare-review"+(branded?"-branded":"");const hash=name=>crypto.createHash("sha256").update(fs.readFileSync(dir+"/"+name)).digest("hex");const proof={schema:1,sourceSha:process.env.GITHUB_SHA,prHeadSha:process.env.PKR_PR_HEAD_SHA||process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,adapter:"vinext@1.4.9",target:branded?"pkr-reloaded-frontend-branded-staging":"pkr-reloaded-frontend-staging",lockSha256:hash("package-lock.json"),configSha256:hash("cloudflare.config.ts"),localRuntimeVerified:true,syntheticBrowserSuites:["commercial-journey-browser","app-experience","app-release-updates"],remoteDeployment:false,commercialApproval:false,...(branded?{stageProfile:"branded",apiOrigin:"https://api-staging.mypkr.app"}:{})};fs.writeFileSync(dir+"/candidate-evidence.json",JSON.stringify(proof,null,2)+"\n")'
# Build once and validate the exact prebuilt output without credentials.
# The audited cf CLI is already present in the restored lock; do not fetch
# another CLI, provision resources, rebuild, or upload a Worker.
test -x node_modules/.bin/cf
node -e 'const p=require("./node_modules/cf/package.json");if(p.version!=="1.4.0")throw Error("Unreviewed cf CLI")'
node_modules/.bin/cf deploy --prebuilt --dry-run --no-provision 2>&1 | tee "$out/prebuilt-dry-run.txt"
python3 scripts/package-cloudflare-stage.py package --root .cloudflare/output/v1 --snapshot "$out/compiled-output-inventory.json" --evidence "$out/candidate-evidence.json" --output "$RUNNER_TEMP/pkr-cloudflare-stage-package$suffix" --profile "$profile"
# Independently restore the retained archive in a fresh directory and verify all
# file bytes before handing it to the protected deployment review.
package="$RUNNER_TEMP/pkr-cloudflare-stage-package$suffix"
digest="$(sha256sum "$package/cloudflare-build-output-v1.tar.gz" | cut -d ' ' -f1)"
python3 scripts/verify-cloudflare-stage-package.py --package "$package" --output "$work/verified-stage-output" --source "$GITHUB_SHA" --head "${PKR_PR_HEAD_SHA:-$GITHUB_SHA}" --tree "$PKR_SOURCE_TREE" --run "$GITHUB_RUN_ID" --archive-sha256 "$digest" --profile "$profile" | tee "$out/package-restore-check.txt"
