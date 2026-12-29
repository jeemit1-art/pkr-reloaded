#!/usr/bin/env python3
"""Protected coordinated advanced tournament staging update. No production or DNS mutations."""
import argparse
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import tempfile
import tomllib

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("reviewed_invitation_publisher",HERE/"update-branded-stage-invitations.py")
r=importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
u=r.u
m=r.m
pub=r.pub
backend=r.backend
require=r.require
FILE=".github/pkr-branded-advanced-tournament-update.json"
WORKFLOW=".github/workflows/branded-advanced-tournament-update.yml"
MIGRATION_PATH="worker/migrations/20261229_tournament_advanced.sql"
MIGRATION=ROOT/MIGRATION_PATH
OPERATION="existing_branded_staging_advanced_tournament_pair"
FLAG="PKR_TOURNAMENT_ADVANCED_V1"
TABLES={"pkr_tournament_advanced_snapshots","pkr_tournament_action_clock"}
OBJECTS=TABLES|{"idx_pkr_advanced_event","trg_pkr_advanced_immutable","trg_pkr_advanced_scope","trg_pkr_action_clock_scope_insert","trg_pkr_action_clock_scope_update"}
API_PATHS={"worker/src/index.ts","worker/src/types.ts","worker/src/routes/tournament-advanced.ts","worker/src/routes/tournament-advanced.test.ts","worker/src/tournament-advanced.ts","worker/src/tournament-advanced.test.ts",MIGRATION_PATH}

def digest():
    return hashlib.sha256(MIGRATION.read_bytes()).hexdigest()

def validate_request(q,parent,migration_hash):
    require(isinstance(q,dict) and q.get("operation")==OPERATION and q.get("allow_api_publish") is True
            and q.get("allow_database_migration") is True and q.get("activate_advanced_tournament") is True
            and pub.HASH.fullmatch(migration_hash) and q.get("migration_sha256")==migration_hash,
            "Exact isolated advanced tournament migration and activation must be approved")
    old={k:v for k,v in q.items() if k not in ("allow_database_migration","activate_advanced_tournament","migration_sha256")}
    old.update(operation="update_existing_branded_frontend_only",allow_api_publish=False)
    u.validate_request(old,parent)
    return q

def context(env,git=pub.git,read=pub.read_request_json,migration_hash=None):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_REF")==pub.REF
            and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),"Protected exact staging advanced tournament request required")
    parent=git("rev-parse","HEAD^")
    require(pub.SHA.fullmatch(parent) and git("diff","--name-only",parent,sha)==FILE,"Request must be a single-file protected merge")
    event=read(env["GITHUB_EVENT_PATH"])
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO
            and all(event.get(k) is False for k in ("forced","created","deleted")),"Stale or unapproved protected request")
    q=validate_request(read(ROOT/FILE),parent,migration_hash or digest())
    changes=set(git("diff","--name-only",q["previous_api"]["sha"],sha,"--","worker/src","worker/migrations","worker/package.json","worker/package-lock.json","worker/wrangler.staging.toml","worker/wrangler.toml").splitlines())
    require(changes==API_PATHS,"Unexpected API runtime, migration, configuration or dependency changes")
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Invalid exact candidate tree")
    return {"sha":sha,"tree":tree},q

def checked_schema(db):
    r.verify_integrity(db)
    return r.schema_inventory(db)

def rehearse(db):
    baseline=checked_schema(db)
    require(not OBJECTS.intersection(baseline),"Advanced tournament migration already present; inspect recovery state")
    columns=r.original_columns(db);records=r.private_record_snapshot(db,columns)
    first=None
    for _ in range(2):
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        after=checked_schema(db)
        require(set(after)-set(baseline)==OBJECTS and all(after.get(k)==v for k,v in baseline.items()),
                "Unexpected original schema change")
        require({k for k in OBJECTS if after[k][0]=="table"}==TABLES,"Unexpected new table inventory")
        require(all(db.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0]==0 for name in TABLES),
                "Unexpected pre-existing advanced tournament rows")
        r.require_records_preserved(db,columns,records)
        if first is not None:require(first==after,"Advanced tournament migration is not repeatable")
        first=after
    return first,columns,records

