#!/usr/bin/env bash
# Only synthetic browser tests. Never build, deploy, mount the Docker socket,
# forward provider credentials, or install host operating system packages.
set -euo pipefail
test "${CI:-}" = true
test "${GITHUB_REPOSITORY:-}" = jeemit1-art/pkr-reloaded
test -n "${RUNNER_TEMP:-}"
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
cd "$root/frontend"
image="mcr.microsoft.com/playwright:v1.56.1-noble"
scratch="$RUNNER_TEMP/pkr-playwright-tmp"
mkdir -p "$scratch/pkr-home"
# Resolve a single pulled image ID for this job. No implicit pulls during tests.
if [[ "${1:-}" == prepare ]]; then
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    timeout --kill-after=15s 360s docker pull "$image"
  fi
  docker image inspect --format '{{.Id}} {{json .RepoDigests}}' "$image"
  shift
  test "$#" = 0
  set -- smoke
fi
image_id="$(docker image inspect --format '{{.Id}}' "$image")"
[[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]]
# Keep the source and isolated test output accessible at their original paths.
# The host-local server continues to listen on 127.0.0.1; host networking
# preserves existing fixture URLs without a production-facing endpoint.
options=(--rm --init --pull=never --network host --ipc host
  --user "$(id -u):$(id -g)" --security-opt no-new-privileges
  --mount "type=bind,source=$root,target=$root"
  --mount "type=bind,source=$scratch,target=/tmp"
  --workdir "$root/frontend"
  --env HOME=/tmp/pkr-home --env CI=true
  --env PLAYWRIGHT_BROWSERS_PATH=/ms-playwright)
# Explicit public configuration only. Never pass the entire host environment.
for key in GITHUB_SHA NEXT_PUBLIC_PKR_ENV NEXT_PUBLIC_API_URL VERCEL_ENV PKR_BRANDED_STAGE_BUILD; do
  if [[ -v "$key" ]]; then options+=(--env "$key"); fi
done
if [[ -n "${NODE_PATH:-}" ]]; then
  case "$NODE_PATH" in "$root"/*) options+=(--env NODE_PATH);; *) echo 'Browser harness must be inside the reviewed workspace' >&2; exit 1;; esac
fi
case "${1:-}" in
  smoke)
    test "$#" = 1
    # Validate the version-matched JS client and both actual browser engines
    # before spending runner minutes compiling the application.
    docker run "${options[@]}" "$image_id" node -e '
      const assert=require("node:assert/strict"),http=require("node:http");
      const {chromium,webkit}=require("playwright");
      assert.equal(require("playwright/package.json").version,"1.56.1");
      (async()=>{const server=http.createServer((q,r)=>r.end("PKR browser runtime ready"));
      await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)});
      try{for(const engine of [chromium,webkit]){
        const browser=await engine.launch({headless:true});
        try{const page=await browser.newPage();await page.goto("http://127.0.0.1:"+server.address().port);assert.equal(await page.locator("body").innerText(),"PKR browser runtime ready");}
        finally{await browser.close()}
        console.log("PASS preinstalled "+engine.name());
      }}finally{await new Promise(ok=>server.close(ok))}})().catch(e=>{console.error(e);process.exitCode=1})'
    ;;
  run)
    shift
    test "$#" -ge 1
    [[ "$1" =~ ^(tests|scripts)/[a-zA-Z0-9_-]+\.cjs$ ]]
    test -f "$1"
    docker run "${options[@]}" "$image_id" node "$@"
    ;;
  *) echo 'Usage: ci-playwright.sh prepare | smoke | run tests/name.cjs' >&2; exit 1 ;;
esac
