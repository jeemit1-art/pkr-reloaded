#!/usr/bin/env python3
"""Protected Batches 4–6 staging-only migration and coordinated publication.

No production write, billing, DNS, or automatic data restoration. The application
candidate is frozen; this control runs only after a separate protected request.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
import uuid

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("batch12_reviewed_helpers",HERE/"publish-batches12-staging.py")
b=importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
e,m,pub,r,require=b.e,b.m,b.pub,b.r,b.require
rehearsal=b.rehearsal
SOURCE="93d4ed0bf62c1fa1f62efbe60be45ce5ad9e4ac1"
SOURCE_BRANCH="development/pkr-batch6-consolidated-20270102"
OLD_FRONT="7c94085ebf02cee5b62521159f1aa2adef67a6b8"
WORKFLOW=".github/workflows/pkr-batches456-staging.yml"
REQUEST=".github/pkr-batches456-staging-request.json"
SCRIPT="frontend/scripts/publish-batches456-staging.py"
DOC="docs/PKR_BATCHES456_STAGING_RELEASE.md"
# Only this exact credential-free browser test repair differs from the frozen
# application source. No runtime code, styles, dependencies or flags may vary.
BROWSER_TEST="frontend-clean/staging/browser.cjs"
BROWSER_TEST_BLOB="841fa523a0c9f2edada996e29527b5ad869e4426"
CONTROLS={WORKFLOW,SCRIPT,DOC,REQUEST,BROWSER_TEST}
def verify_browser_test():
    require(pub.git("hash-object",BROWSER_TEST)==BROWSER_TEST_BLOB,"Reviewed staging browser test changed")
MIGRATIONS=("worker/migrations/20270101_member_lifecycle_audit.sql","worker/migrations/20270102_approved_devices.sql")
WORKERS={*e.NAMES["staging"],*e.NAMES["production"],m.LEGACY}
TABLES={"pkr_member_audit_policy","pkr_member_audit_context","pkr_member_audit_events","pkr_approved_devices"}
OBJECTS={("table",n) for n in TABLES}|{
    ("index","idx_pkr_member_audit_target"),("index","idx_pkr_member_audit_club"),("index","idx_pkr_approved_devices_owner"),
    ("trigger","pkr_member_audit_insert"),("trigger","pkr_member_audit_delete"),
    ("trigger","pkr_member_audit_role")}
ACTIVATE="UPDATE pkr_member_audit_policy SET enabled=1 WHERE id=1 AND enabled=0;"
def digest():
    return {path:hashlib.sha256((ROOT/path).read_bytes()).hexdigest() for path in MIGRATIONS}

def validate_request(q,parent):
    require(isinstance(q,dict) and set(q)=={"schema","operation","source","stage_parent","migration_sha256s","baseline","routing_digest","approval","allow_production","allow_billing","allow_domain_changes"},
            "Unexpected Batches 4–6 release request")
    require(q["schema"]==1 and q["operation"]=="batches456_staging_pair" and q["source"]==SOURCE
            and q["stage_parent"]==parent and pub.SHA.fullmatch(parent)
            and q["migration_sha256s"]==digest() and q["approval"]=="apply_reviewed_batches456_staging_migrations"
            and all(q[k] is False for k in ("allow_production","allow_billing","allow_domain_changes"))
            and pub.HASH.fullmatch(q["routing_digest"]),"Exact isolated approval required")
    require(isinstance(q["baseline"],dict) and set(q["baseline"])==WORKERS,"All five Worker baselines required")
    for row in q["baseline"].values():
        m.exact_baseline(row)
        require(all(str(uuid.UUID(row[k]))==row[k] for k in ("deploymentId","versionId")),"Noncanonical deployment identity")
    require(q["baseline"][m.TARGET]["sha"]==OLD_FRONT,"Approved staging frontend baseline moved")
    return q

def context(env=os.environ):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and pub.git("rev-parse","HEAD")==sha
            and not pub.git("status","--porcelain","--untracked-files=no"),"Exact protected stage context required")
    parent=pub.git("rev-parse","HEAD^")
    event=pub.read_request_json(env["GITHUB_EVENT_PATH"])
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and all(event.get(k) is False for k in ("created","deleted","forced"))
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and pub.git("diff","--name-only",parent,sha)==REQUEST,"Request-only protected merge required")
    require(set(pub.git("diff","--name-only",SOURCE,sha).splitlines())==CONTROLS,
            "Frozen application or release tooling scope changed")
    verify_browser_test()
    require(set(pub.git("diff","--name-only",OLD_FRONT,sha,"--","worker/migrations").splitlines())==set(MIGRATIONS)
            and not pub.git("diff","--name-only",OLD_FRONT,sha,"--","worker/wrangler.toml","worker/wrangler.staging.toml","worker/package-lock.json"),
            "Unexpected migration, binding configuration or dependency change")
    q=validate_request(pub.read_request_json(ROOT/REQUEST),parent)
    return {"sha":sha,"tree":pub.git("rev-parse","HEAD^{tree}")},q

def source_ci(token):
    pr=pub.github("/pulls/335",token)
    require(pr.get("head",{}).get("sha")==SOURCE and pr.get("head",{}).get("ref")==SOURCE_BRANCH
            and (pr.get("head",{}).get("repo") or {}).get("full_name")==pub.REPO,"Frozen source PR moved")
    doc=pub.release.read_runs(SOURCE,token)
    rows=doc.get("workflow_runs")
    require(isinstance(rows,list) and doc.get("total_count")==len(rows)<=100,"Incomplete candidate check inventory")
    latest={}
    for row in rows:
        path=row.get("path")
        if path not in pub.release.WORKFLOWS:continue
        require(row.get("head_sha")==SOURCE and row.get("head_branch")==SOURCE_BRANCH and row.get("event")=="pull_request"
                and (row.get("head_repository") or {}).get("full_name")==pub.REPO
                and all(type(row.get(k)) is int and row[k]>0 for k in ("id","run_number","run_attempt")),"Wrong candidate check identity")
        key=(row["run_number"],row["run_attempt"],row["id"])
        if path not in latest or key>latest[path][0]:latest[path]=(key,row)
    require(set(latest)==set(pub.release.WORKFLOWS) and all(row["status"]=="completed" and row["conclusion"]=="success" for _,row in latest.values()),
            "All ten exact frozen application workflows must pass")

def exact_package(identity,token,wait):
    e.checked("exact_stage_head",m.current,identity["sha"],token)
    e.checked("exact_source_ci",source_ci,token)
    e.checked("exact_stage_isolation",e.exact_workflow_run,".github/workflows/staging-isolation.yml",identity["sha"],pub.BRANCH,token,wait)
    run=e.checked("exact_branded_browser_build",e.exact_workflow_run,m.BUILD,identity["sha"],pub.BRANCH,token,wait)
    jobs=pub.github("/actions/runs/"+str(run["id"])+"/jobs?per_page=100",token)
    require(jobs.get("total_count")==2 and {x["name"] for x in jobs["jobs"]}=={"stage-boundary","branded-local-runtime"}
            and all(x.get("head_sha")==identity["sha"] and x.get("status")=="completed" and x.get("conclusion")=="success" for x in jobs["jobs"]),
            "Exact isolated branded build jobs required")
    a=e.artifact_row(run["id"],m.ARTIFACT,token)
    result={**identity,"run":str(run["id"]),"artifact":str(a["id"])}
    size,outer=pub.verify_artifact(pub.github("/actions/runs/"+result["run"]+"/artifacts?per_page=100",token),result,m.ARTIFACT)
    return result,size,outer

def policy(db,enabled):
    require(db.execute("SELECT id,enabled FROM pkr_member_audit_policy").fetchall()==[(1,enabled)],
            "Membership policy differs from reviewed state")
    require(db.execute("SELECT COUNT(*) FROM pkr_member_audit_context").fetchone()[0]==0,
            "Unexpected retained mutation context")

def restored_policy(db,enabled):
    # Restore helper uses row_factory on some versions; compare tuples explicitly.
    require([tuple(row) for row in db.execute("SELECT id,enabled FROM pkr_member_audit_policy")]==[(1,enabled)],
            "Restored membership policy differs from reviewed state")
    require(db.execute("SELECT COUNT(*) FROM pkr_member_audit_context").fetchone()[0]==0,
            "Unexpected retained mutation context")

def verify_restore(db,expected,records,tables,enabled):
    rehearsal.integrity(db)
    require(rehearsal.schema(db)==expected,"Hosted schema differs from private rehearsal")
    require(rehearsal.contents(db,tables)==records,"Original database rows changed")
    restored_policy(db,enabled)
    require(db.execute("SELECT COUNT(*) FROM pkr_member_audit_events").fetchone()[0]==0,
            "Unexpected membership events during maintenance window")
    require(db.execute("SELECT COUNT(*) FROM pkr_approved_devices").fetchone()[0]==0,
            "Unexpected approved device rows; registry remains held")

def rehearse(db):
    rehearsal.integrity(db)
    original=rehearsal.schema(db)
    tables={name for kind,name in original if kind=="table"}
    require({"events","users","event_members","games","game_players","settlement_transfers"}<=tables,
            "Missing original source tables")
    require(not ({name for _,name in OBJECTS}&{name for _,name in original}),"Partial or previously applied cumulative migration; stop")
    records=rehearsal.contents(db,tables)
    sql="\n".join((ROOT/path).read_text() for path in MIGRATIONS)
    db.execute("PRAGMA foreign_keys=ON")
    for _ in range(2):
        db.executescript(sql)
        after=rehearsal.schema(db)
        require(set(after)-set(original)==OBJECTS and all(after.get(k)==v for k,v in original.items()),
                "Unexpected schema delta")
        verify_restore(db,after,records,tables,0)
    db.execute(ACTIVATE)
    verify_restore(db,after,records,tables,1)
    return after,records,tables

def deployment_ids(q):
    return {name:{k:row[k] for k in ("deploymentId","versionId")} for name,row in q["baseline"].items()}

def inventory(q):
    routing=e.routes()
    require(e.p.fingerprint(*routing)==q["routing_digest"],"Reviewed routing changed")
    b.verify_inventory(deployment_ids(q),routing)
    return routing

def publish(identity,q,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1" and cli.is_absolute() and cli.is_file(),"Protected staging switch required")
    sha=identity["sha"]
    api,front=e.NAMES["staging"]
    baseline=deployment_ids(q)
    old_api=q["baseline"][api]["sha"]
    old_front=q["baseline"][front]["sha"]
    m.current(sha,token)
    routing=inventory(q)
    e.verify_front("staging",old_front)
    e.verify_api("staging",old_api)
    e.frontend_binding(front)
    before=e.settings(api)
    inherited=e.verify_inheritance("staging",api,before)
    raw,wanted=e.config("staging",sha,old_api,before)
    require(all(row.get("name")!="PKR_APPROVED_DEVICES_V1" or row.get("type")=="plain_text" and row.get("text")=="0" for row in wanted),"Tracked renewal registry must remain disabled")
    e.f.u.batch12_schema()
    r.policy(1)
    evidence={"schema":1,"environment":"staging","source":sha,"application":SOURCE,
              "baseline":baseline,"migrations":q["migration_sha256s"],"authenticatedAcceptance":False,"approvedDevicesEnabled":False}
    def save(state):
        evidence["state"]=state
        m.save(work/"batches456-staging-evidence.json",evidence)
    def guard():
        m.current(sha,token)
        b.verify_inventory(baseline,routing)
        require(digest()==q["migration_sha256s"] and e.api_signature(e.settings(api))==e.api_signature(before)
                and e.verify_inheritance("staging",api,before)==inherited,"Staging state changed")
    worker=ROOT/"worker"
    save("preflight")
    with tempfile.TemporaryDirectory(prefix="pkr-batches456-stage-private-") as directory:
        private=Path(directory)
        cfg=None
        try:
            with tempfile.NamedTemporaryFile("w",dir=worker,suffix=".toml",prefix="pkr-batches456-",delete=False) as f:
                cfg=Path(f.name);f.write(raw)
            wrangler=str(worker/"node_modules/.bin/wrangler")
            args=[wrangler,"deploy","--config",str(cfg),"--keep-vars"]
            e.checked("worker_dry_run",m.cli_command,args+["--dry-run","--outdir",str(private/"bundle")],worker)
            e.checked("frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            bookmark=e.bookmark("staging")
            db=e.checked("private_staging_restore",r.export_private,private/"before.sql")
            try:expected,records,tables=e.checked("membership_exact_private_rehearsal",rehearse,db)
            finally:db.close()
            require(e.bookmark("staging")==bookmark,"Staging records changed during backup")
            evidence["recoveryBookmark"]=bookmark
            save("private_rehearsal_passed")
            guard()
            require(e.bookmark("staging")==bookmark,"Staging records changed before migration")
            save("migration_requested")
            # Only the two exact reviewed files; no generic migrations apply.
            # One isolated execution. A partial result must be inspected, not retried.
            execute=[wrangler,"d1","execute","DB","--config","wrangler.staging.toml","--remote","--file"]
            combined=private/"reviewed-batches456.sql"
            require(digest()==q["migration_sha256s"],"Migration contents moved")
            combined.write_bytes(b"\n".join((ROOT/path).read_bytes() for path in MIGRATIONS))
            e.checked("apply_exact_membership_and_device_schema",m.cli_command,execute+[str(combined)],worker,True)
            post=e.checked("post_migration_private_restore",r.export_private,private/"after.sql")
            try:e.checked("all_original_records_preserved",verify_restore,post,expected,records,tables,0)
            finally:post.close()
            evidence["originalRecordsPreserved"]=True
            save("migration_verified_disabled")
            guard()
            r.policy(1)
            save("api_publish_requested")
            e.checked("api_publish",m.cli_command,args,worker,True)
            new_api=e.active(api)
            require(new_api!=baseline[api] and e.api_signature(e.settings(api))==wanted,"New isolated API not verified")
            published={api:new_api}
            e.verify_api("staging",sha)
            b.verify_inventory({**baseline,**published},routing)
            evidence["stagingApi"]=new_api
            save("staging_api_verified")
            m.current(sha,token)
            save("frontend_publish_requested")
            e.checked("frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision","--message","PKR Batches 4–6 staging "+sha,"--tag",sha],project,True)
            new_front=e.active(front)
            require(new_front!=baseline[front],"New isolated frontend not verified")
            published[front]=new_front
            e.verify_front("staging",sha,old_front,output)
            e.verify_api("staging",sha)
            b.verify_inventory({**baseline,**published},routing)
            e.frontend_binding(front)
            require(e.api_signature(e.settings(api))==wanted,"Final API binding mismatch")
            r.policy(1)
            e.f.u.batch12_schema()
            evidence["stagingFrontend"]=new_front
            save("pair_verified_policy_disabled")
            # Recheck the original records after deployment before explicit activation.
            bookmark=e.bookmark("staging")
            db=e.checked("preactivation_private_restore",r.export_private,private/"preactivation.sql")
            try:verify_restore(db,expected,records,tables,0)
            finally:db.close()
            m.current(sha,token)
            b.verify_inventory({**baseline,**published},routing)
            require(e.bookmark("staging")==bookmark,"Staging records changed before activation")
            activation=private/"activation.sql";activation.write_text(ACTIVATE+"\n")
            save("activation_requested")
            e.checked("activate_membership_only",m.cli_command,execute+[str(activation)],worker,True)
            final=e.checked("activated_private_restore",r.export_private,private/"activated.sql")
            try:verify_restore(final,expected,records,tables,1)
            finally:final.close()
            b.verify_inventory({**baseline,**published},routing)
            e.verify_api("staging",sha)
            e.verify_front("staging",sha)
            r.policy(1)
            evidence["productionWorkersAndRoutingUnchanged"]=True
            save("public_staging_pair_verified_membership_enabled")
            print("PASS exact isolated Batches 4–6 pair, activated membership policy and preserved original rows; signed-in acceptance outstanding",flush=True)
        finally:
            if cfg is not None:cfg.unlink(missing_ok=True)
    # A partial publication or uncertain migration is not retried or reversed
    # automatically. Review recorded checkpoints and provider state first.

def self_test():
    for profile in ("staging","production"):
        with sqlite3.connect(":memory:") as db:
            db.executescript((ROOT/"worker/tests/fixtures"/("hosting-parity-"+profile+"-schema.sql")).read_text())
            db.execute("PRAGMA foreign_keys=ON")
            db.executescript("INSERT INTO users(id,google_sub,email,name) VALUES('owner','fixture-owner','owner@fixture.invalid','Owner'); INSERT INTO events(id,name,host_id) VALUES('club','Fixture','owner'); INSERT INTO event_members(event_id,user_id,role) VALUES('club','owner','host');")
            expected,records,tables=rehearse(db)
            verify_restore(db,expected,records,tables,1)
            require(db.execute("SELECT COUNT(*) FROM pkr_approved_devices").fetchone()[0]==0,"Device rows fabricated")
            try:rehearse(db)
            except (RuntimeError,ValueError):pass
            else:raise AssertionError("Already applied migration accepted")
            db.execute("UPDATE event_members SET joined_at=joined_at+1 WHERE event_id='club'")
            try:verify_restore(db,expected,records,tables,1)
            except (RuntimeError,ValueError):pass
            else:raise AssertionError("Original row change accepted")
    parent="a"*40
    q={"schema":1,"operation":"batches456_staging_pair","source":SOURCE,"stage_parent":parent,"migration_sha256s":digest(),
       "baseline":{n:{"sha":OLD_FRONT if n==m.TARGET else "b"*40,"deploymentId":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","versionId":"dddddddd-dddd-4ddd-8ddd-dddddddddddd"} for n in WORKERS},
       "routing_digest":"e"*64,"approval":"apply_reviewed_batches456_staging_migrations","allow_production":False,"allow_billing":False,"allow_domain_changes":False}
    validate_request(q,parent)
    for invalid in ({"allow_production":True},{"allow_billing":True},{"migration_sha256s":"0"*64},{"source":"0"*40},{"baseline":{}},{"stage_parent":"f"*40}):
        try:validate_request({**q,**invalid},parent)
        except (RuntimeError,ValueError):pass
        else:raise AssertionError("Unsafe request accepted")
    print("PASS cumulative staged membership and device schema, isolated membership activation, retained-row and request guards; fixture only")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("self-test","prepare","publish"))
    parser.add_argument("--workspace",type=Path)
    parser.add_argument("--cli",type=Path)
    a=parser.parse_args()
    if a.mode=="self-test":verify_browser_test();self_test();return
    identity,q=e.checked("exact_request_context",context)
    token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(token and a.workspace is not None,"Release identity and workspace required")
    if a.mode=="prepare":
        require(not os.environ.get("CLOUDFLARE_API_TOKEN"),"Credential-free prepare required")
    identity,size,outer=exact_package(identity,token,a.mode=="prepare")
    if a.mode=="prepare":
        identity,_,_=e.checked("independent_branded_package_restore",m.verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a") as f:
            for key in ("sha","run","artifact","digest"):f.write(key+"="+identity[key]+"\n")
        return
    require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Exact prepared artifact required")
    identity,project,output=m.verified_package(identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    publish(identity,q,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Batches 4–6 staging stopped. Inspect non-secret checkpoints and actual isolated state. No automatic retry or data restore.") from None
