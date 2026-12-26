#!/usr/bin/env python3
"""Compile actual deployed source SQL against observed schema-only metadata. No provider access."""
from pathlib import Path
import importlib.util
import sqlite3
import subprocess
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("literal",ROOT/"scripts/check-staging-queries.py")
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
SHA="af69285b30697fdc3ed796d087d277914e616792"
HELD={"pkr_billing_checkout_attempts","pkr_billing_lifecycle_locks","pkr_billing_event_receipts"}
def git(*args):return subprocess.check_output(["git",*args],cwd=ROOT.parent,text=True)
def audit(db,held):
    count=0;errors=[];dynamic=[];deferred=[]
    for path in git("ls-tree","-r","--name-only",SHA,"worker/src").splitlines():
        if not path.endswith(".ts") or path.endswith((".test.ts",".bak.ts")):continue
        s=git("show",SHA+":"+path)
        for match in a.PREPARE_START.finditer(s):
            q=a.extract_literal(s,match.end(),match.group(1))
            if not a.SQL_START.match(q):continue
            loc=f"{path}:{s.count(chr(10),0,match.start())+1}"
            if "\u0024{" in q:dynamic.append(loc);continue
            try:db.execute("EXPLAIN "+q,[None]*q.count("?"));count+=1
            except sqlite3.Error as e:
                if held and path in ("worker/src/billing-checkout.ts","worker/src/billing-lifecycle.ts") and str(e) in {"no such table: "+x for x in HELD}:deferred.append(loc+" "+str(e))
                else:errors.append(loc+" "+str(e))
    print(f"Actual schema: {count} literal SQL compiled, {len(dynamic)} dynamic SQL not covered, {len(deferred)} held billing statements")
    for d in deferred:print("HELD",d)
    for e in errors:print("FAIL",e)
    assert count>=100
    assert not errors,"Actual schema compatibility failure"
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript((ROOT/"tests/fixtures/hosting-parity-staging-schema.sql").read_text())
audit(db,True)
for name in ("20261225_billing_checkout_attempts.sql","20261225_billing_lifecycle.sql"):db.executescript((ROOT/"migrations"/name).read_text())
audit(db,False)
