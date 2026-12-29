#!/usr/bin/env python3
"""Read-only private production M0 capture and comparison.
No D1 imports, schema writes, DNS changes, deployment or customer-data artifacts.
The owner-retained encrypted recovery copy remains outside GitHub."""
import importlib.util,json,os,re,sqlite3,sys,tempfile,time,urllib.request
from pathlib import Path
import production_preservation_m0 as m
from hosting_parity_guard import preservation_baseline,check_preservation,PRODUCTION_DB
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("release",HERE/"deploy-settlement-v2-production.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
def recovery_bookmark():
    req=urllib.request.Request("https://api.cloudflare.com/client/v4/accounts/"+r.ACCOUNT+"/d1/database/"+PRODUCTION_DB+"/time_travel/bookmark",headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_API_TOKEN"],"Accept":"application/json","Cache-Control":"no-cache"})
    with urllib.request.build_opener(r.NoProviderRedirect()).open(req,timeout=25) as response:
        body=response.read(65537);m.require(response.status==200 and len(body)<=65536,"D1 recovery bookmark unavailable")
    doc=json.loads(body);value=doc.get("result",{}).get("bookmark")
    m.require(doc.get("success") is True and m.bookmark(value),"D1 recovery bookmark missing")
    return value
def current(q):
    m.require(r.command("git","rev-parse","HEAD").strip()==q["main"] and r.command("git","ls-remote","origin","refs/heads/main").strip().split()==[q["main"],"refs/heads/main"] and r.command("git","ls-remote","origin",m.CHECKPOINT).strip().split()==[q["previous_live"],m.CHECKPOINT],"Production or milestone checkpoint moved")
    r.verify_target()
def capture(q,env):
    current(q)
    m.require(recovery_bookmark()==q["backup_bookmark"],"Live D1 moved since the retained backup; refresh owner recovery copy")
    live=preservation_baseline(r.remote_query)
    def save(db,financial):
        m.require(recovery_bookmark()==q["backup_bookmark"],"Live D1 changed during restore rehearsal")
        baseline=m.snapshot(db)
        m.require(all(baseline["records"][k][0]==n for k,n in live["counts"].items() if k!=m.POLICY),"Restored original table counts differ")
        state={"main":q["main"],"stage":q["stage"],"run":env["GITHUB_RUN_ID"],"attempt":env["GITHUB_RUN_ATTEMPT"],"bookmark":q["backup_bookmark"],"captured":int(time.time()),"phase":"captured","baseline":baseline,"live":{"tables":list(live["tables"]),"counts":live["counts"],"entitlements":live["entitlements"]},"financial":{k:list(v) for k,v in financial.items()}}
        m.write_state(m.private_state_path(env),state)
    r.preflight_backup(snapshot_callback=save)
    check_preservation(r.remote_query,live)
    m.require(recovery_bookmark()==q["backup_bookmark"],"Live D1 changed after private backup; stop before first mutation")
    print("M0 PASS fresh private export, integrity, complete original record snapshot and exact retained recovery bookmark; no mutation.",flush=True)
def verify(q,env):
    current(q);state=m.read_state(env,q)
    check_preservation(r.remote_query,state["live"])
    m.require(all(list(r.aggregate(t))==v for t,v in state["financial"].items()),"Original financial aggregates changed")
    with tempfile.TemporaryDirectory(prefix="pkr-m0-private-verify-") as directory:
        db=r.restored_extensions(Path(directory)/"restore.sql")
        try:m.compare(db,state["baseline"],True)
        finally:db.close()
    check_preservation(r.remote_query,state["live"])
    m.require(all(list(r.aggregate(t))==v for t,v in state["financial"].items()),"Financial records changed during final restore")
    state["phase"]="verified"
    path=m.private_state_path(env)
    fd=os.open(path,os.O_WRONLY|os.O_TRUNC|os.O_NOFOLLOW)
    with os.fdopen(fd,"w",encoding="utf-8") as f:json.dump(state,f,separators=(",",":"))
    print("M0 PASS independent full original-row comparison, ledger, entitlement and original D1/KV preservation.",flush=True)
def main():
    os.umask(0o077)
    q=m.context(os.environ)
    if sys.argv[1:]==["capture"]:capture(q,os.environ)
    elif sys.argv[1:]==["verify"]:verify(q,os.environ)
    else:raise RuntimeError("Exact M0 mode required")
if __name__=="__main__":
    try:main()
    except Exception:raise SystemExit("M0 preservation gate stopped. No private records or digests disclosed; review backup, maintenance window and release state before retry.") from None
