#!/usr/bin/env python3
"""Read-only review of a production-target compiled output. Never publishes."""
import importlib.util
import gzip
import io
import shutil
import tarfile
import json
from pathlib import Path
import re
import sys
import tempfile

HERE=Path(__file__).resolve().parent
def load(name, filename):
    spec=importlib.util.spec_from_file_location(name,HERE/filename)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
pack=load("production_review_inventory","package-cloudflare-stage.py")
publisher=load("review_existing_config","publish-cloudflare-stage.py")
TARGET="pkr-reloaded-frontend"
API="https://pkr-reloaded-worker.jeemit1.workers.dev"

def verify(root, source, tree):
    if not all(re.fullmatch(r"[a-f0-9]{40}",x) for x in (source,tree)):
        raise ValueError("Exact source and tree required")
    rows=pack.inventory(root)
    def read(path):
        if path.stat().st_size>1024*1024: raise ValueError("Oversized configuration")
        return json.loads(path.read_text())
    if read(root/"config.json")!=publisher.EXPECTED_ROOT:
        raise ValueError("Unreviewed Build Output root")
    if read(root/"workers/default/worker.config.json")!={**publisher.EXPECTED_WORKER,"name":TARGET}:
        raise ValueError("Unreviewed production Worker or bindings")
    if {p.name for p in root.iterdir()}!={"config.json","workers"} or {p.name for p in (root/"workers").iterdir()}!={"default"}:
        raise ValueError("Unexpected additional output")
    if not (root/"workers/default/bundle/index.js").is_file():
        raise ValueError("Missing Worker entry module")
    proof_count=0
    for row in rows:
        # A staging-only review mount must never leak into the production package.
        if "pkr-review" in Path(row["path"]).parts or row["path"].endswith("/review-proof.json") or row["path"]=="review-proof.json":
            raise ValueError("Staging review assets in production output")
        if row["path"].endswith("/release-proof.json") or row["path"]=="release-proof.json":
            proof_count+=1
            if row["bytes"]>4096 or read(root/row["path"])!={"schema":1,"commit":source,"environment":"production","api_origin":API}:
                raise ValueError("Mismatched production proof")
    if proof_count==0:
        raise ValueError("Missing exact production release proof")
    return {"schema":1,"sourceSha":source,"sourceTree":tree,"target":TARGET,
            "productionBuildExecuted":True,"outputValidated":True,"files":rows,
            "localRuntimeVerified":False,"remoteDeployment":False,"commercialApproval":False,
            "domainAssignment":False,"paidCheckoutAuthorised":False}


def write_review_archive(root, rows, archive):
    # Not a staging publisher format. Temporary review files only.
    with archive.open("xb") as raw:
        with gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode="w", format=tarfile.PAX_FORMAT) as tar:
                for row in rows:
                    src=root/row["path"]
                    info=tar.gettarinfo(str(src), arcname="production-review-only/"+row["path"])
                    if not info.isfile() or info.size!=row["bytes"]:
                        raise ValueError("Output changed during review packaging")
                    info.uid=info.gid=0
                    info.uname=info.gname=""
                    info.mtime=0
                    info.mode=0o644
                    with src.open("rb") as data:
                        tar.addfile(info, data)

def restore_review_archive(archive, destination, rows):
    if len(rows)>pack.MAX_FILES or sum(row["bytes"] for row in rows)>pack.MAX_BYTES:
        raise ValueError("Review archive exceeds inventory bounds")
    expected={"production-review-only/"+row["path"]:row for row in rows}
    if len(expected)!=len(rows):
        raise ValueError("Duplicate inventory entry")
    destination.mkdir(exist_ok=False)
    seen=set()
    with tarfile.open(archive, mode="r|gz") as tar:
        for member in tar:
            row=expected.get(member.name)
            if row is None or member.name in seen or not member.isfile() or member.size!=row["bytes"]:
                raise ValueError("Unexpected, duplicate or nonregular review archive entry")
            relative=pack.safe_relative(row["path"])
            out=destination.joinpath(*relative.parts)
            out.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as src, out.open("xb") as target:
                shutil.copyfileobj(src,target,1024*1024)
            if out.stat().st_size!=row["bytes"] or pack.sha256_file(out)!=row["sha256"]:
                raise ValueError("Review archive content digest mismatch")
            seen.add(member.name)
    if seen!=set(expected):
        raise ValueError("Incomplete review archive")
    if pack.inventory(destination)!=rows:
        raise ValueError("Restored output inventory differs")

