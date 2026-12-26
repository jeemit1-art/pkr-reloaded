"""PKR actual-schema and private-restore safeguards. No provider mutation."""
from pathlib import Path
import hashlib
import importlib.util
import json
import re
import sqlite3

ROOT=Path(__file__).resolve().parents[1]
FIXTURE=ROOT/"tests/fixtures/hosting-parity-staging-schema.sql"
HELD={"pkr_billing_checkout_attempts","pkr_billing_lifecycle_locks","pkr_billing_event_receipts"}
def require(ok,reason):
    if not ok:raise RuntimeError(reason)
def identifier(name):
    require(isinstance(name,str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*",name),"Unexpected schema identifier")
    return '"'+name+'"'
def schema_contract():
    with sqlite3.connect(":memory:") as db:
        db.executescript(FIXTURE.read_text(encoding="utf-8"))
        objects=dict(db.execute("SELECT name,type FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"))
        columns={name:{r[1]:(r[2].upper(),r[3],r[5]) for r in db.execute("PRAGMA table_info("+identifier(name)+")")}
                 for name,kind in objects.items() if kind=="table"}
    require(len(objects)>=150 and len(columns)>=35,"Invalid reviewed schema contract")
    return objects,columns
def check_stage_schema(read):
    """read(sql) must return a list of D1 statement result envelopes."""
    objects,columns=schema_contract()
    inventory=read("SELECT name,type FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
    require(isinstance(inventory,list) and len(inventory)==1,"Invalid schema inventory")
    actual={r["name"]:r["type"] for r in inventory[0]["results"]}
    missing=sorted(n for n,t in objects.items() if actual.get(n)!=t)
    require(not missing,"Staging schema objects missing or incompatible: "+",".join(missing))
    names=sorted(columns)
    for start in range(0,len(names),12):
        batch=names[start:start+12]
        answers=read(";".join("PRAGMA table_info("+identifier(n)+")" for n in batch))
        require(len(answers)==len(batch),"Incomplete staging schema-column inventory")
        for name,result in zip(batch,answers):
            current={r["name"]:(r["type"].upper(),r["notnull"],r["pk"]) for r in result["results"]}
            missing=sorted(c for c,v in columns[name].items() if current.get(c)!=v)
            require(not missing,"Staging schema columns missing or incompatible: "+name+"."+(","+name+".").join(missing))
    return len(objects),sum(len(c) for c in columns.values())
def compile_candidate(db,allow_held=False,src=ROOT/"src"):
    spec=importlib.util.spec_from_file_location("literal_audit",ROOT/"scripts/check-staging-queries.py")
    a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
    count=0;dynamic=[];errors=[];held=[]
    for path in sorted(src.rglob("*.ts")):
        if path.name.endswith((".test.ts",".bak.ts")):continue
        source=path.read_text(encoding="utf-8")
        for match in a.PREPARE_START.finditer(source):
            q=a.extract_literal(source,match.end(),match.group(1))
            if not a.SQL_START.match(q):continue
            loc=str(path.relative_to(src))+":"+str(source.count("\n",0,match.start())+1)
            if "$"+"{" in q:dynamic.append(loc);continue
            try:db.execute("EXPLAIN "+q,[None]*q.count("?"));count+=1
            except sqlite3.Error as e:
                if allow_held and path.name in ("billing-checkout.ts","billing-lifecycle.ts") and str(e) in {"no such table: "+x for x in HELD}:held.append(loc)
                else:errors.append(loc)
    # Only source locations are disclosed; a restored production export must
    # never be printed, even on a failed compile.
    require(count>=100,"Insufficient candidate SQL coverage")
    require(not errors,"Candidate schema compilation failed at "+",".join(errors))
    return {"literal":count,"dynamic_not_covered":len(dynamic),"held_billing":len(held)}
def original_columns(db):
    tables=[r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {t:tuple(r[1] for r in db.execute("PRAGMA table_info("+identifier(t)+")")) for t in tables}
def private_record_snapshot(db,columns):
    """Exact original-column multiset comparison, including text/BLOB/null and duplicates.
    The snapshot stays in process memory. Never log the digests or private rows."""
    def encode(v):
        if isinstance(v,bytes):return ["blob",v.hex()]
        if v is None:return ["null"]
        if isinstance(v,int):return ["int",str(v)]
        if isinstance(v,float):return ["real",v.hex()]
        if isinstance(v,str):return ["text",v]
        raise RuntimeError("Unexpected private data type")
    result={}
    for table,names in sorted(columns.items()):
        require(bool(names),"Original table has no columns")
        present={r[1] for r in db.execute("PRAGMA table_info("+identifier(table)+")")}
        require(set(names)<=present,"Original table or column missing: "+table)
        hashes=[]
        for row in db.execute("SELECT "+",".join(identifier(n) for n in names)+" FROM "+identifier(table)):
            hashes.append(hashlib.sha256(json.dumps([encode(v) for v in row],ensure_ascii=True,separators=(",",":")).encode()).digest())
        digest=hashlib.sha256(b"".join(sorted(hashes))).hexdigest()
        result[table]=(len(hashes),digest)
    return result
def require_records_preserved(db,columns,before):
    after=private_record_snapshot(db,columns)
    changed=[t for t in before if before[t]!=after.get(t)]
    require(not changed,"Private restore rehearsal changed original records: "+",".join(changed))
