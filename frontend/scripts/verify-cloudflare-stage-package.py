#!/usr/bin/env python3
"""Verify/extract only an exact independently reviewed frontend stage package.
No network, credentials, provider changes or automatic deployment. The caller
must establish trusted GitHub run identity and reviewed archive hash separately.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import tarfile
import tempfile

spec=importlib.util.spec_from_file_location("stage_package",Path(__file__).with_name("package-cloudflare-stage.py"))
pack=importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)
PREFIX=".cloudflare/output/v1/"
SHA=lambda x: isinstance(x,str) and re.fullmatch(r"[a-f0-9]{40}",x)
DIGEST=lambda x: isinstance(x,str) and re.fullmatch(r"[a-f0-9]{64}",x)

def checked_json(path,limit):
    pack.require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit,"Missing or oversized evidence")
    return json.loads(path.read_text())

def checked_path(name):
    pack.require(isinstance(name,str) and 0<len(name)<=1024 and re.fullmatch(r"[A-Za-z0-9_./@+%()~!,=-]+",name),"Unexpected output path characters")
    pack.require(not any(part in ("",".","..") for part in name.split("/")),"Unsafe output path")
    return pack.safe_relative(name)

def verify(package,output,source,head,tree,run,expected_digest,profile="legacy"):
    fields=pack.profile_fields(profile)
    pack.require(all(SHA(x) for x in (source,head,tree)) and isinstance(run,str) and re.fullmatch(r"[1-9][0-9]*",run) and DIGEST(expected_digest),"Explicit exact candidate and archive identities required")
    pack.require(package.is_dir() and not package.is_symlink(),"Package directory required")
    manifest=checked_json(package/"manifest.json",8*1024*1024)
    proof=checked_json(package/"candidate-evidence.json",32768)
    pack.require(isinstance(manifest,dict) and manifest.get("schema")==1 and manifest.get("repository")==pack.REPOSITORY and manifest.get("targetRequested")==pack.target_for(profile),"Wrong package repository/target")
    pack.require(all(manifest.get(key)==value for key,value in fields.items()),"Wrong branded archive profile")
    pack.require(profile!="legacy" or not ({"stageProfile","apiOrigin"} & set(manifest)),"Legacy restore rejects branded stage packages")
    pack.require(manifest.get("sourceSha")==source and manifest.get("prHeadSha")==head and manifest.get("sourceTree")==tree and manifest.get("runId")==run,"Archive source/run differs from review")
    pack.require(manifest.get("lockSha256")==pack.LOCK and manifest.get("localRuntimeVerified") is True and manifest.get("prebuiltDryRunPassed") is True and manifest.get("remoteDeployment") is False and manifest.get("commercialApproval") is False,"Incomplete staging build evidence")
    pack.validate_evidence(proof,{"GITHUB_REPOSITORY":pack.REPOSITORY,"CI":"true","GITHUB_SHA":source,"PKR_SOURCE_TREE":tree,"PKR_PR_HEAD_SHA":head,"GITHUB_RUN_ID":run},profile)
    archive=package/"cloudflare-build-output-v1.tar.gz"
    pack.require(manifest.get("archive")==archive.name and archive.is_file() and not archive.is_symlink(),"Unexpected archive identity")
    size=archive.stat().st_size
    pack.require(0<size<=pack.MAX_BYTES and type(manifest.get("archiveBytes")) is int and manifest["archiveBytes"]==size,"Archive size mismatch")
    pack.require(manifest.get("archiveSha256")==expected_digest and pack.sha256_file(archive)==expected_digest,"Archive SHA-256 differs from accepted bytes")
    rows=manifest.get("files")
    pack.require(isinstance(rows,list) and 0<len(rows)<=pack.MAX_FILES,"Invalid file inventory")
    names=[]
    total=0
    for row in rows:
        pack.require(isinstance(row,dict) and set(row)=={"path","bytes","sha256"},"Unexpected inventory shape")
        checked_path(row["path"])
        pack.require(type(row["bytes"]) is int and row["bytes"]>=0 and DIGEST(row["sha256"]),"Invalid file evidence")
        total+=row["bytes"]
        pack.require(total<=pack.MAX_BYTES,"Archive exceeds expanded limit")
        names.append(row["path"])
    pack.require(names==sorted(set(names)),"Unsorted or duplicate inventory")
    pack.require(not output.exists() and not output.is_symlink(),"Extraction target must not exist")
    # Temporary directory is removed on any failure; publish only after full verification.
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="pkr-verified-stage-",dir=output.parent) as temporary:
        root=Path(temporary)/"output"
        root.mkdir()
        with tarfile.open(archive,mode="r|gz") as tar:
            for row in rows:
                member=tar.next()
                pack.require(member is not None and member.name==PREFIX+row["path"] and member.isfile() and member.size==row["bytes"],"Archive inventory, type or size mismatch")
                dest=root/checked_path(row["path"])
                dest.parent.mkdir(parents=True,exist_ok=True)
                digest=hashlib.sha256()
                remaining=row["bytes"]
                with tar.extractfile(member) as data,dest.open("xb") as target:
                    while remaining:
                        chunk=data.read(min(1024*1024,remaining))
                        pack.require(bool(chunk),"Truncated archive member")
                        target.write(chunk)
                        digest.update(chunk)
                        remaining-=len(chunk)
                    pack.require(not data.read(1),"Excess archive member data")
                pack.require(digest.hexdigest()==row["sha256"],"Archive member hash mismatch")
            pack.require(tar.next() is None,"Unexpected extra archive member")
        pack.require(pack.inventory(root)==rows,"Restored output does not match reviewed inventory")
        pack.read_proof(root,rows,source,profile)
        root.rename(output)
    return {"sourceSha":source,"prHeadSha":head,"sourceTree":tree,"runId":run,"archiveSha256":expected_digest,"files":len(rows),"restoredBytes":total,"targetRequested":pack.target_for(profile),**fields,"deploymentAuthorised":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--package",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    for k in ("source","head","tree","run","archive-sha256"):
        p.add_argument("--"+k,required=True)
    p.add_argument("--profile",choices=tuple(pack.PROFILES),default="legacy")
    a=p.parse_args()
    result=verify(a.package,a.output,a.source,a.head,a.tree,a.run,a.archive_sha256,a.profile)
    print(json.dumps(result,sort_keys=True))
    print("Verified exact archive and restored frontend Build Output. No provider access or deployment.")

if __name__=="__main__":
    try:main()
    except (ValueError,OSError,KeyError,TypeError,AttributeError,tarfile.TarError) as exc:
        raise SystemExit("Cloudflare package verification stopped: "+str(exc)) from None
