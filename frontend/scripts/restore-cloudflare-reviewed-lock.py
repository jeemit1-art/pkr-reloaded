#!/usr/bin/env python3
"""Read only the exact independently inspected dependency archive.
No network in this script. No secret files or archive extraction to arbitrary paths.
"""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

def sha(data): return hashlib.sha256(data).hexdigest()
def git_blob(data): return hashlib.sha1(("blob "+str(len(data))+"\0").encode()+data).hexdigest()

def lock_bytes(review,archive=None):
    if archive is None:
        data=Path("cloudflare/package-lock.json").read_bytes()
    else:
        p=Path(archive)
        if not p.is_file() or p.stat().st_size>2_000_000 or sha(p.read_bytes())!=review["archiveSha256"]:
            raise ValueError("Unreviewed lock archive")
        with zipfile.ZipFile(p) as z:
            rows=[x for x in z.infolist() if x.filename=="package-lock.json"]
            if len(rows)!=1 or rows[0].is_dir() or rows[0].file_size!=review["lockBytes"]:
                raise ValueError("Unexpected dependency lock entry")
            data=z.read(rows[0])
    if len(data)!=review["lockBytes"] or sha(data)!=review["lockSha256"] or git_blob(data)!=review["lockGitBlob"]:
        raise ValueError("Reviewed Cloudflare dependency bytes do not match")
    return data

def main():
    if len(sys.argv)>2: raise ValueError("Usage: restore-cloudflare-reviewed-lock.py [archive]")
    review=json.loads(Path("cloudflare/package-lock.review.json").read_text())
    if review.get("schema")!=1 or review.get("repository")!="jeemit1-art/pkr-reloaded" or review.get("audit",{}).get("total")!=0:
        raise ValueError("Invalid reviewed Cloudflare dependency manifest")
    data=lock_bytes(review,sys.argv[1] if len(sys.argv)==2 else None)
    path=Path("package-lock.json")
    if path.exists(): raise ValueError("Never overwrite existing candidate dependency lock")
    with path.open("xb") as out:out.write(data)
    print("PASS exact audited Cloudflare dependency lock restored "+review["lockSha256"])

if __name__=="__main__":
    try: main()
    except (OSError,ValueError,KeyError,zipfile.BadZipFile):
        raise SystemExit("Cloudflare lock restoration blocked: use the exact reviewed bytes; no fresh npm resolution") from None
