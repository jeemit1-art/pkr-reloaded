#!/usr/bin/env python3
"""Read-only release outcome reporting (T01).

The release workflows keep their existing gates and publication commands. This
script consumes their existing local evidence; it does not contact a provider,
request approval, publish, or change a release. Missing proof is not success.
"""
import argparse
import ast
import base64
import hashlib
import io
import subprocess
import zipfile
import json
import os
from pathlib import Path
import re
import sys
import uuid

SHA = re.compile(r"[0-9a-f]{40}\Z")
OUTCOMES = {"success", "failure", "cancelled", "skipped"}
PUBLICATIONS = {"published", "partial", "detached", "rolled-back", "failed", "skipped", "unknown"}
VERIFICATIONS = {"verified", "unverified"}


def exact_uuid(value):
    if not isinstance(value, str):
        return False
    try:
        return str(uuid.UUID(value)) == value.lower()
    except ValueError:
        return False


def exact_version(value):
    # Existing provider helper active() returns both IDs, not a version string.
    return (isinstance(value, dict) and exact_uuid(value.get("deploymentId"))
            and exact_uuid(value.get("versionId")))


def classify_proof(kind, target, sha, publish_step, evidence):
    result = {"publication": "unknown", "verification": "unverified"}
    if publish_step in ("", "skipped"):
        return {**result, "publication": "skipped"}
    if publish_step in ("failure", "cancelled"):
        result["publication"] = "failed"
    if not isinstance(sha, str) or not SHA.fullmatch(sha) or not isinstance(evidence, dict):
        return result
    if kind == "code-only":
        if target not in ("production", "staging") or evidence.get("source") != sha or evidence.get("environment") != target:
            return result
        state = evidence.get("state")
        pair = exact_version(evidence.get("publishedApi")) and exact_version(evidence.get("publishedFrontend"))
        if state == "code_rollback_verified":
            return {**result, "publication": "rolled-back"}
        if state in ("api_published", "frontend_publish_requested", "frontend_published", "public_pair_verified", "code_rollback_requested"):
            result["publication"] = "partial"
        if (state == "public_pair_verified" and pair
                and evidence.get("routingPreserved") is True
                and all(evidence.get(key) is False for key in ("databaseMigration", "dnsChanged", "billingChanged"))
                and (target != "production" or evidence.get("originalRecordsPreserved") is True)):
            result["publication"] = "published"
            if publish_step == "success":
                result["verification"] = "verified"
        return result
    if kind == "legacy":
        if target != "production" or evidence.get("main") != sha:
            return result
        state = evidence.get("state")
        pair = exact_version(evidence.get("publishedApi")) and exact_version(evidence.get("publishedFrontend"))
        if state in ("detached_frontend_published", "detached_frontend_verified", "apex_attachment_requested"):
            result["publication"] = "detached" if pair else "partial"
        if state in ("apex_attached", "public_production_verified"):
            result["publication"] = "partial"
        if (state == "public_production_verified" and pair
                and evidence.get("domainChanged") is True
                and evidence.get("billingChanged") is False):
            result["publication"] = "published"
            if publish_step == "success":
                result["verification"] = "verified"
    return result


def read_evidence(path):
    """Consume only the expected JSON file, never print it or error contents."""
    try:
        path = Path(path)
        if not path.is_file() or path.stat().st_size > 2 * 1024 * 1024:
            return None
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        return None


def status(value):
    return {
        "success": "Passed",
        "failure": "Failed",
        "cancelled": "Cancelled",
        "skipped": "Skipped / not run",
    }.get(value, "Not evidenced")


