"""Read-only, fail-closed Android build scope and actual APK evidence checks.

A web-only branded staging request may avoid re-compiling a verified identical
native input tree. Commercial acceptance still requires an actual exact-source
APK build (PR or explicit dispatch), not a scoped green workflow.
"""
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.parse
import urllib.request

REPO = "jeemit1-art/pkr-reloaded"
REPO_ID = 1172349094
BRANCH = "release/pkr-store-beta-preflight-20261211"
WORKFLOW = ".github/workflows/native-android-pilot.yml"
REQUEST = ".github/pkr-branded-frontend-update.json"
IMPACT = ".github/pkr-web-native-impact.json"
ARTIFACT = "PKR-Android-staging-pilot"
SHA = re.compile(r"[a-f0-9]{40}")
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")
REQUIRED_STEPS = (
    "Verify committed reviewed native dependency lock",
    "Validate native source and isolated configuration",
    "Generate Android native project",
    "Compile standalone Android staging APK",
    "Sign a disposable staging-only APK and verify package",
    "Retain signed private staging APK",
)
INPUTS = ("native", "worker/src", "worker/migrations", "worker/package.json",
          "worker/package-lock.json", "worker/wrangler.staging.toml",
          "frontend/src/lib")
SAFE_FILES = {REQUEST, IMPACT, WORKFLOW,
    ".github/workflows/native-ci-policy.yml",
    "worker/scripts/pkr_native_ci.py",
    "worker/scripts/test-native-ci-policy.py",
    "worker/scripts/check-launch-readiness.py",
    "worker/scripts/test-launch-readiness.py",
    "frontend/scripts/publish-branded-stage.py",
    "frontend/scripts/update-branded-stage-frontend.py",
    "docs/PKR_CI_DEVELOPMENT_AND_RELEASE.md"}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def valid_sha(value):
    return isinstance(value, str) and SHA.fullmatch(value) is not None

def git(*args):
    return subprocess.check_output(["git", *args], text=True,
        stderr=subprocess.DEVNULL, timeout=30).strip()

def changed(git_fn, base, head, *paths):
    return set(git_fn("diff", "--name-only", base, head, "--", *paths).splitlines())

def ancestor(git_fn, base, head):
    try:
        git_fn("merge-base", "--is-ancestor", base, head)
        return True
    except (OSError, ValueError, subprocess.SubprocessError):
        return False

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def api(token):
    require(isinstance(token, str) and bool(token), "GitHub read token required")
    def read(path):
        require(path.startswith("/") and not path.startswith("//"), "Invalid GitHub path")
        request = urllib.request.Request("https://api.github.com/repos/" + REPO + path,
            headers={"Authorization": "Bearer " + token,
                     "Accept": "application/vnd.github+json",
                     "X-GitHub-Api-Version": "2022-11-28",
                     "Cache-Control": "no-cache"})
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=25) as response:
            data = response.read(4*1024*1024+1)
        require(len(data) <= 4*1024*1024, "GitHub inventory too large")
        return json.loads(data)
    return read

def positive(n):
    return type(n) is int and n > 0

def run_matches(run, sha, events):
    return (isinstance(run, dict) and valid_sha(sha) and run.get("head_sha") == sha
        and run.get("head_branch") == BRANCH and run.get("path") == WORKFLOW
        and run.get("event") in events and run.get("status") == "completed"
        and run.get("conclusion") == "success" and positive(run.get("id"))
        and positive(run.get("run_attempt"))
        and (run.get("repository") or {}).get("full_name") == REPO
        and (run.get("head_repository") or {}).get("full_name") == REPO)

