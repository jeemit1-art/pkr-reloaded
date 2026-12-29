"""PKR actual-schema and private-restore safeguards. No provider mutation."""
from pathlib import Path
import hashlib
import importlib.util
import json
import re
import sqlite3
import tomllib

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

PRODUCTION_DB="e21a4823-ef28-496a-9f49-fa3e04dc73bf"
PRODUCTION_KV="35132989116243c6b9a79f7a8151e328"
PRODUCTION_WORKER="pkr-reloaded-worker"
ACCOUNT="4b4794b983d6966f4207d2ff4fd8c991"
def verify_production_config(raw):
    d=tomllib.loads(raw)
    require(d.get("account_id")==ACCOUNT and d.get("name")==PRODUCTION_WORKER and d.get("main")=="src/index.ts","Production Worker config identity mismatch")
    require(d.get("d1_databases")==[{"binding":"DB","database_name":"pkr-db","database_id":PRODUCTION_DB}],"Production D1 config must preserve original database")
    require(d.get("kv_namespaces")==[{"binding":"KV","id":PRODUCTION_KV}],"Production KV config must preserve original storage")
    v=d.get("vars",{})
    require(v.get("PKR_ENV")=="production" and v.get("FRONTEND_URL")=="https://mypkr.app","Production origin/environment mismatch")
    require(not any(k in d for k in ("env","route","routes")),"Unexpected production environment or routing override")
    require(d.get("triggers",{}).get("crons")==["0 * * * *","* * * * *"],"Production scheduled jobs must be preserved")
def verify_production_bindings(data,db):
    b=data.get("bindings",[])
    require(db.get("uuid")==PRODUCTION_DB and db.get("name")=="pkr-db","Actual production database identity mismatch")
    require([x.get("id",x.get("database_id")) for x in b if x.get("type")=="d1" and x.get("name")=="DB"]==[PRODUCTION_DB],"Actual production D1 binding mismatch")
    require([x.get("namespace_id",x.get("id")) for x in b if x.get("type")=="kv_namespace" and x.get("name")=="KV"]==[PRODUCTION_KV],"Actual production KV binding mismatch")
    require([x.get("text") for x in b if x.get("type")=="plain_text" and x.get("name")=="PKR_ENV"]==["production"],"Actual production environment mismatch")
    require([x.get("text") for x in b if x.get("type")=="plain_text" and x.get("name")=="FRONTEND_URL"]==["https://mypkr.app"],"Actual production origin mismatch")
def app_tables(query):
    rows=query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
    names=[r["name"] for r in rows]
    require(len(names)==len(set(names)) and {"users","events","event_members","games","game_players","settlements","settlement_transfers","hands"}<=set(names),"Incomplete production application table inventory")
    for name in names:identifier(name)
    return tuple(sorted(names))
def record_counts(query,names):
    """Return aggregate counts only, in bounded queries; no customer rows leave D1."""
    require(bool(names) and len(names)==len(set(names)),"Invalid original table inventory")
    out={}
    for start in range(0,len(names),12):
        batch=names[start:start+12]
        sql="SELECT "+",".join("(SELECT COUNT(*) FROM "+identifier(t)+") AS "+identifier(t) for t in batch)
        rows=query(sql)
        require(len(rows)==1 and set(rows[0])==set(batch),"Incomplete record count result")
        for t in batch:
            n=rows[0][t]
            require(type(n) is int and n>=0,"Invalid record count")
            out[t]=n
    return out
def entitlement_counts(query):
    rows=query("SELECT COUNT(*) AS accounts, SUM(CASE WHEN plan='lifetime' THEN 1 ELSE 0 END) AS lifetime, SUM(CASE WHEN plan='starter' THEN 1 ELSE 0 END) AS starter, SUM(CASE WHEN plan='pro' THEN 1 ELSE 0 END) AS pro, SUM(CASE WHEN plan='trial' THEN 1 ELSE 0 END) AS trial, SUM(CASE WHEN stripe_subscription_id IS NOT NULL THEN 1 ELSE 0 END) AS linked FROM users")
    require(len(rows)==1 and set(rows[0])=={"accounts","lifetime","starter","pro","trial","linked"},"Unexpected subscription summary")
    result={k:0 if v is None else v for k,v in rows[0].items()}
    require(all(type(v) is int and v>=0 for v in result.values()),"Invalid subscription summary")
    require(sum(result[k] for k in ("lifetime","starter","pro","trial"))==result["accounts"],"Unreviewed existing subscription plan")
    return result
def preservation_baseline(query):
    names=app_tables(query)
    return {"tables":names,"counts":record_counts(query,names),"entitlements":entitlement_counts(query)}
def check_preservation(query,baseline):
    # New additive tables are allowed; no original table may disappear.
    require(set(baseline["tables"])<=set(app_tables(query)),"Existing production tables missing")
    require(record_counts(query,baseline["tables"])==baseline["counts"],"Existing production record counts changed; stop for review")
    require(entitlement_counts(query)==baseline["entitlements"],"Existing production subscription summary changed; stop for review")