def render_summary(kind, target, sha, build, test, gate, publish_job,
                   publication="unknown", verification="unverified",
                   entered=False):
    """Do not infer a live release from a successful workflow or job."""
    labels = {
        "candidate": ("Candidate build and embedded checks", "Independent artefact restore"),
        "code-only": ("Exact-source candidate readiness", "Release control tests"),
        "legacy": ("Exact candidate preflight", "Offline release-safety tests"),
    }
    build_label, test_label = labels[kind]
    publication = publication if publication in PUBLICATIONS else "unknown"
    verification = verification if verification in VERIFICATIONS else "unverified"
    if kind == "candidate" or target == "none":
        approval = "Not applicable (no publication in this run)"
        publish = "Not applicable"
        live = "Unverified - no publication in this run"
        target = "candidate only" if kind == "candidate" else "no publication target"
    else:
        approval = ("Protected environment job entered; reviewer identity not inspected"
                    if entered else "Not evidenced / protected job not entered")
        if kind == "code-only":
            approval += "; exact-source readiness: " + status(gate)
        if publish_job == "skipped":
            publish = "Skipped / not attempted"
        elif publish_job == "cancelled":
            publish = "Cancelled; provider state unverified"
        elif publish_job == "failure":
            publish = "Failed; " + {
                "rolled-back": "rollback verified by release script",
                "partial": "partial publication recorded",
                "detached": "detached frontend recorded",
                "published": "publication recorded, later failure",
            }.get(publication, "no complete publication proof")
        elif publish_job == "success":
            publish = {
                "published": "Published (existing release evidence)",
                "detached": "Detached frontend only; not live",
                "rolled-back": "Rolled back; candidate not live",
                "partial": "Partial publication; unverified",
                "skipped": "Skipped / not attempted",
                "failed": "Failed; no complete publication proof",
            }.get(publication, "Job passed; publication not evidenced")
        else:
            publish = "Not evidenced"
        complete = (target in ("production", "staging") and build == "success"
                    and test == "success" and (kind != "code-only" or gate == "success")
                    and publish_job == "success" and entered and publication == "published"
                    and verification == "verified" and isinstance(sha, str) and SHA.fullmatch(sha))
        if complete and target == "production":
            live = "**LIVE VERIFIED** - exact candidate public frontend/API; signed-in acceptance separate"
        elif complete and target == "staging":
            live = "Staging public pair verified; production unverified"
        else:
            live = "**UNVERIFIED** - no successful exact-source public release proof for this run"
    safe_sha = sha if isinstance(sha, str) and SHA.fullmatch(sha) else "unknown"
    return "\n".join((
        "## PKR release outcome (T01)", "", f"Target: **{target}** | Source: `{safe_sha}`", "",
        "| Stage | Observed outcome |", "|---|---|",
        f"| Build / artefact - {build_label} | {status(build)} |",
        f"| Test - {test_label} | {status(test)} |",
        f"| Approval / protection | {approval} |",
        f"| Publication | {publish} |", f"| Live verification | {live} |", "",
        "This summary does not authorise deployment or prove historical/current availability after this run."
    )) + "\n"



REPO = "jeemit1-art/pkr-reloaded"
REPO_ID = 1172349094
WORKFLOWS = {
    ".github/workflows/production-candidate.yml": "candidate",
    ".github/workflows/deploy-cloudflare-production.yml": "legacy",
    ".github/workflows/pkr-existing-cloudflare-results-release.yml": "code-only",
}
STAGING_BRANCH = "release/pkr-store-beta-preflight-20261211"


class EvidenceError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise EvidenceError(message)


def gh_get(path, binary=False):
    # Fixed GET endpoints only, no command expansion, no raw log/credential output.
    proc = subprocess.run(["gh", "api", "--method", "GET", path],
                          capture_output=True, timeout=30, check=False)
    require(proc.returncode == 0, "GitHub read failed; release remains unverified")
    if binary:
        return proc.stdout
    try:
        return json.loads(proc.stdout)
    except (ValueError, UnicodeError):
        raise EvidenceError("GitHub returned invalid JSON") from None


def exact_run(run, requested_id, allow_incomplete=False):
    require(type(requested_id) is int and requested_id > 0, "Invalid run identifier")
    require(isinstance(run, dict) and run.get("id") == requested_id, "Wrong run identity")
    require(run.get("path") in WORKFLOWS, "Unrecognised source workflow")
    require(run.get("repository", {}).get("id") == REPO_ID and
            run.get("head_repository", {}).get("id") == REPO_ID,
            "Run is not from the canonical PKR repository")
    require((run.get("status") == "completed" or allow_incomplete and run.get("status") in ("queued","in_progress","waiting","pending","requested")) and
            type(run.get("run_attempt")) is int and run["run_attempt"] > 0 and
            isinstance(run.get("head_sha"), str) and SHA.fullmatch(run["head_sha"]),
            "Source run is not a completed exact candidate")
    return run


