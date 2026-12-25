#!/usr/bin/env python3
"""Exact-commit, staging-only offline pilot deployment. No database writes.
Requires an authorised Cloudflare staging token from the environment.
Run after automated tests and explicit review. Never use production config.
"""
import argparse
import json
import os
import re
import subprocess
import tempfile
import tomllib
import urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
ACCOUNT="4b4794b983d6966f4207d2ff4fd8c991"
WORKER="pkr-reloaded-worker-staging"
DB="03577857-fc94-49ed-bd1b-5cd658aa0978"
KV="9e86adbcfb5d4817a32dfd4482d3dbf9"
URL="https://pkr-reloaded-worker-staging.jeemit1.workers.dev"
FRONTEND="https://pkr-reloaded-git-release-pkr-store-0293f1-jeemit1-arts-projects.vercel.app"
RELEASE_REF="refs/heads/release/pkr-store-beta-preflight-20261211"
FLAGS=("PKR_INTEGRITY_REVISIONS","PKR_INTEGRITY_STACKS","PKR_FINANCIAL_ACTOR_AUDIT","PKR_HISTORICAL_IMPORT_V1","PKR_SETTLEMENT_V2","PKR_HAND_TERMS_V1","PKR_HAND_ANTE_V1","PKR_HAND_STAGE_V1","PKR_OFFLINE_GUESTS_V1","PKR_TOURNAMENT_LATE_POLICY_V1")
OBJECTS={
 "game_player_revisions":"table","hand_stack_baselines":"table",
 "pkr_financial_actor_events":"table","pkr_financial_write_context":"table",
 "pkr_historical_imports":"table","settlement_transfers":"table","paid_carryover":"table",
 "tournament_state":"table","tournament_levels":"table","tournament_rebuys":"table","tournament_eliminations":"table",
 "hand_blind_terms":"table","hand_ante_terms":"table","hand_bb_ante_terms":"table","tournament_registration_policy":"table",
 "idx_hand_blind_terms_game":"index","trg_pkr_player_revision_insert":"trigger","trg_pkr_player_revision_update":"trigger",
 "trg_pkr_hand_blind_terms_insert":"trigger","trg_pkr_hand_blind_terms_immutable":"trigger",
 "trg_pkr_hand_ante_terms_insert":"trigger","trg_pkr_hand_ante_terms_immutable":"trigger",
 "trg_pkr_hand_bb_ante_terms_insert":"trigger","trg_pkr_hand_bb_ante_terms_immutable":"trigger",
 "trg_pkr_registration_policy_insert":"trigger","trg_pkr_registration_policy_update":"trigger"
}
def require(ok,reason):
    if not ok: raise RuntimeError(reason)
def command(*args,env=None):
    p=subprocess.run(args,cwd=ROOT,text=True,capture_output=True,env=env)
    require(p.returncode==0,"Command failed: "+" ".join(args[:3])+" (exit "+str(p.returncode)+")")
    return p.stdout.strip()
def validate_config(raw,commit):
    d=tomllib.loads(raw)
    require(re.fullmatch(r"[a-f0-9]{40}",commit),"Expected exact commit SHA")
    require(d.get("account_id")==ACCOUNT and d.get("name")==WORKER and d.get("main")=="src/index.ts","Unexpected staging worker identity")
    require(d.get("keep_vars") is True and d.get("workers_dev") is True and not any(k in d for k in ("routes","route","triggers","zone_id","env")),"Unsafe staging routes or config")
    require(d.get("d1_databases")==[{"binding":"DB","database_name":"pkr-reloaded-db-staging","database_id":DB}],"Unexpected staging database")
    require(d.get("kv_namespaces")==[{"binding":"KV","id":KV}],"Unexpected staging KV")
    v=d.get("vars",{})
    require(v.get("PKR_ENV")=="staging" and v.get("FRONTEND_URL")==FRONTEND,"Unexpected staging environment")
    require(not any(k in v for k in ("JWT_SECRET","GOOGLE_CLIENT_SECRET","CLOUDFLARE_API_TOKEN","STRIPE_SECRET_KEY","PKR_CONTACT_KEY")),"Do not store secrets in config")
    start=raw.index("[vars]")+len("[vars]")
    end=raw.find("\n[",start)
    if end<0:end=len(raw)
    block=raw[start:end]
    for key in (*FLAGS,"PKR_RELEASE_COMMIT"):
        block=re.sub(r"(?m)^\s*"+re.escape(key)+r"\s*=\s*[^\n]*\n?","",block)
    generated=raw[:start]+"\n"+ "\n".join(k+' = "1"' for k in FLAGS)+'\nPKR_RELEASE_COMMIT = "'+commit+'"\n'+block.lstrip("\n")+raw[end:]
    check=tomllib.loads(generated)
    require(check["name"]==WORKER and check["d1_databases"]==d["d1_databases"] and check["kv_namespaces"]==d["kv_namespaces"] and all(check["vars"].get(k)=="1" for k in FLAGS) and check["vars"]["PKR_RELEASE_COMMIT"]==commit,"Generated configuration failed validation")
    return generated
