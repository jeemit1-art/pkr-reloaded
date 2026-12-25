#!/usr/bin/env bash
# Native CI uses only the permanently committed, independently reviewed lock.
# Historical artifact restoration is an operator recovery tool, never CI fallback.
set -euo pipefail
cd "$(dirname "$0")/.."
git ls-files --error-unmatch -- package-lock.json >/dev/null
node scripts/verify-reviewed-lock.mjs
