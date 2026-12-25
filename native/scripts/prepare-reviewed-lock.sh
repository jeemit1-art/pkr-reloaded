#!/usr/bin/env bash
# Read-only CI bootstrap, transitional until exact reviewed package-lock.json
# is committed. Never regenerate an unreviewed graph when an artifact expires.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f package-lock.json ]; then
  test "${CI:-}" = true
  test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
  test -n "${GH_TOKEN:-}"
  test -n "${RUNNER_TEMP:-}"
  archive="$(mktemp "$RUNNER_TEMP/pkr-reviewed-lock.XXXXXX")"
  trap 'rm -f "$archive"' EXIT
  artifact="$(node -e 'const r=require("./package-lock.review.json");if(r.repository!=="jeemit1-art/pkr-reloaded"||!Number.isSafeInteger(r.artifactId)||r.artifactId<1)throw Error("Invalid pinned artifact");process.stdout.write(String(r.artifactId))')"
  # GitHub's artifact endpoint redirects to a signed archive URL. The
  # standard GitHub client follows it; never print the URL or token.
  gh api --method GET "repos/jeemit1-art/pkr-reloaded/actions/artifacts/$artifact/zip" > "$archive"
  python3 scripts/restore-reviewed-lock.py --archive "$archive"
fi
node scripts/verify-reviewed-lock.mjs