def verify_post_migration(db,expected,columns,records):
    require(checked_schema(db)==expected,"Hosted schema differs from private rehearsal")
    r.require_records_preserved(db,columns,records)
    require(all(db.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0]==0 for name in TABLES),
            "Unexpected new advanced tournament records before activation")

def worker_config(sha,before):
    required=("PKR_INVITATIONS_V1","PKR_RSVP_V2","PKR_CLUB_COORDINATION_V1","PKR_TOURNAMENT_LATE_POLICY_V1","PKR_FINANCIAL_ACTOR_AUDIT")
    require(before.get(FLAG) in (None,"0") and all(before.get(k)=="1" for k in required)
            and before.get("PKR_ENV")=="staging" and before.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0",
            "Preserve existing staging features and payment hold; advanced tournament must be disabled")
    raw=backend.validate_config((backend.ROOT/"wrangler.staging.toml").read_text(),sha,backend.BRANDED_FRONTEND,branded=True)
    cfg=raw.replace("[vars]\n","[vars]\n"+FLAG+' = "1"\nPKR_INVITATIONS_V1 = "1"\nPKR_RSVP_V2 = "1"\nPKR_CLUB_COORDINATION_V1 = "1"\n',1)
    parsed=tomllib.loads(cfg)
    expected={**before,"PKR_RELEASE_COMMIT":sha,FLAG:"1"}
    require(parsed["name"]==m.API and parsed["d1_databases"]==[{"binding":"DB","database_name":r.DB_NAME,"database_id":backend.DB}]
            and parsed["kv_namespaces"]==[{"binding":"KV","id":backend.KV}]
            and parsed["vars"]["PKR_ENV"]=="staging" and parsed["vars"]["PKR_STRIPE_NEW_CHECKOUT_V1"]=="0"
            and parsed["vars"]["PKR_STAGE_BRANDED_ORIGINS"]=="1" and parsed["vars"][FLAG]=="1"
            and all(parsed["vars"].get(k)=="1" for k in required)
            and all(expected.get(k)==v for k,v in parsed["vars"].items()),"Unsafe generated staging Worker config")
    return cfg,expected

def checkpoint(label,fn,*args,**kwargs):
    # Never print provider responses, private records or exception messages.
    require(re.fullmatch(r"[a-z_]+",label) is not None,"Invalid checkpoint")
    print("PKR_ADVANCED_TOURNAMENT "+label+" START",flush=True)
    try:value=fn(*args,**kwargs)
    except Exception:
        print("PKR_ADVANCED_TOURNAMENT "+label+" FAIL",flush=True)
        raise
    print("PKR_ADVANCED_TOURNAMENT "+label+" PASS",flush=True)
    return value