def exact_jobs(document, run):
    rows = document.get("jobs", [])
    require(isinstance(rows, list) and document.get("total_count") == len(rows) <= 100,
            "Incomplete job inventory")
    require(all(isinstance(j, dict) and isinstance(j.get("name"), str) and
                j.get("run_id") == run["id"] and j.get("head_sha") == run["head_sha"]
                and j.get("run_attempt") == run["run_attempt"] and
                j.get("status") == "completed" for j in rows), "Wrong job identity or attempt")
    require(len({j["name"] for j in rows}) == len(rows), "Ambiguous job names")
    return {j["name"]: j for j in rows}


def expected_artifact(kind, target):
    if kind == "legacy" and target == "production":
        return "pkr-production-cutover-evidence", "pkr-prod-publish/rollout-evidence.json"
    if kind == "code-only" and target in ("production", "staging"):
        return f"pkr-existing-{target}-release-evidence", "pkr-code-only-evidence.json"
    return None, None


def exact_proof(read, run, kind, target):
    name, filename = expected_artifact(kind, target)
    if not name or run["run_attempt"] != 1:
        # The existing release evidence artefact is not attempt-labelled. Do not
        # infer its identity on a rerun; T06 is the separate artefact-reuse item.
        return None
    base = f"repos/{REPO}/actions/runs/{run['id']}"
    document = read(base + "/artifacts?per_page=100")
    rows = document.get("artifacts", [])
    require(document.get("total_count") == len(rows) <= 100, "Incomplete artefact inventory")
    matches = [a for a in rows if a.get("name") == name]
    if not matches:
        return None
    require(len(matches) == 1, "Ambiguous release proof artefact")
    a = matches[0]
    w = a.get("workflow_run", {})
    digest = a.get("digest", "")
    size = a.get("size_in_bytes")
    require(a.get("expired") is False and type(a.get("id")) is int and a["id"] > 0
            and isinstance(digest, str) and re.fullmatch(r"sha256:[0-9a-f]{64}", digest)
            and type(size) is int and 0 < size <= 2 * 1024 * 1024
            and w.get("id") == run["id"] and w.get("head_sha") == run["head_sha"]
            and w.get("head_branch") == run.get("head_branch")
            and w.get("repository_id") == w.get("head_repository_id") == REPO_ID,
            "Release proof artefact is not bound to the exact source run")
    blob = read(f"repos/{REPO}/actions/artifacts/{a['id']}/zip", binary=True)
    require(isinstance(blob, bytes) and len(blob) == size and
            hashlib.sha256(blob).hexdigest() == digest[7:], "Release proof digest mismatch")
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as z:
            selected = [i for i in z.infolist() if i.filename == filename]
            if not selected:
                return None
            require(len(selected) == 1 and 0 < selected[0].file_size <= 2 * 1024 * 1024,
                    "Invalid release proof member")
            # No extraction or execution of artefact content. Only JSON fields
            # explicitly accepted by classify_proof can affect the report.
            evidence = json.loads(z.read(selected[0]))
    except (OSError, ValueError, zipfile.BadZipFile, RuntimeError):
        raise EvidenceError("Release proof could not be read") from None
    return evidence


def job_status(job):
    value = job.get("conclusion")
    return value if value in OUTCOMES else ""


def step_status(job, name):
    rows = [x for x in job.get("steps", []) if x.get("name") == name]
    return job_status(rows[0]) if len(rows) == 1 else ""


CONTROL_FILES = {"frontend/scripts/publish-existing-cloudflare-results.py",
                 ".github/workflows/pkr-existing-cloudflare-results-release.yml"}


