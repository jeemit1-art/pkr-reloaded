#!/usr/bin/env python3
"""Recheck original GitHub artifact bytes in a separate, read-only CI job.
No publication, provider operations, credentials or commercial approval.
"""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

receipt = load("pkr_review_receipt", "check-production-review-receipt.py")
output = load("pkr_review_output", "verify-cloudflare-production-output.py")
require = receipt.require
WORKFLOW = ".github/workflows/cloudflare-production-review-config.yml"
NAMES = ("pkr-cloudflare-complete-offline-review-receipt", "pkr-cloudflare-production-review-only")
MAX_ZIP = 210 * 1024 * 1024

def load_json(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 2*1024*1024,
            "Missing or oversized GitHub metadata")
    return json.loads(path.read_bytes())

def select(run, listing, env):
    ref, source = env.get("GITHUB_REF"), env.get("GITHUB_SHA")
    require(env.get("GITHUB_REPOSITORY") == receipt.REPO and ref in receipt.REVIEW_BRANCHES
            and receipt.hexstr(source, 40) and env.get("GITHUB_EVENT_NAME") == "push",
            "Wrong review context")
    for key in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_REPOSITORY_ID"):
        require(re.fullmatch(r"[1-9][0-9]*", env.get(key, "")), "Missing exact GitHub identity")
    run_id, attempt, repo_id = (int(env[k]) for k in ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_REPOSITORY_ID"))
    branch = ref.removeprefix("refs/heads/")
    require(run.get("id") == run_id and run.get("run_attempt") == attempt
            and run.get("head_sha") == source and run.get("head_branch") == branch
            and run.get("event") == "push" and run.get("path") == WORKFLOW
            and run.get("repository", {}).get("id") == repo_id
            and run.get("head_repository", {}).get("id") == repo_id,
            "GitHub run metadata does not match exact job")
    rows = listing.get("artifacts")
    require(isinstance(rows, list) and listing.get("total_count") == len(rows) and len(rows) <= 100,
            "Incomplete artifact metadata")
    selected = []
    for base in NAMES:
        matches = [a for a in rows if a.get("name") == base + "-" + str(attempt)]
        require(len(matches) == 1, "Missing or duplicate exact-attempt artifact")
        a = matches[0]
        wr = a.get("workflow_run", {})
        require(receipt.integer(a.get("id")) and a.get("expired") is False
                and receipt.integer(a.get("size_in_bytes")) and a["size_in_bytes"] <= MAX_ZIP
                and isinstance(a.get("digest"), str) and re.fullmatch(r"sha256:[a-f0-9]{64}", a["digest"])
                and wr.get("id") == run_id and wr.get("repository_id") == repo_id
                and wr.get("head_repository_id") == repo_id and wr.get("head_branch") == branch
                and wr.get("head_sha") == source, "Artifact identity, digest or size mismatch")
        selected.append(a)
    require(selected[0]["id"] != selected[1]["id"], "Duplicate artifact identity")
    return selected

def unpack(path, metadata, expected, dest):
    require(path.is_file() and not path.is_symlink()
            and path.stat().st_size == metadata["size_in_bytes"] <= MAX_ZIP
            and "sha256:" + output.pack.sha256_file(path) == metadata["digest"],
            "Downloaded ZIP digest or size mismatch")
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        require(len(entries) == len(expected) and {e.filename for e in entries} == set(expected),
                "Unexpected, duplicate or missing ZIP member")
        for entry in entries:
            require(not entry.is_dir() and stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG)
                    and not entry.flag_bits & 1 and 0 < entry.file_size <= expected[entry.filename],
                    "Unsafe or oversized ZIP member")
            with archive.open(entry) as src, (dest / entry.filename).open("xb") as dst:
                remaining = entry.file_size
                while remaining:
                    chunk = src.read(min(remaining, 1024*1024))
                    require(bool(chunk), "Truncated ZIP member")
                    dst.write(chunk)
                    remaining -= len(chunk)
                require(not src.read(1), "ZIP member exceeds declared size")

def get_selection(directory, env):
    return select(load_json(directory/"run.json"), load_json(directory/"artifacts.json"), env)