def publish(identity,q,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1" and cli.is_absolute() and cli.is_file(),
            "Protected staging release and reviewed CLI required")
    sha=identity["sha"];old=m.baseline_ids(q["previous_frontend"])
    m.current(sha,token);u.inventory(q,old);u.api_baseline(q)
    before=r.plain_bindings();cfg,expected=worker_config(sha,before)
    backend.schema();backend.health(q["previous_api"]["sha"]);r.policy(1)
    u.verify_frontend(q["previous_frontend"]["sha"]);backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    require(not OBJECTS.intersection(row["name"] for row in r.read_sql("SELECT name FROM sqlite_master WHERE sql IS NOT NULL")),
            "Advanced tournament migration already present; independent recovery review required")
    evidence={"schema":1,**identity,"target":m.TARGET,"previous_frontend":q["previous_frontend"],"previous_api":q["previous_api"],
              "legacy_frontend":q["legacy_frontend"],"production":q["production"],"domains":q["domains"],
              "migration_sha256":q["migration_sha256"],"state":"preflight","hostedRuntimeAccepted":False,
              "authenticatedAcceptance":False,"paidCheckoutEnabled":False,"productionUnchanged":True,
              "advancedTournamentEnabled":False}
    ep=work/"rollout-evidence.json"
    m.save(ep,evidence)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-advanced-tournament-staging-",dir=backend.ROOT,delete=False) as f:
        f.write(cfg);config=Path(f.name)
    try:
        with tempfile.TemporaryDirectory(prefix="pkr-private-advanced-tournament-") as folder:
            private=Path(folder)
            bookmark=backend.command("npx","--no-install","wrangler","d1","time-travel","info","DB","--config","wrangler.staging.toml")
            found=re.search(r"bookmark is\s+['\"]([0-9a-fA-F-]+)['\"]",bookmark)
            require(found is not None,"Isolated recovery bookmark unavailable")
            evidence["recoveryBookmark"]=found.group(1);m.save(ep,evidence)
            db=checkpoint("private_restore",r.export_private,private/"before.sql")
            try:expected_schema,columns,records=checkpoint("migration_rehearsal",rehearse,db)
            finally:db.close()
            with tempfile.TemporaryDirectory() as bundle:
                checkpoint("worker_dry_run",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars","--dry-run","--outdir",bundle)
            checkpoint("frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            m.current(sha,token);u.inventory(q,old);require(r.plain_bindings()==before,"Staging variables changed")
            r.policy(1);require(digest()==q["migration_sha256"],"Approved migration digest changed")
            evidence["state"]="migration_requested";m.save(ep,evidence)
            checkpoint("migration",backend.command,"npx","--no-install","wrangler","d1","execute","DB","--config","wrangler.staging.toml","--remote","--file","migrations/20261229_tournament_advanced.sql")
            post=checkpoint("post_migration_restore",r.export_private,private/"after.sql")
            try:checkpoint("preservation",verify_post_migration,post,expected_schema,columns,records)
            finally:post.close()
            r.policy(1)
            evidence.update(state="migration_verified_records_preserved",existingRecordsPreserved=True);m.save(ep,evidence)
        m.current(sha,token);u.inventory(q,old);require(r.plain_bindings()==before,"API variables changed before publication")
        evidence["state"]="api_publish_requested";m.save(ep,evidence)
        checkpoint("api_publish",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars")
        new_api=m.active(m.cloud,m.API)
        require(new_api!=m.baseline_ids(q["previous_api"]) and r.plain_bindings()==expected,"New API and exact variables not verified")
        backend.settings();backend.schema();backend.health(sha);r.policy(1)
        current={**q,"previous_api":{"sha":sha,**new_api}}
        u.inventory(current,old)
        evidence.update(state="api_published_advanced_tournament_enabled",brandedApi=new_api,advancedTournamentEnabled=True);m.save(ep,evidence)
        m.current(sha,token);u.inventory(current,old)
        evidence["state"]="frontend_publish_requested";m.save(ep,evidence)
        checkpoint("frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision",
                   "--message","PKR staging advanced tournament "+sha,"--tag",sha],project,True)
        new_frontend=m.active(m.cloud,m.TARGET)
        require(new_frontend!=old,"New frontend deployment not verified")
        u.inventory(current,new_frontend)
        evidence.update(state="frontend_published",brandedFrontend=new_frontend);m.save(ep,evidence)
        checkpoint("public_pair",r.public_pair,sha,q["previous_frontend"]["sha"],output)
        m.current(sha,token);u.inventory(current,new_frontend)
        require(r.plain_bindings()==expected,"Staging variables changed")
        r.policy(1);backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
        require(OBJECTS.issubset(row["name"] for row in r.read_sql("SELECT name FROM sqlite_master WHERE sql IS NOT NULL")),
                "Advanced schema not verified after publication")
        evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True);m.save(ep,evidence)
        print("PASS protected isolated coordinated staging publication; signed-in host/member and device acceptance still required.",flush=True)
    finally:
        config.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"));p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path);a=p.parse_args()
    identity,q=checkpoint("context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    identity,size,outer=checkpoint("exact_candidate",m.ready,identity,token,a.mode=="prepare")
    if a.mode=="prepare":
        require(not any(os.environ.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
        identity,_,_=checkpoint("restore_package",m.verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for k in ("sha","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Protected package identity changed")
    identity,project,output=checkpoint("restore_package",m.verified_package,identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    checkpoint("publish",publish,identity,q,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Protected advanced tournament release stopped. Review retained non-secret evidence and actual isolated provider state; never blindly retry a migration or roll back accepted records.") from None
