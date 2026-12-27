#!/usr/bin/env python3
"""Read-only review of a production-target compiled output. Never publishes."""
import importlib.util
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
    for row in rows:
        if row["path"].endswith("/release-proof.json") or row["path"]=="release-proof.json":
            if row["bytes"]>4096 or read(root/row["path"])!={"schema":1,"commit":source,"environment":"production","api_origin":API}:
                raise ValueError("Mismatched production proof")
    return {"schema":1,"sourceSha":source,"sourceTree":tree,"target":TARGET,
            "productionBuildExecuted":True,"outputValidated":True,"files":rows,
            "localRuntimeVerified":False,"remoteDeployment":False,"commercialApproval":False,
            "domainAssignment":False,"paidCheckoutAuthorised":False}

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
        def rejects():
            try: verify(root,"a"*40,"b"*40)
            except ValueError: return
            raise AssertionError("Unsafe output accepted")
        for patch in ({"name":"pkr-reloaded-frontend-staging"},{"env":{"DB":{"type":"d1"}}},{"triggers":{"routes":["mypkr.app/*"]}}):
            worker.write_text(json.dumps({**config,**patch}));rejects()
        worker.write_text(json.dumps(config))
        p.write_text(json.dumps({**proof,"commit":"c"*40}));rejects()
        p.write_text(json.dumps(proof))
        (bundle/".env").write_text("fictional");rejects()
        (bundle/".env").unlink()
        (bundle/"linked").symlink_to(p);rejects()
    print("PASS production output validation and rejection fixtures")

if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]: self_test()
    elif len(sys.argv)==4: print(json.dumps(verify(Path(sys.argv[1]),sys.argv[2],sys.argv[3]),indent=2))
    else: raise SystemExit("Use --self-test or root source tree; no publication command")