def reviewed_code_only_source(read, run, target, evidence):
    """A recovery-control run can intentionally reuse an older exact package.
    Verify the source is pinned in that run's reviewed publisher and the only
    changes from the source are the two exact release-control files. Never
    accept arbitrary proof claims or an application-changing descendant.
    """
    source = evidence.get("source") if isinstance(evidence, dict) else None
    head = run["head_sha"]
    if source == head:
        return head
    require(isinstance(source,str) and SHA.fullmatch(source), "Missing exact application source")
    require(target in ("staging","production") and run.get("event") == "push", "Ineligible recovery release")
    base=f"repos/{REPO}"
    compare=read(base+f"/compare/{source}...{head}")
    require(compare.get("status")=="ahead" and compare.get("behind_by")==0
            and compare.get("base_commit",{}).get("sha")==source
            and compare.get("merge_base_commit",{}).get("sha")==source
            and type(compare.get("total_commits")) is int and 0<compare["total_commits"]<=100
            and compare.get("ahead_by")==compare["total_commits"], "Unverified recovery ancestry")
    commits=compare.get("commits",[])
    files=compare.get("files",[])
    require(isinstance(commits,list) and len(commits)==compare["total_commits"]
            and commits[-1].get("sha")==head, "Incomplete recovery commit inventory")
    require(isinstance(files,list) and len(files)==len(CONTROL_FILES)
            and {f.get("filename") for f in files}==CONTROL_FILES
            and all(f.get("status")=="modified" for f in files), "Recovery changed application source")
    path="frontend/scripts/publish-existing-cloudflare-results.py"
    file=read(base+f"/contents/{path}?ref={head}")
    require(file.get("path")==path and file.get("encoding")=="base64" and isinstance(file.get("content"),str),"Recovery publisher unavailable")
    try:
        raw=base64.b64decode(file["content"].replace("\n",""),validate=True)
        require(0<len(raw)<=256*1024 and file.get("size")==len(raw),"Invalid recovery publisher size")
        blob=hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\x00"+raw).hexdigest()
        require(file.get("sha")==blob and any(f.get("filename")==path and f.get("sha")==blob for f in files),"Recovery publisher differs from comparison")
        code=ast.parse(raw.decode("utf-8"))
    except (ValueError, UnicodeError, SyntaxError, TypeError):
        raise EvidenceError("Recovery source pin unavailable") from None
    name="PROD_SOURCE" if target=="production" else "STAGE_SOURCE"
    # Allow a single top-level string literal or one static-name reference.
    # Reject any subsequent assignment to the relevant source/parent names.
    def assignment(key):
        rows=[n for n in ast.walk(code) if isinstance(n,(ast.Assign,ast.AnnAssign,ast.AugAssign)) and any(isinstance(t,ast.Name) and t.id==key for t in (n.targets if isinstance(n,ast.Assign) else [n.target]))]
        require(len(rows)==1 and rows[0] in code.body,"Recovery source is not statically pinned")
        return rows[0].value
    value=assignment(name)
    if isinstance(value,ast.Name): value=assignment(value.id)
    require(isinstance(value,ast.Constant) and value.value==source,"Published source differs from exact recovery pin")
    return source


def report_run(run_id, read=gh_get):
    run = exact_run(read(f"repos/{REPO}/actions/runs/{run_id}"), run_id, allow_incomplete=True)
    if run["status"] != "completed":
        label={"waiting":"Waiting (approval or another protected dependency not yet evidenced)","queued":"Queued","in_progress":"In progress","pending":"Pending","requested":"Requested"}[run["status"]]
        return ("## PKR release outcome (T01)\n\n"
                f"Control run: `{run['head_sha']}` | {label}\n\n"
                "Build, test, approval, publication and live verification remain incomplete for this run. **UNVERIFIED**.\n\n"
                f"Source: https://github.com/{REPO}/actions/runs/{run_id}/attempts/{run['run_attempt']}\n")
    base = f"repos/{REPO}/actions/runs/{run_id}"
    jobs = exact_jobs(read(base + f"/attempts/{run['run_attempt']}/jobs?per_page=100"), run)
    kind = WORKFLOWS[run["path"]]
    sha = run["head_sha"]
    target, publish, gate = "none", {}, ""
    if kind == "candidate":
        build = job_status(jobs.get("build", {}))
        test = job_status(jobs.get("independent-restore", {}))
        publish_step = ""
    elif kind == "legacy":
        target = "production"
        publish = jobs.get("deploy-settlement-v2", {})
        build = step_status(publish, "Verify Cloudflare candidate and current production routing before any mutation")
        if job_status(publish) == "skipped":
            build = "skipped"
        test = job_status(jobs.get("release-safety", {}))
        publish_step = step_status(publish, "Publish exact Cloudflare production frontend and approved apex cutover")
    else:
        build = gate = job_status(jobs.get("verified-build-ready", {}))
        test = job_status(jobs.get("verify-controls", {}))
        if run.get("head_branch") == "main" and run.get("event") == "push":
            target = "production"
            publish = jobs.get("publish-production", {})
            publish_step = step_status(publish, "Publish existing production pair after protected staging acceptance")
        elif run.get("head_branch") == STAGING_BRANCH and run.get("event") == "push":
            target = "staging"
            publish = jobs.get("publish-staging", {})
            publish_step = step_status(publish, "Publish exact existing isolated staging pair")
        else:
            publish_step = ""
    entered = any(x.get("name") == "Set up job" and x.get("conclusion") == "success" for x in publish.get("steps", []))
    actual_publish = job_status(publish)
    if actual_publish == "skipped":
        publish_step = "skipped"
    proof = None
    note = ""
    if target != "none" and actual_publish not in ("", "skipped"):
        try:
            proof = exact_proof(read, run, kind, target)
        except (EvidenceError, subprocess.SubprocessError, OSError):
            note = "Release proof unavailable or not exact; reported unverified."
    application_sha=sha
    if kind=="code-only" and isinstance(proof,dict) and proof.get("source")!=sha:
        try:
            application_sha=reviewed_code_only_source(read,run,target,proof)
        except (EvidenceError,subprocess.SubprocessError,OSError,ValueError,KeyError,TypeError):
            proof=None
            note="Recovery package could not be bound to the exact control run; reported unverified."
    p = classify_proof(kind, target, application_sha, publish_step, proof)
    # A staging release-control head may deliberately differ from its packaged
    # source. Never claim it is the same build until exact source reconciliation.
    # A production release must originate from an eligible canonical main run.
    eligible = (run.get("head_branch") == "main" and
                ((kind == "code-only" and run.get("event") == "push") or
                 (kind == "legacy" and run.get("event") == "workflow_dispatch")))
    if run.get("conclusion") != "success" or (target == "production" and not eligible):
        p["verification"] = "unverified"
    report = render_summary(kind, target, application_sha, build, test, gate, actual_publish,
                            p["publication"], p["verification"], entered)
    if application_sha!=sha:
        report+=f"\nExact reviewed application package: `{application_sha}`; control run: `{sha}`.\n"
    return report + f"\nSource: https://github.com/{REPO}/actions/runs/{run_id}/attempts/{run['run_attempt']}\n" + (note+"\n" if note else "")


