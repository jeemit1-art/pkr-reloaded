#!/usr/bin/env python3
"""Retain the exact credential-free Worker output tested by the compatibility job.

This is packaging only: no deploy, provider requests, credential retrieval or
resource creation. A separate protected deployment must validate the actual
Build Output configuration and provider identity before any mutation.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import tarfile

TARGET = "pkr-reloaded-frontend-staging"
BRANDED_TARGET = "pkr-reloaded-frontend-branded-staging"
LEGACY_API = "https://pkr-reloaded-worker-staging.jeemit1.workers.dev"
BRANDED_API = "https://api-staging.mypkr.app"
PROFILES = {"legacy":LEGACY_API,"branded":BRANDED_API}

def target_for(profile):
    require(profile in PROFILES,"Unrecognised isolated staging package profile")
    return BRANDED_TARGET if profile == "branded" else TARGET

def profile_fields(profile):
    require(profile in PROFILES,"Unrecognised isolated staging package profile")
    return {} if profile == "legacy" else {"stageProfile":"branded","apiOrigin":BRANDED_API}
REPOSITORY = "jeemit1-art/pkr-reloaded"
LOCK = "ee82a035859c02bbcf38307acd20b0e046875e947c1021d6fea57299fc585b3e"
SUITES = ["commercial-journey-browser", "app-experience", "app-release-updates"]
MAX_FILES = 20000
MAX_BYTES = 200 * 1024 * 1024

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def sha256_file(path):
    h = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def safe_relative(value):
    p = PurePosixPath(value)
    require(not p.is_absolute() and p.as_posix() == value and
            all(part not in ("", ".", "..") for part in p.parts),
            "Invalid Build Output path")
    for part in p.parts:
        low = part.lower()
        require(not low.startswith((".env", ".dev.vars", ".git")) and
                low not in (".npmrc", "node_modules") and
                not low.endswith((".pem", ".key", ".p12", ".pfx", ".sqlite", ".sqlite3", ".db")),
                "Unexpected private/configuration file in frontend Build Output")
    return p

def inventory(root):
    require(root.is_dir() and not root.is_symlink(), "Build Output missing")
    rows = []
    total = 0
    for current, dirs, names in os.walk(root, followlinks=False):
        for name in sorted(dirs + names):
            file = Path(current) / name
            relative = file.relative_to(root).as_posix()
            safe_relative(relative)
            mode = file.lstat().st_mode
            require(stat.S_ISDIR(mode) or stat.S_ISREG(mode), "Build Output contains nonregular entry")
            if stat.S_ISDIR(mode):
                continue
            size = file.stat().st_size
            total += size
            require(len(rows) < MAX_FILES and total <= MAX_BYTES, "Build Output exceeds review bounds")
            rows.append({"path":relative, "bytes":size, "sha256":sha256_file(file)})
    rows.sort(key=lambda row: row["path"])
    names = {row["path"] for row in rows}
    require("config.json" in names and any(name.startswith("workers/default/bundle/") for name in names),
            "Expected Cloudflare Build Output v1 configuration and Worker bundle")
    require(any(name.endswith("/release-proof.json") or name == "release-proof.json" for name in names),
            "Exact source release proof missing from built assets")
    require((root/"config.json").stat().st_size <= 1024*1024, "Unexpected root config size")
    config = json.loads((root/"config.json").read_text())
    require(isinstance(config, dict), "Invalid Build Output root configuration")
    return rows

def read_proof(root, rows, expected, profile="legacy"):
    profile_fields(profile)
    matches = [row for row in rows if row["path"].endswith("/release-proof.json") or row["path"] == "release-proof.json"]
    require(bool(matches), "Missing bundled release proof")
    for row in matches:
        require(row["bytes"] <= 4096, "Unexpected release proof size")
        value = json.loads((root/row["path"]).read_text())
        require(value == {"schema":1,"commit":expected,"environment":"staging",
                          "api_origin":PROFILES[profile]},
                "Bundled proof is not the exact staging source")

def validate_evidence(proof, env, profile="legacy"):
    fields=profile_fields(profile)
    require(all(proof.get(key)==value for key,value in fields.items()),"Wrong branded staging build evidence")
    require(profile!="legacy" or not ({"stageProfile","apiOrigin"} & set(proof)),"Legacy publisher rejects branded stage packages")
    require(env.get("GITHUB_REPOSITORY") == REPOSITORY and env.get("CI") == "true", "PKR CI context required")
    source = env.get("GITHUB_SHA", "")
    tree = env.get("PKR_SOURCE_TREE", "")
    pr = env.get("PKR_PR_HEAD_SHA") or source
    require(all(re.fullmatch(r"[a-f0-9]{40}", value or "") for value in (source, tree, pr)), "Exact source identities required")
    run = env.get("GITHUB_RUN_ID", "")
    require(re.fullmatch(r"[1-9][0-9]*", run), "Exact GitHub run identity required")
    require(proof.get("schema") == 1 and proof.get("sourceSha") == source and proof.get("prHeadSha") == pr
            and proof.get("runId") == run and proof.get("target") == target_for(profile) and proof.get("lockSha256") == LOCK
            and proof.get("localRuntimeVerified") is True and proof.get("syntheticBrowserSuites") == SUITES
            and proof.get("remoteDeployment") is False and proof.get("commercialApproval") is False,
            "Complete matching local runtime evidence required")
    return {"sourceSha": source, "sourceTree": tree, "prHeadSha": pr, "runId": run}

def package(root, snapshot, proof, output, env, profile="legacy"):
    identity = validate_evidence(proof, env, profile)
    rows = inventory(root)
    require(rows == snapshot, "Compiled output changed after initial build inventory")
    read_proof(root, rows, identity["sourceSha"],profile)
    output.mkdir(parents=True, exist_ok=True)
    archive = output/"cloudflare-build-output-v1.tar.gz"
    require(not archive.exists(), "Refuse to overwrite a prepared package")
    with archive.open("xb") as raw:
        with gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode="w", format=tarfile.PAX_FORMAT) as tar:
                for row in rows:
                    source = root/row["path"]
                    info = tar.gettarinfo(str(source), arcname=".cloudflare/output/v1/"+row["path"])
                    require(info.isfile(), "Nonregular archive member")
                    info.uid = info.gid = 0
                    info.uname = info.gname = ""
                    info.mtime = 0
                    info.mode = 0o644
                    with source.open("rb") as data:
                        tar.addfile(info, data)
    require(inventory(root) == rows, "Output changed during packaging")
    manifest = {"schema":1,"repository":REPOSITORY,**identity,**profile_fields(profile),
                "targetRequested":target_for(profile),"lockSha256":LOCK,
                "archive":archive.name,"archiveBytes":archive.stat().st_size,
                "archiveSha256":sha256_file(archive),"files":rows,
                "localRuntimeVerified":True,"prebuiltDryRunPassed":True,
                "remoteDeployment":False,"commercialApproval":False}
    (output/"manifest.json").write_text(json.dumps(manifest, indent=2)+"\n")
    (output/"candidate-evidence.json").write_text(json.dumps(proof, indent=2)+"\n")
    print("Prepared exact tested Cloudflare Build Output:", len(rows), "files;", archive.stat().st_size, "archive bytes")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("snapshot","package"))
    parser.add_argument("--root",type=Path,required=True)
    parser.add_argument("--snapshot",type=Path,required=True)
    parser.add_argument("--evidence",type=Path)
    parser.add_argument("--output",type=Path)
    parser.add_argument("--profile",choices=tuple(PROFILES),default="legacy")
    args = parser.parse_args()
    if args.mode == "snapshot":
        args.snapshot.write_text(json.dumps(inventory(args.root),indent=2)+"\n")
        print("Captured initial compiled Worker inventory")
    else:
        require(args.evidence is not None and args.output is not None,"Packaging inputs missing")
        package(args.root,json.loads(args.snapshot.read_text()),json.loads(args.evidence.read_text()),args.output,os.environ,args.profile)

if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, AttributeError, tarfile.TarError) as exc:
        raise SystemExit("Cloudflare stage packaging stopped: "+str(exc)) from None
