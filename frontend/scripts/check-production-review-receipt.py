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
            "repository": REPO, "runId": int(env["GITHUB_RUN_ID"]),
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
    assert assemble(reports, hashes, source, tree, dict(env, GITHUB_REF=RELEASE_BRANCH)) == result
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
    elif len(sys.argv) == 4:
        directory = Path(sys.argv[1])
        reports, hashes = read_reports(directory)
        receipt = assemble(reports, hashes, sys.argv[2], sys.argv[3], os.environ)
        print(json.dumps(bind_archive(receipt, reports["output"], directory), indent=2))
    else:
        raise SystemExit("Use --self-test or report-directory source tree; no publish operation")
