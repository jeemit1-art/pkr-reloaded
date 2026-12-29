#!/usr/bin/env python3
"""Restore only the exact previously inspected native lock artifact.
No network or credentials in this script. A committed lock takes precedence;
never overwrite an incompatible lock or resolve fresh dependency versions.
"""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile

ROOT=Path(__file__).resolve().parents[1]

def digest(data): return hashlib.sha256(data).hexdigest()

def extract_reviewed_lock(archive,review):
    if not archive.is_file() or archive.stat().st_size>2_000_000:
        raise ValueError("Missing or oversized lock archive")
    if digest(archive.read_bytes())!=review["archiveSha256"]:
        raise ValueError("Reviewed archive digest mismatch")
    with zipfile.ZipFile(archive) as z:
        entries=z.infolist()
        if review.get("archiveFormat") in ("picker-candidate-bundle","font-candidate-bundle","security-candidate-bundle"):
            extra={"picker-candidate-bundle":"config.json","font-candidate-bundle":"font-manifest.json","security-candidate-bundle":"audit.json"}[review["archiveFormat"]]
            expected={"package-lock.json","package.json","lock-delta.json","candidate-evidence.json",extra}
            if len(entries)!=len(expected) or {e.filename for e in entries}!=expected or any(e.is_dir() or e.file_size>1_000_000 for e in entries):
                raise ValueError("Unexpected candidate archive structure")
            lock_entry=next(e for e in entries if e.filename=="package-lock.json")
        else:
            if len(entries)!=1 or entries[0].filename!="package-lock.json":
                raise ValueError("Unexpected lock archive structure")
            lock_entry=entries[0]
        if lock_entry.is_dir() or lock_entry.file_size!=review["lockBytes"]:
            raise ValueError("Unexpected reviewed lock entry")
        data=z.read(lock_entry)
    if len(data)!=review["lockBytes"] or digest(data)!=review["lockSha256"]:
        raise ValueError("Reviewed lock digest mismatch")
    return data

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive",required=True,type=Path)
    args=parser.parse_args()
    review=json.loads((ROOT/"package-lock.review.json").read_text())
    target=ROOT/"package-lock.json"
    try:
        data=extract_reviewed_lock(args.archive,review)
        if target.exists():
            if target.read_bytes()!=data: raise ValueError("Existing native lock differs; do not overwrite")
        else:
            with target.open("xb") as f: f.write(data)
        print("PASS exact reviewed artifact restored; lock SHA-256 "+review["lockSha256"])
    except (OSError,ValueError,KeyError,zipfile.BadZipFile):
        raise SystemExit("Reviewed lock restoration failed; use the exact reviewed committed lock instead. No fresh npm resolution.") from None

if __name__=="__main__":main()