def main():
    parser = argparse.ArgumentParser()
    cmds = parser.add_subparsers(dest="command", required=True)
    proof = cmds.add_parser("proof")
    proof.add_argument("--kind", choices=("legacy", "code-only"), required=True)
    proof.add_argument("--target", choices=("production", "staging"), required=True)
    proof.add_argument("--file", required=True)
    summary = cmds.add_parser("summary")
    summary.add_argument("--kind", choices=("candidate", "legacy", "code-only"), required=True)
    run = cmds.add_parser("report-run")
    run.add_argument("--run-id", type=int, required=True)
    args = parser.parse_args()
    e = os.environ
    sha = e.get("GITHUB_SHA", "")
    if args.command == "report-run":
        try:
            require(args.run_id > 0, "Invalid source run ID")
            report = report_run(args.run_id)
        except (EvidenceError, subprocess.SubprocessError, OSError, KeyError, TypeError):
            # Fail closed without printing provider bodies, credentials or logs.
            report = "## PKR release outcome (T01)\n\n**UNVERIFIED** - exact source run evidence could not be retrieved.\n"
            if e.get("GITHUB_STEP_SUMMARY"):
                with open(e["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
                    stream.write(report)
            print(report, end="")
            raise SystemExit(1)
        if e.get("GITHUB_STEP_SUMMARY"):
            with open(e["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as stream:
                stream.write(report)
        print(report, end="")
        return
    if args.command == "proof":
        r = classify_proof(args.kind, args.target, sha, e.get("PKR_PUBLISH_STEP", ""), read_evidence(args.file))
        r["entered"] = "true"
        # Fixed, allowlisted outcomes only; no raw evidence or environment dumps.
        out = e.get("GITHUB_OUTPUT")
        if out:
            with open(out, "a", encoding="utf-8") as stream:
                for key, value in r.items():
                    stream.write(f"{key}={value}\n")
        else:
            print(json.dumps(r, sort_keys=True))
        return
    target = e.get("PKR_TARGET", "none")
    if target not in ("production", "staging", "none"):
        target = "none"
    s = render_summary(args.kind, target, sha, e.get("PKR_BUILD", ""), e.get("PKR_TEST", ""),
                       e.get("PKR_GATE", ""), e.get("PKR_PUBLISH_JOB", ""),
                       e.get("PKR_PUBLICATION", "unknown"), e.get("PKR_VERIFICATION", "unverified"),
                       e.get("PKR_ENTERED") == "true")
    dest = e.get("GITHUB_STEP_SUMMARY")
    if dest:
        with open(dest, "a", encoding="utf-8") as stream:
            stream.write(s)
    print(s, end="")


if __name__ == "__main__":
    main()
