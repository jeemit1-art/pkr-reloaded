#!/usr/bin/env python3
"""Adopt only the independently reviewed, successful V2 gallery artifact.
No deployment, provider credentials, data writes, or changes outside the gallery.
Executed on the isolated design branch only."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile
import io

REPO = "jeemit1-art/pkr-reloaded"
REF = "refs/heads/design/pkr-production-v2-20270102"
SOURCE = "beb5b44b70c6ec14317e0fd0fa063d92d9e4b306"
RUN = 53248858751
ARTIFACT = 18446450377
DIGEST = "1403671093a979888df0c3089cf9eee0cdde4acd9f0d9bcfe333364f974dfbf6"
SIZE = 655354
DEST = Path("frontend/public/demo/production-v2")
NAMES = {n + ".webp" for n in (
    "desktop-home", "mobile-home", "mobile-rsvp", "mobile-players",
    "mobile-results", "mobile-payments", "mobile-records", "mobile-account",
    "mobile-appearance", "desktop-command-centre", "desktop-live-dashboard",
    "desktop-live-table", "mobile-live-table", "mobile-tournament")}
ALLOWED = {
    ".github/workflows/pkr-v2-staging-preflight.yml",
    "docs/PKR_PRODUCTION_DESIGN_V2_IMPLEMENTATION.md",
    "frontend-clean/staging/browser.cjs",
    "frontend-clean/production/browser.cjs",
    "frontend-clean/tests/browser-payment-filters.cjs",
    "frontend-clean/tests/browser-home-attention.cjs",
    "frontend-clean/tests/design-v2-contract.cjs",
    "frontend-clean/tests/adopt-v2-gallery.py",
    "frontend/tests/v2-clean-regressions.cjs",
    "docs/PKR_V2_STAGING_ACCEPTANCE.md",
}
def require(ok, message):
    if not ok:
        raise RuntimeError(message)
def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()
def api(path):
    return subprocess.check_output(["gh", "api", "repos/"+REPO+path])
def sha(data):
    return hashlib.sha256(data).hexdigest()

def main():
    head = git("rev-parse", "HEAD")
    require(os.environ.get("CI") == "true" and os.environ.get("GITHUB_REPOSITORY") == REPO
            and os.environ.get("GITHUB_REF") == REF and os.environ.get("GITHUB_SHA") == head,
            "Exact isolated design checkout required")
    require(not git("status", "--porcelain"), "Clean checkout required")
    require(not set(git("diff","--name-only",SOURCE,head).splitlines())-ALLOWED,
            "Gallery source must remain visually equivalent; only reviewed tests/docs may differ")
    run=json.loads(api("/actions/runs/"+str(RUN)))
    require(run["head_sha"]==SOURCE and run["head_branch"]==REF.removeprefix("refs/heads/")
            and run["conclusion"]=="success" and run["status"]=="completed"
            and run["path"].split("@")[0]==".github/workflows/pkr-design-v2-check.yml",
            "Capture run must be the successful exact isolated source")
    artifact=json.loads(api("/actions/artifacts/"+str(ARTIFACT)))
    require(artifact["name"]=="pkr-v2-reviewed-tour-assets" and not artifact["expired"]
            and artifact["size_in_bytes"]==SIZE and artifact["digest"]=="sha256:"+DIGEST
            and artifact["workflow_run"]["id"]==RUN
            and artifact["workflow_run"]["head_sha"]==SOURCE, "Unexpected gallery artifact")
    archive=api("/actions/artifacts/"+str(ARTIFACT)+"/zip")
    require(len(archive)==SIZE and sha(archive)==DIGEST,"Gallery archive hash changed")
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        members=z.infolist()
        require(len(members)==15 and {x.filename for x in members}==NAMES|{"manifest.json"}
                and sum(x.file_size for x in members)<2000000,"Unexpected archive entries")
        manifest=json.loads(z.read("manifest.json"))
        require(manifest["schema"]==1 and manifest["ready"] is True and manifest["sampleData"] is True
                and manifest["sourceCommit"]==SOURCE,"Gallery manifest does not identify the reviewed source")
        files=manifest["files"]
        require(len(files)==14 and {x["name"] for x in files}==NAMES,"Incomplete gallery inventory")
        for row in files:
            data=z.read(row["name"])
            require(sha(data)==row["sha256"] and data[:4]==b"RIFF" and data[8:12]==b"WEBP"
                    and row["width"]==(430 if row["name"].startswith("mobile-") else 1440)
                    and row["height"]==(873 if row["name"].startswith("mobile-") else 900),
                    "Invalid image hash, format or recorded dimensions: "+row["name"])
        require(set(x.name for x in DEST.iterdir())=={"manifest.json"},"Expected unadopted gallery")
        for name in sorted(NAMES|{"manifest.json"}):
            (DEST/name).write_bytes(z.read(name))
    require(git("diff","--name-only","HEAD") == str(DEST/"manifest.json"),"Unexpected tracked change")
    subprocess.run(["git","add","--",str(DEST)],check=True)
    expected={str(DEST/n) for n in NAMES|{"manifest.json"}}
    require(set(git("diff","--cached","--name-only").splitlines())==expected,"Only the fifteen gallery paths may be committed")
    remote=git("ls-remote","origin",REF).split()
    require(remote==[head,REF],"Design branch moved; refuse concurrent write")
    subprocess.run(["git","-c","user.name=github-actions[bot]","-c","user.email=41898282+github-actions[bot]@users.noreply.github.com",
                    "commit","-m","Adopt fourteen independently reviewed V2 fictional product screenshots"],check=True)
    new=git("rev-parse","HEAD")
    require(git("rev-parse","HEAD^")==head and set(git("diff","--name-only",head,new).splitlines())==expected,"Unexpected adoption commit")
    subprocess.run(["git","push","origin","HEAD:"+REF],check=True)
    require(git("ls-remote","origin",REF).split()==[new,REF],"Adopted branch readback failed")
    with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf8") as out:
        out.write("sha="+new+"\n")
    print("PASS exact verified gallery adopted on isolated design branch",new)

if __name__ == "__main__":
    main()