def full_apk(run, read):
    """Require the real compile/sign/upload steps and exact retained APK identity."""
    sha = run.get("head_sha")
    if not run_matches(run, sha, ("pull_request", "workflow_dispatch")):
        return None
    run_id, attempt = run["id"], run["run_attempt"]
    doc = read("/actions/runs/%s/attempts/%s/jobs?per_page=100" % (run_id, attempt))
    jobs = doc.get("jobs")
    if not isinstance(jobs, list) or doc.get("total_count") != len(jobs) or len(jobs) > 100:
        return None
    found = [j for j in jobs if j.get("name") == "staging-apk"]
    if len(found) != 1:
        return None
    job = found[0]
    if (job.get("run_id") != run_id or job.get("run_attempt") != attempt
        or job.get("head_sha") != sha or job.get("status") != "completed"
        or job.get("conclusion") != "success"):
        return None
    steps = job.get("steps")
    if not isinstance(steps, list):
        return None
    for name in REQUIRED_STEPS:
        matches = [s for s in steps if s.get("name") == name]
        if len(matches) != 1 or matches[0].get("status") != "completed" or matches[0].get("conclusion") != "success":
            return None
    doc = read("/actions/runs/%s/artifacts?per_page=100" % run_id)
    rows = doc.get("artifacts")
    if not isinstance(rows, list) or doc.get("total_count") != len(rows) or len(rows) > 100:
        return None
    found = [a for a in rows if a.get("name") == ARTIFACT and a.get("expired") is False]
    if len(found) != 1:
        return None
    a = found[0]
    identity = a.get("workflow_run") or {}
    if (not positive(a.get("id")) or not positive(a.get("size_in_bytes"))
        or not isinstance(a.get("digest"), str) or not DIGEST.fullmatch(a["digest"])
        or identity.get("id") != run_id or identity.get("repository_id") != REPO_ID
        or identity.get("head_repository_id") != REPO_ID
        or identity.get("head_sha") != sha or identity.get("head_branch") != BRANCH):
        return None
    return {"sha": sha, "run": run_id, "attempt": attempt,
            "artifact": a["id"], "digest": a["digest"]}

def run_list(read, event, sha=None):
    query = {"branch": BRANCH, "event": event, "status": "success", "per_page": 30}
    if sha is not None:
        query["head_sha"] = sha
    doc = read("/actions/workflows/native-android-pilot.yml/runs?" + urllib.parse.urlencode(query))
    rows = doc.get("workflow_runs")
    require(isinstance(rows, list) and len(rows) <= 30, "Invalid Android workflow inventory")
    return rows

def web_only_request(head, git_fn=git):
    """Only the existing branded frontend request, and only explicitly safe changes."""
    if not valid_sha(head):
        return False
    parent = git_fn("rev-parse", head+"^")
    if not valid_sha(parent) or changed(git_fn, parent, head) != {REQUEST}:
        return False
    q = json.loads(git_fn("show", head+":"+REQUEST))
    baseline = (q.get("previous_frontend") or {}).get("sha")
    api_sha = (q.get("previous_api") or {}).get("sha")
    if (q.get("schema") != 1 or q.get("operation") != "update_existing_branded_frontend_only"
        or q.get("base_sha") != parent or q.get("branch") != BRANCH
        or q.get("target") != "pkr-reloaded-frontend-branded-staging"
        or q.get("requires_environment_review") is not True
        or any(q.get(k) is not False for k in ("allow_production","allow_api_publish","allow_billing","allow_domain_changes"))
        or not valid_sha(baseline) or not valid_sha(api_sha) or baseline == head
        or not ancestor(git_fn, baseline, head) or not ancestor(git_fn, api_sha, head)
        or changed(git_fn, baseline, head, *INPUTS)
        or changed(git_fn, api_sha, head, *INPUTS[1:6])):
        return False
    files = changed(git_fn, baseline, head)
    # Automatically classify only browser CSS/tests and these named CI files.
    # TSX changes require a committed, exact-path native-impact review.
    other = {p for p in files if p not in SAFE_FILES
        and not (p.startswith("frontend/src/") and p.endswith(".css"))
        and not (p.startswith("frontend/tests/") and p.endswith(".cjs"))}
    if not other:
        return True
    if IMPACT not in files or any(not p.endswith(".tsx")
        or not p.startswith(("frontend/src/app/", "frontend/src/components/")) for p in other):
        return False
    review = json.loads(git_fn("show", head+":"+IMPACT))
    if not isinstance(review, dict):
        return False
    return (review.get("schema") == 1 and review.get("baseline_sha") == baseline
        and review.get("impact") == "web_only"
        and review.get("native_features_unchanged") is True
        and isinstance(review.get("reviewed_paths"), list)
        and review["reviewed_paths"] == sorted(other)
        and isinstance(review.get("reason"), str) and 30 <= len(review["reason"].strip()) <= 2000
        and isinstance(review.get("native_parity_review"), str)
        and 30 <= len(review["native_parity_review"].strip()) <= 2000)

