#!/usr/bin/env bash
# Only the explicitly approved private macOS CI job calls this script.
# This is a simulator .app archive, not an IPA or TestFlight distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
test "${CI:-}" = true
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${EXPO_PUBLIC_API_URL:-}" = https://pkr-reloaded-worker-staging.jeemit1.workers.dev
test -z "${PKR_RELEASE_CHANNEL:-}"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -n "${RUNNER_TEMP:-}"
npm test
npm ci --no-audit --no-fund
node scripts/verify-reviewed-lock.mjs
npx --no-install expo install --check
npm run typecheck
npm audit --omit=dev --audit-level=high
npx --no-install expo config --type public --json > "$RUNNER_TEMP/pkr-ios-sim-config.json"
node -e 'const c=require(process.env.RUNNER_TEMP+"/pkr-ios-sim-config.json");if(c.name!=="PKR Test"||c.ios.bundleIdentifier!=="app.mypkr.mobile.staging"||c.extra.environment!=="staging")throw Error("Simulator isolation failed")'
npx --no-install expo prebuild --platform ios --no-install --clean
node scripts/verify-reviewed-lock.mjs
(cd ios && pod install)
workspace="$(find ios -maxdepth 1 -name '*.xcworkspace' -print)"
test -d "$workspace"
scheme="$(basename "$workspace" .xcworkspace)"
xcodebuild -workspace "$workspace" -scheme "$scheme" -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath "$RUNNER_TEMP/pkr-ios-derived" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
app="$(find "$RUNNER_TEMP/pkr-ios-derived/Build/Products/Release-iphonesimulator" -maxdepth 1 -name '*.app' -print)"
test -d "$app"
test -f "$app/main.jsbundle"
plist="$app/Info.plist"
exe="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")"
test -x "$app/$exe"
plutil -convert json -o "$RUNNER_TEMP/pkr-ios-info.json" "$plist"
lipo -archs "$app/$exe" > "$RUNNER_TEMP/pkr-ios-architectures.txt"
out="$RUNNER_TEMP/pkr-ios-simulator"
mkdir -p "$out"
ditto -c -k --keepParent "$app" "$out/PKR-Test-iOS-simulator.zip"
node scripts/native-build-evidence.mjs simulator "$out/build-evidence.json" "$out/PKR-Test-iOS-simulator.zip" "$RUNNER_TEMP/pkr-ios-info.json" "$RUNNER_TEMP/pkr-ios-architectures.txt"
(cd "$out" && shasum -a 256 PKR-Test-iOS-simulator.zip > SHA256SUMS.txt)
printf '%s\n' 'Private unsigned iOS simulator build only. Not installable on an iPhone. Not reviewed, signed or accepted for store distribution. Use fictional staging accounts only.' > "$out/READ-ME.txt"
