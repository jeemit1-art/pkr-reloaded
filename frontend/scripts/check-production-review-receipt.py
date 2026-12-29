#!/usr/bin/env python3
"""Bind successful offline Cloudflare production reviews to one exact run.

Review receipt only: no credentials, provider operations, publishing, or
commercial approval. A future protected publisher must independently verify
the run and independently approve/validate a deployment-format package.
The retained review-only archive is not a staging or production publisher input.
"""
import copy
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

REPO = "jeemit1-art/pkr-reloaded"
BRANCH = "refs/heads/development/pkr-cloudflare-production-review-config-20261228"
RELEASE_BRANCH = "refs/heads/release/pkr-store-beta-preflight-20261211"
REVIEW_BRANCHES = {BRANCH, RELEASE_BRANCH}
REVIEW_ARCHIVE = "pkr-cloudflare-production-review-only.tar.gz"
REVIEW_RECEIPT = "pkr-production-review-receipt.json"
MAX_ARCHIVE_BYTES = 201 * 1024 * 1024
TARGET = "pkr-reloaded-frontend"
FILES = {
    "config": "pkr-production-review.json",
    "audit": "pkr-production-review-audit.json",
    "output": "pkr-production-output-review.json",
    "runtime": "pkr-production-runtime-review.json",
}
PUBLIC = {"/", "/pricing", "/install", "/account", "/account/deletion", "/support",
          "/terms", "/privacy", "/responsible-use"}
PRIVATE = {"/dashboard", "/games/launch-live/play", "/games/launch-live/tv",
           "/games/results/launch-results-0", "/invite/launch-fictional-invite",
           "/phone-invite/launch-fictional-invite", "/mobile-login"}
ASSETS = {"/app-version.json", "/sw.js", "/manifest.json", "/icon-192.png",
          "/icon-512.png", "/apple-touch-icon.png"}

def require(condition, message):
    if not condition:
        raise ValueError(message)

def hexstr(value, length):
    return isinstance(value, str) and re.fullmatch("[a-f0-9]{%d}" % length, value) is not None

def integer(value):
    return type(value) is int and value > 0

def flags(report, yes=(), no=()):
    for key in yes:
        require(report.get(key) is True, "Required positive result missing: " + key)
    for key in no:
        require(report.get(key) is False, "Required negative result missing: " + key)

def exact_list(report, key, expected):
    value = report.get(key)
    require(isinstance(value, list) and all(isinstance(x, str) for x in value)
            and len(value) == len(expected) and set(value) == expected,
            "Incomplete or duplicate runtime coverage: " + key)