def reusable_apk(head, read, git_fn=git):
    if not web_only_request(head, git_fn):
        return None
    # Look backwards through recent retained actual builds. A prior scoped
    # success is never mistaken for an APK. Expired/ambiguous evidence rebuilds.
    examined = 0
    for run in run_list(read, "pull_request"):
        sha = run.get("head_sha")
        if (sha == head or not run_matches(run, sha, ("pull_request",))
            or not ancestor(git_fn, sha, head) or changed(git_fn, sha, head, *INPUTS)):
            continue
        examined += 1
        if examined > 8:
            break
        proof = full_apk(run, read)
        if proof:
            return proof
    return None

def exact_commercial_apk(head, pr_run, read):
    """A green web-scope workflow alone can never satisfy commercial release."""
    require(valid_sha(head) and positive(pr_run), "Exact native candidate required")
    run = read("/actions/runs/"+str(pr_run))
    if run.get("id") == pr_run and run_matches(run, head, ("pull_request",)):
        proof = full_apk(run, read)
        if proof:
            return proof
    for run in run_list(read, "workflow_dispatch", head):
        if run_matches(run, head, ("workflow_dispatch",)):
            proof = full_apk(run, read)
            if proof:
                return proof
    raise ValueError("Commercial release requires an actual APK compiled and signed for this exact staging SHA. Run the private Android workflow manually on that candidate.")

def pr_scope(env, event, read, git_fn=git):
    pr = event.get("pull_request") or {}
    head_info, base = pr.get("head") or {}, pr.get("base") or {}
    head = head_info.get("sha")
    if (env.get("GITHUB_REPOSITORY") != REPO or env.get("GITHUB_EVENT_NAME") != "pull_request"
        or head_info.get("ref") != BRANCH or base.get("ref") != "main"
        or (head_info.get("repo") or {}).get("full_name") != REPO
        or (base.get("repo") or {}).get("full_name") != REPO
        or not valid_sha(head)
        or git_fn("rev-parse", "HEAD^{tree}") != git_fn("rev-parse", head+"^{tree}")):
        return None
    branch = read("/branches/"+urllib.parse.quote(BRANCH, safe=""))
    if branch.get("protected") is not True or (branch.get("commit") or {}).get("sha") != head:
        return None
    return reusable_apk(head, read, git_fn)

def main():
    env = os.environ
    proof = None
    try:
        if env.get("GITHUB_EVENT_NAME") == "pull_request":
            event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
            proof = pr_scope(env, event, api(env.get("PKR_NATIVE_CI_READ_TOKEN","")))
    except Exception:
        # Missing history, API access, artifacts or uncertainty means rebuild,
        # not an exception or silently accepted native release.
        proof = None
        print("Native scope could not be independently verified; retaining full APK build.")
    with open(env["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
        f.write("reuse="+("true" if proof else "false")+"\n")
    with open(env["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as f:
        if proof:
            f.write("### Web-only staging: native APK reuse\n"
                "Native and shared API inputs are unchanged; verified prior private APK: "
                +json.dumps(proof,sort_keys=True)+"\n"
                "No new APK, physical-device acceptance, store signing or commercial approval is asserted. "
                "Exact current native TypeScript and both JS bundles remain required. "
                "Commercial release still requires a full APK at the exact accepted SHA.\n")
        else:
            f.write("### Native APK: full build required\nNo eligible verified web-only reuse; retain all native build and signing checks.\n")
    print("PASS Android scope: "+("verified earlier APK; web staging only" if proof else "full build"))

if __name__ == "__main__":
    main()
