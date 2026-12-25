#!/usr/bin/env python3
"""Restore only the exact, independently audited, source-controlled lock."""
import hashlib
import json
from pathlib import Path
import sys

def sha(data): return hashlib.sha256(data).hexdigest()
def git_blob(data): return hashlib.sha1(("blob "+str(len(data))+"\0").encode()+data).hexdigest()

def lock_bytes(review, source=Path("cloudflare/package-lock.json")):
    if review.get("schema")!=1 or review.get("repository")!="jeemit1-art/pkr-reloaded" or review.get("audit",{}).get("total")!=0:
        raise ValueError("Invalid reviewed Cloudflare dependency manifest")
    if not source.is_file() or source.is_symlink() or source.stat().st_size!=review["lockBytes"]:
        raise ValueError("Exact tracked Cloudflare dependency lock required")
    data=source.read_bytes()
    if len(data)!=review["lockBytes"] or sha(data)!=review["lockSha256"] or git_blob(data)!=review["lockGitBlob"]:
        raise ValueError("Reviewed Cloudflare dependency bytes do not match")
    return data

def main():
    if len(sys.argv)!=1: raise ValueError("Usage: restore-cloudflare-reviewed-lock.py")
    review=json.loads(Path("cloudflare/package-lock.review.json").read_text())
    data=lock_bytes(review)
    path=Path("package-lock.json")
    if path.exists() or path.is_symlink(): raise ValueError("Never overwrite existing candidate dependency lock")
    with path.open("xb") as out:out.write(data)
    print("PASS exact audited Cloudflare dependency lock restored "+review["lockSha256"])

if __name__=="__main__":
    try: main()
    except (OSError,ValueError,KeyError,TypeError,AttributeError):
        raise SystemExit("Cloudflare lock restoration blocked: use the exact tracked reviewed bytes; no artifact recovery or fresh npm resolution") from None