def verify(directory, tree, env):
    selected = get_selection(directory, env)
    with tempfile.TemporaryDirectory(prefix="pkr-independent-review.") as tmp:
        dest = Path(tmp)
        unpack(directory/"complete.zip", selected[0],
               {receipt.REVIEW_RECEIPT:64*1024, receipt.REVIEW_ARCHIVE:receipt.MAX_ARCHIVE_BYTES}, dest)
        unpack(directory/"reports.zip", selected[1], {n:8*1024*1024 for n in receipt.FILES.values()}, dest)
        source, ref, run, attempt = (env[k] for k in ("GITHUB_SHA","GITHUB_REF","GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"))
        verified = receipt.verify_downloaded_review(dest, source, tree, run, attempt, ref)
        reports, _ = receipt.read_reports(dest)
        inventory = reports["output"]["files"]
        restored = dest/"restored"
        output.restore_review_archive(dest/receipt.REVIEW_ARCHIVE, restored, inventory)
        actual = output.verify(restored, source, tree)
        require(all(reports["output"].get(k) == v for k,v in actual.items()), "Restored output differs from report")
        return dict(verified, githubRunMetadataMatched=True, downloadedZipDigestsMatched=True,
                    restoredOutputVerified=True, restoredFileCount=len(inventory),
                    artifactIds=[a["id"] for a in selected], artifactZipDigests=[a["digest"] for a in selected],
                    protectedReleaseSource=ref == receipt.RELEASE_BRANCH,
                    independentHumanAcceptance=False, publicationAuthorised=False)

def self_test():
    env = dict(GITHUB_REPOSITORY=receipt.REPO, GITHUB_REF=receipt.BRANCH, GITHUB_EVENT_NAME="push",
               GITHUB_SHA="a"*40, GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="2", GITHUB_REPOSITORY_ID="456")
    branch = receipt.BRANCH.removeprefix("refs/heads/")
    run = dict(id=123, run_attempt=2, head_sha="a"*40, head_branch=branch, event="push",
               path=WORKFLOW, repository={"id":456}, head_repository={"id":456})
    wr = dict(id=123, repository_id=456, head_repository_id=456, head_branch=branch, head_sha="a"*40)
    rows = [dict(id=i+1, name=n+"-2", expired=False, size_in_bytes=1,
                 digest="sha256:"+"b"*64, workflow_run=wr) for i,n in enumerate(NAMES)]
    listing = dict(total_count=2, artifacts=rows)
    assert len(select(run, listing, env)) == 2
    def rejected(fn):
        try: fn()
        except (ValueError, OSError, zipfile.BadZipFile): return
        raise AssertionError("Unsafe artifact evidence accepted")
    rejected(lambda: select(dict(run, run_attempt=1), listing, env))
    rejected(lambda: select(dict(run, path="other.yml"), listing, env))
    rejected(lambda: select(run, dict(listing, total_count=3), env))
    for patch in (dict(expired=True), dict(name=NAMES[0]+"-1"), dict(digest=""),
                  dict(workflow_run=dict(wr, head_sha="c"*40))):
        bad = copy.deepcopy(listing)
        bad["artifacts"][0].update(patch)
        rejected(lambda: select(run, bad, env))
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        def make(name, entries):
            p = root/name
            with zipfile.ZipFile(p,"w") as z:
                for key,data in entries: z.writestr(key,data)
            return p,dict(size_in_bytes=p.stat().st_size,digest="sha256:"+output.pack.sha256_file(p))
        p,meta = make("ok.zip",[("report.json",b"fictional")])
        dest=root/"dest"; dest.mkdir()
        unpack(p,meta,{"report.json":64},dest)
        assert (dest/"report.json").read_bytes()==b"fictional"
        rejected(lambda: unpack(p,dict(meta,digest="sha256:"+"a"*64),{"report.json":64},dest))
        rejected(lambda: unpack(p,meta,{"report.json":1},dest))
        p,meta=make("traversal.zip",[("../escape",b"x")])
        rejected(lambda: unpack(p,meta,{"report.json":64},dest))
        p,meta=make("extra.zip",[("report.json",b"x"),("other",b"x")])
        rejected(lambda: unpack(p,meta,{"report.json":64},dest))
        assert not (root/"escape").exists()
    print("PASS exact artifact identity, ZIP integrity and negative fixtures")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif len(sys.argv)==3 and sys.argv[1]=="--select":
        for a in get_selection(Path(sys.argv[2]),os.environ): print(a["id"])
    elif len(sys.argv)==4 and sys.argv[1]=="--verify":
        print(json.dumps(verify(Path(sys.argv[2]),sys.argv[3],os.environ),indent=2))
    else:
        raise SystemExit("Use --self-test, --select directory or --verify directory tree; no deploy")