def assemble(reports, hashes, source, tree, env):
    require(hexstr(source, 40) and hexstr(tree, 40), "Invalid exact source/tree")
    require(env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_REF") in REVIEW_BRANCHES
            and env.get("GITHUB_EVENT_NAME") == "push" and env.get("GITHUB_SHA") == source,
            "Wrong review workflow context")
    for key in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"):
        require(isinstance(env.get(key), str) and re.fullmatch("[1-9][0-9]*", env[key]),
                "Missing run identity")
    require(set(reports) == set(FILES) == set(hashes), "Incomplete review reports")
    require(all(hexstr(v, 64) for v in hashes.values()), "Invalid report hash")
    for key in ("config", "output", "runtime"):
        report = reports[key]
        require(type(report.get("schema")) is int and report["schema"] == 1
                and report.get("sourceSha") == source and report.get("sourceTree") == tree,
                "Review source mismatch: " + key)
    config, output, runtime, audit = (reports[k] for k in ("config", "output", "runtime", "audit"))
    for report in (config, output):
        require(report.get("target") == TARGET, "Wrong production review target")
        flags(report, no=("remoteDeployment", "commercialApproval", "domainAssignment", "paidCheckoutAuthorised"))
    require(config.get("intendedOrigin") == "https://mypkr.app", "Wrong intended origin")
    flags(config, no=("productionBuildExecuted",))
    flags(output, yes=("productionBuildExecuted", "outputValidated", "reviewArchiveRoundtripVerified",
                       "reviewArchiveDeterministic"),
          no=("publishableArchiveRetained", "rollbackVerified", "localRuntimeVerified"))
    require(hexstr(output.get("reviewArchiveSha256"), 64) and integer(output.get("reviewArchiveBytes")),
            "Missing deterministic review archive identity")
    rows = output.get("files")
    require(isinstance(rows, list) and 0 < len(rows) <= 10000, "Missing output inventory")
    seen = set()
    for row in rows:
        p = row.get("path")
        require(isinstance(p, str) and p and not p.startswith("/") and "\\" not in p
                and all(part not in ("", ".", "..") for part in p.split("/"))
                and p not in seen and type(row.get("bytes")) is int and row["bytes"] >= 0
                and hexstr(row.get("sha256"), 64), "Invalid output inventory")
        seen.add(p)
    require({"config.json", "workers/default/worker.config.json"} <= seen
            and any(p.endswith("/release-proof.json") for p in seen), "Missing output proof/config")
    flags(runtime, yes=("localHttpSmokePassed",), no=("remoteDeployment", "authenticatedAcceptance", "commercialApproval"))
    require(runtime.get("origin") == "http://127.0.0.1:3000", "Runtime was not local")
    for key, expected in (("publicRoutes", PUBLIC), ("privateRoutes", PRIVATE), ("assets", ASSETS)):
        exact_list(runtime, key, expected)
    vulnerabilities = audit.get("metadata", {}).get("vulnerabilities", {})
    require(all(type(vulnerabilities.get(k)) is int and vulnerabilities[k] == 0
                for k in ("high", "critical")), "Dependency audit not accepted")
    return {"schema": 1, "sourceSha": source, "sourceTree": tree,
            "repository": REPO, "sourceRef": env["GITHUB_REF"], "eventName": env["GITHUB_EVENT_NAME"],
            "runId": int(env["GITHUB_RUN_ID"]),
            "runAttempt": int(env["GITHUB_RUN_ATTEMPT"]), "target": TARGET,
            "reportSha256": hashes, "reviewArchiveSha256": output["reviewArchiveSha256"],
            "offlineReviewComplete": True, "publishableArchiveRetained": False,
            "providerAttestationsAuthenticated": False, "authenticatedAcceptance": False,
            "rollbackVerified": False, "remoteDeployment": False, "domainAssignment": False,
            "publicationAuthorised": False, "commercialApproval": False}

def bind_archive(receipt, output, directory):
    """Bind the actual retained offline archive, never mark it publishable."""
    path = directory / REVIEW_ARCHIVE
    size = output.get("reviewArchiveBytes")
    require(integer(size) and size <= MAX_ARCHIVE_BYTES and not path.is_symlink()
            and path.is_file() and path.stat().st_size == size,
            "Missing, oversized or mismatched retained review archive")
    digest = hashlib.sha256()
    with path.open("rb") as src:
        for chunk in iter(lambda: src.read(1024*1024), b""):
            digest.update(chunk)
    require(digest.hexdigest() == receipt["reviewArchiveSha256"],
            "Retained review archive digest differs")
    return dict(receipt, reviewArchiveFile=REVIEW_ARCHIVE, reviewArchiveBytes=size,
                reviewArchiveRetained=True)


def read_reports(directory):
    reports, hashes = {}, {}
    for key, name in FILES.items():
        p = directory / name
        require(p.is_file() and not p.is_symlink() and p.stat().st_size <= 8 * 1024 * 1024,
                "Missing or oversized review report: " + key)
        raw = p.read_bytes()
        reports[key] = json.loads(raw)
        require(isinstance(reports[key], dict), "Invalid report object: " + key)
        hashes[key] = hashlib.sha256(raw).hexdigest()
    return reports, hashes