def api(method,path,body=None):
    token=os.environ.get("CLOUDFLARE_API_TOKEN")
    require(token,"Dedicated staging deployment token is unavailable")
    url="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT+path
    req=urllib.request.Request(url,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},data=None if body is None else json.dumps(body).encode())
    with urllib.request.urlopen(req,timeout=30) as response: data=json.load(response)
    require(data.get("success") is True,"Cloudflare rejected staging request")
    return data["result"]
def verify_secret_bindings(bindings):
    required={"GOOGLE_CLIENT_SECRET","JWT_SECRET","PKR_CONTACT_KEY"}
    by_name={name:[x.get("type") for x in bindings if x.get("name")==name] for name in required}
    missing=sorted(name for name,types in by_name.items() if types!=["secret_text"])
    require(not missing,"Staging requires protected secret bindings: "+", ".join(missing))
    # No live billing credentials belong in the offline-only staging pilot.
    require(not any(x.get("name") in ("STRIPE_SECRET_KEY","STRIPE_WEBHOOK_SECRET") for x in bindings),
            "Unexpected billing credentials in offline staging; isolate subscription testing first")

def settings():
    data=api("GET","/workers/scripts/"+WORKER+"/settings")
    b=data.get("bindings",[])
    verify_secret_bindings(b)
    require([x.get("id",x.get("database_id")) for x in b if x.get("type")=="d1" and x.get("name")=="DB"]==[DB],"Deployed staging D1 does not match")
    require([x.get("namespace_id",x.get("id")) for x in b if x.get("type")=="kv_namespace" and x.get("name")=="KV"]==[KV],"Deployed staging KV does not match")
    require(any(x.get("name")=="PKR_ENV" and x.get("text")=="staging" for x in b),"Deployed staging environment does not match")
    return {x["name"]:x.get("text") for x in b if x.get("type")=="plain_text" and x.get("name") in (*FLAGS,"PKR_RELEASE_COMMIT","FRONTEND_URL")}
def schema():
    db=api("GET","/d1/database/"+DB)
    require(db.get("uuid")==DB and db.get("name")=="pkr-reloaded-db-staging","Staging database identity mismatch")
    names=",".join("'"+n+"'" for n in OBJECTS)
    result=api("POST","/d1/database/"+DB+"/query",{"sql":"SELECT name,type FROM sqlite_master WHERE name IN ("+names+")"})
    rows={x["name"]:x["type"] for item in result for x in item.get("results",[])}
    require(rows==OBJECTS,"Missing staging schema objects: "+", ".join(sorted(set(OBJECTS)-set(rows))))
    result=api("POST","/d1/database/"+DB+"/query",{"sql":"SELECT COUNT(*) AS missing FROM game_players gp LEFT JOIN game_player_revisions r ON r.game_id=gp.game_id AND r.user_id=gp.user_id WHERE r.revision IS NULL"})
    require(result[0]["results"][0]["missing"]==0,"Missing player revision rows; review staging before activation")
def require_current_head(commit):
    require(command("git","ls-remote","origin",RELEASE_REF).split()==[commit,RELEASE_REF],"A newer staging head exists; review before deployment")

def health(commit):
    req=urllib.request.Request(URL+"/health",headers={"Cache-Control":"no-cache"})
    with urllib.request.urlopen(req,timeout=30) as response: data=json.load(response)
    require(data.get("ok") is True and data.get("environment")=="staging" and data.get("staging_commit")==commit and data.get("release_commit")==commit,"Staging exact-commit health mismatch")
    keys=("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")
    require(all(data.get("offline_pilot",{}).get(k) is True for k in keys),"Offline pilot features not confirmed by health")
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-commit",required=True)
    parser.add_argument("--deploy",action="store_true",help="Explicitly deploy after exact-head validation")
    a=parser.parse_args()
    require(command("git","rev-parse","HEAD")==a.expected_commit,"Checked-out commit differs from reviewed SHA")
    require(not command("git","status","--porcelain","--untracked-files=no"),"Tracked worktree has changes")
    command("node","scripts/check-staging-config.mjs")
    cfg=validate_config((ROOT/"wrangler.staging.toml").read_text(),a.expected_commit)
    schema();settings()
    print("Verified isolated staging identity, required schema and player revisions.",flush=True)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-staging-release-",dir=ROOT,delete=False) as tmp:
        tmp.write(cfg);path=Path(tmp.name)
    try:
        with tempfile.TemporaryDirectory() as out:
            # Dry run and deploy use the same generated staging config.
            command("npx","--no-install","wrangler","deploy","--config",path.name,"--keep-vars","--dry-run","--outdir",out)
        print("Staging Worker packaging passed.",flush=True)
        if not a.deploy:return
        require_current_head(a.expected_commit)
        command("npx","--no-install","wrangler","deploy","--config",path.name,"--keep-vars")
        after=settings()
        require(all(after.get(k)=="1" for k in FLAGS) and after.get("PKR_RELEASE_COMMIT")==a.expected_commit and after.get("FRONTEND_URL")==FRONTEND,"Staging bindings not confirmed after deployment; inspect before retry")
        health(a.expected_commit)
        print("Exact staging commit and offline pilot flags confirmed. No production deployment or database writes.",flush=True)
    finally:path.unlink(missing_ok=True)
if __name__=="__main__":main()