def roundtrip(root, source, tree, retain=None):
    result=verify(root,source,tree)
    rows=result["files"]
    with tempfile.TemporaryDirectory(prefix="pkr-production-review-package.") as tmp:
        tmp=Path(tmp)
        first=tmp/"review-only.tar.gz"
        second=tmp/"repeat-review-only.tar.gz"
        write_review_archive(root,rows,first)
        write_review_archive(root,rows,second)
        digest=pack.sha256_file(first)
        if pack.sha256_file(second)!=digest or pack.inventory(root)!=rows:
            raise ValueError("Review package is not reproducible or original output changed")
        restored=tmp/"restored"
        restore_review_archive(first,restored,rows)
        if verify(restored,source,tree)!=result:
            raise ValueError("Restored release configuration or identity differs")
        result.update({"reviewArchiveSha256":digest,"reviewArchiveBytes":first.stat().st_size,
                       "reviewArchiveRoundtripVerified":True,"reviewArchiveDeterministic":True,
                       "publishableArchiveRetained":False,"rollbackVerified":False})
        if retain is not None:
            # Copy the exact restored and verified bytes, not a new build or a publisher package.
            with first.open("rb") as src, retain.open("xb") as dst:
                shutil.copyfileobj(src,dst,1024*1024)
            if retain.stat().st_size!=result["reviewArchiveBytes"] or pack.sha256_file(retain)!=digest:
                retain.unlink()
                raise ValueError("Retained review archive differs")
    return result

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp); bundle=root/"workers/default/bundle";bundle.mkdir(parents=True)
        (bundle/"index.js").write_text("export default {};")
        proof={"schema":1,"commit":"a"*40,"environment":"production","api_origin":API}
        config={**publisher.EXPECTED_WORKER,"name":TARGET}
        (root/"config.json").write_text(json.dumps(publisher.EXPECTED_ROOT))
        worker=root/"workers/default/worker.config.json"
        worker.write_text(json.dumps(config))
        p=bundle/"release-proof.json";p.write_text(json.dumps(proof))
        assert verify(root,"a"*40,"b"*40)["outputValidated"]
        evidence=roundtrip(root,"a"*40,"b"*40)
        assert evidence["reviewArchiveRoundtripVerified"] and evidence["reviewArchiveDeterministic"]
        assert not evidence["publishableArchiveRetained"] and not evidence["rollbackVerified"]
        rows=verify(root,"a"*40,"b"*40)["files"]
        with tempfile.TemporaryDirectory() as retained_tmp:
            retained=Path(retained_tmp)/"production-review-only.tar.gz"
            copied=roundtrip(root,"a"*40,"b"*40,retained)
            assert copied==evidence and pack.sha256_file(retained)==evidence["reviewArchiveSha256"]
            restore_review_archive(retained,Path(retained_tmp)/"restored",rows)
            assert verify(Path(retained_tmp)/"restored","a"*40,"b"*40)==verify(root,"a"*40,"b"*40)
            try: roundtrip(root,"a"*40,"b"*40,retained)
            except FileExistsError: pass
            else: raise AssertionError("Existing retained archive overwritten")
        with tempfile.TemporaryDirectory() as bad_tmp:
            bad_tmp=Path(bad_tmp)
            for case,name,kind,data in [
                ("traversal","../escaped",tarfile.REGTYPE,b"x"),
                ("symlink","production-review-only/config.json",tarfile.SYMTYPE,b""),
                ("tamper","production-review-only/config.json",tarfile.REGTYPE,b"x"*next(r["bytes"] for r in rows if r["path"]=="config.json")),
                ("missing",None,tarfile.REGTYPE,b""),
            ]:
                archive=bad_tmp/(case+".tar.gz")
                with tarfile.open(archive,"w:gz") as tar:
                    if name is not None:
                        info=tarfile.TarInfo(name)
                        info.type=kind
                        info.size=len(data)
                        if kind==tarfile.SYMTYPE: info.linkname="../escaped"
                        tar.addfile(info,io.BytesIO(data))
                try: restore_review_archive(archive,bad_tmp/case,rows)
                except ValueError: pass
                else: raise AssertionError("Unsafe review archive accepted: "+case)
            assert not (bad_tmp/"escaped").exists()

        def rejects():
            try: verify(root,"a"*40,"b"*40)
            except ValueError: return
            raise AssertionError("Unsafe output accepted")
        for patch in ({"name":"pkr-reloaded-frontend-staging"},{"env":{"DB":{"type":"d1"}}},{"triggers":{"routes":["mypkr.app/*"]}}):
            worker.write_text(json.dumps({**config,**patch}));rejects()
        worker.write_text(json.dumps(config))
        p.write_text(json.dumps({**proof,"commit":"c"*40}));rejects()
        p.write_text(json.dumps(proof))
        p.unlink();rejects();p.write_text(json.dumps(proof))
        review=bundle/"pkr-review";review.mkdir()
        (review/"index.html").write_text("staging only");rejects()
        (review/"index.html").unlink();review.rmdir()
        (bundle/"review-proof.json").write_text("{}");rejects()
        (bundle/"review-proof.json").unlink()
        (bundle/".env").write_text("fictional");rejects()
        (bundle/".env").unlink()
        (bundle/"linked").symlink_to(p);rejects()
    print("PASS production output validation and rejection fixtures")

if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]: self_test()
    elif len(sys.argv)==4: print(json.dumps(roundtrip(Path(sys.argv[1]),sys.argv[2],sys.argv[3]),indent=2))
    elif len(sys.argv)==6 and sys.argv[4]=="--retain-review-archive":
        print(json.dumps(roundtrip(Path(sys.argv[1]),sys.argv[2],sys.argv[3],Path(sys.argv[5])),indent=2))
    else: raise SystemExit("Use --self-test or root source tree [--retain-review-archive path]; no publication command")