def verify_downloaded_review(directory, source, tree, run_id, run_attempt, source_ref):
    """Recheck downloaded evidence offline, using independently obtained run identity.

    Extract both GitHub review artifacts into one private directory first.
    This validates consistency of the bytes, not GitHub provenance, protected
    environment approval, provider state, or authority to deploy.
    """
    require(source_ref in REVIEW_BRANCHES, "Unrecognised review source ref")
    context = dict(GITHUB_REPOSITORY=REPO, GITHUB_REF=source_ref,
                   GITHUB_EVENT_NAME="push", GITHUB_SHA=source,
                   GITHUB_RUN_ID=run_id, GITHUB_RUN_ATTEMPT=run_attempt)
    reports, hashes = read_reports(directory)
    expected = bind_archive(assemble(reports, hashes, source, tree, context),
                            reports["output"], directory)
    receipt_path = directory / REVIEW_RECEIPT
    require(receipt_path.is_file() and not receipt_path.is_symlink()
            and receipt_path.stat().st_size <= 64 * 1024,
            "Missing or oversized downloaded review receipt")
    actual = json.loads(receipt_path.read_bytes())
    # Compare canonical JSON rather than Python's bool/int equivalence.
    require(json.dumps(actual, sort_keys=True, separators=(",", ":")) ==
            json.dumps(expected, sort_keys=True, separators=(",", ":")),
            "Downloaded receipt does not match exact review evidence")
    return {"schema": 1, "sourceSha": source, "sourceTree": tree,
            "sourceRef": source_ref, "runId": int(run_id),
            "runAttempt": int(run_attempt),
            "downloadedEvidenceConsistent": True,
            "reviewArchiveSha256": expected["reviewArchiveSha256"],
            "githubProvenanceAuthenticated": False,
            "providerAttestationsAuthenticated": False,
            "publicationAuthorised": False, "commercialApproval": False}


def verify_release_review(directory, source, tree, run_id, run_attempt):
    """Protected-release-only wrapper; development evidence is not eligible."""
    return verify_downloaded_review(directory, source, tree, run_id, run_attempt, RELEASE_BRANCH)


def self_test():
    source, tree, h = "a"*40, "b"*40, "c"*64
    common = dict(schema=1, sourceSha=source, sourceTree=tree, remoteDeployment=False,
                  commercialApproval=False)
    target = dict(common, target=TARGET, domainAssignment=False, paidCheckoutAuthorised=False)
    reports = {
        "config": dict(target, intendedOrigin="https://mypkr.app", productionBuildExecuted=False),
        "output": dict(target, productionBuildExecuted=True, outputValidated=True,
                       reviewArchiveRoundtripVerified=True, reviewArchiveDeterministic=True,
                       publishableArchiveRetained=False, rollbackVerified=False, localRuntimeVerified=False,
                       reviewArchiveSha256=h, reviewArchiveBytes=100,
                       files=[dict(path=p, bytes=12, sha256=h) for p in
                              ("config.json", "workers/default/worker.config.json",
                               "workers/default/bundle/release-proof.json")]),
        "runtime": dict(common, origin="http://127.0.0.1:3000", localHttpSmokePassed=True,
                        authenticatedAcceptance=False, publicRoutes=sorted(PUBLIC),
                        privateRoutes=sorted(PRIVATE), assets=sorted(ASSETS)),
        "audit": {"metadata": {"vulnerabilities": {"high": 0, "critical": 0}}},
    }
    hashes = {k:h for k in FILES}
    env = dict(GITHUB_REPOSITORY=REPO, GITHUB_REF=BRANCH, GITHUB_EVENT_NAME="push",
               GITHUB_SHA=source, GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1")
    result = assemble(reports, hashes, source, tree, env)
    assert result["offlineReviewComplete"] and not result["publicationAuthorised"]
    release_result = assemble(reports, hashes, source, tree, dict(env, GITHUB_REF=RELEASE_BRANCH))
    assert release_result["sourceRef"] == RELEASE_BRANCH and result["sourceRef"] == BRANCH
    assert release_result != result
    with tempfile.TemporaryDirectory() as directory:
        directory = Path(directory)
        archive = directory / REVIEW_ARCHIVE
        data = b"fictional review archive"
        output = dict(reports["output"], reviewArchiveBytes=len(data))
        receipt = dict(result, reviewArchiveSha256=hashlib.sha256(data).hexdigest())
        archive.write_bytes(data)
        bound = bind_archive(receipt, output, directory)
        assert bound["reviewArchiveRetained"] and not bound["publishableArchiveRetained"]
        archive.write_bytes(b"x"*len(data))
        try: bind_archive(receipt, output, directory)
        except ValueError: pass
        else: raise AssertionError("Tampered retained archive accepted")
        archive.unlink()
        try: bind_archive(receipt, output, directory)
        except ValueError: pass
        else: raise AssertionError("Missing retained archive accepted")
    # An independent reviewer must not mistake a successful development
    # receipt for evidence produced on the protected release branch.
    with tempfile.TemporaryDirectory() as directory:
        directory = Path(directory)
        fixture = copy.deepcopy(reports)
        payload = b"fictional retained review archive"
        fixture["output"].update(reviewArchiveBytes=len(payload),
                                 reviewArchiveSha256=hashlib.sha256(payload).hexdigest())
        (directory / REVIEW_ARCHIVE).write_bytes(payload)
        for key, name in FILES.items():
            (directory / name).write_text(json.dumps(fixture[key]), encoding="utf-8")
        loaded, digests = read_reports(directory)
        def write_receipt(context):
            receipt = bind_archive(assemble(loaded, digests, source, tree, context),
                                   loaded["output"], directory)
            (directory / REVIEW_RECEIPT).write_text(json.dumps(receipt), encoding="utf-8")
            return receipt
        def rejected(s, t, run, attempt):
            try:
                verify_release_review(directory, s, t, run, attempt)
            except ValueError:
                return
            raise AssertionError("Incorrect protected-release evidence accepted")
        write_receipt(env)
        rejected(source, tree, "123", "1")
        receipt = write_receipt(dict(env, GITHUB_REF=RELEASE_BRANCH))
        verified = verify_release_review(directory, source, tree, "123", "1")
        assert verified["downloadedEvidenceConsistent"] and not verified["publicationAuthorised"]
        rejected(source, tree, "124", "1")
        rejected(source, tree, "123", "2")
        rejected("d"*40, tree, "123", "1")
        rejected(source, "d"*40, "123", "1")
        (directory / REVIEW_RECEIPT).write_text(json.dumps(dict(receipt, publicationAuthorised=True)))
        rejected(source, tree, "123", "1")
        write_receipt(dict(env, GITHUB_REF=RELEASE_BRANCH))
        (directory / FILES["audit"]).write_text(json.dumps(fixture["audit"]) + " ")
        rejected(source, tree, "123", "1")
        (directory / FILES["audit"]).write_text(json.dumps(fixture["audit"]))
        (directory / REVIEW_ARCHIVE).write_bytes(b"x"*len(payload))
        rejected(source, tree, "123", "1")
    mutations = [
        lambda x: x.pop("runtime"), lambda x: x["runtime"].update(sourceSha="d"*40),
        lambda x: x["config"].update(sourceTree="d"*40),
        lambda x: x["output"].update(target="pkr-reloaded-frontend-staging"),
        lambda x: x["output"].update(reviewArchiveRoundtripVerified=False),
        lambda x: x["output"].update(publishableArchiveRetained=True),
        lambda x: x["output"].update(files=[dict(path="../escape", bytes=1, sha256=h)]),
        lambda x: x["runtime"].update(privateRoutes=["/dashboard"]),
        lambda x: x["runtime"].update(authenticatedAcceptance=True),
        lambda x: x["audit"]["metadata"]["vulnerabilities"].update(high=1),
        lambda x: x["config"].update(domainAssignment=True),
    ]
    for mutate in mutations:
        candidate = copy.deepcopy(reports)
        mutate(candidate)
        try:
            assemble(candidate, hashes, source, tree, env)
        except ValueError:
            continue
        raise AssertionError("Unsafe receipt accepted")
    for wrong in (dict(env, GITHUB_REF="refs/heads/main"), dict(env, GITHUB_RUN_ATTEMPT="0")):
        try:
            assemble(reports, hashes, source, tree, wrong)
        except ValueError:
            continue
        raise AssertionError("Wrong workflow context accepted")
    print("PASS exact-run offline review receipt and negative fixtures; no publication approval")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif len(sys.argv) == 7 and sys.argv[1] == "--verify-release-review":
        print(json.dumps(verify_release_review(Path(sys.argv[2]), *sys.argv[3:]), indent=2))
    elif len(sys.argv) == 4:
        directory = Path(sys.argv[1])
        reports, hashes = read_reports(directory)
        receipt = assemble(reports, hashes, sys.argv[2], sys.argv[3], os.environ)
        print(json.dumps(bind_archive(receipt, reports["output"], directory), indent=2))
    else:
        raise SystemExit("Use --self-test, report-directory source tree, or --verify-release-review directory source tree run-id run-attempt; no publish operation")
