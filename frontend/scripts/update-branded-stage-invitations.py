#!/usr/bin/env python3
"""Protected coordinated update of existing isolated branded staging only.
No automatic rollback, production, domain, billing, or customer export artifact."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import tomllib
import urllib.error
import urllib.request

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("frontend_update",HERE/"update-branded-stage-frontend.py")
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
m=u.m;pub=m.pub;backend=m.backend;require=m.require;phase=m.phase
from invitation_migration_rehearsal import (MIGRATION,TABLES,POLICY,inventory as schema_inventory,
                                           rehearse,migration_digest,verify_integrity)
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved

WORKFLOW=".github/workflows/branded-invitation-update.yml"
MIGRATION_PATH="worker/migrations/20261227_invitation_system.sql"
OPERATION="existing_branded_staging_invitation_pair"
DB_NAME="pkr-reloaded-db-staging"
FILE=".github/pkr-branded-invitation-update.json"
BOOTSTRAP={FILE,WORKFLOW,"frontend/scripts/update-branded-stage-invitations.py","frontend/tests/branded-invitation-update.py"}
DIAGNOSTICS_REPAIR=BOOTSTRAP|{"worker/scripts/stage_diagnostics.py"}
BROWSER_REPAIR=BOOTSTRAP|{"frontend/tests/app-experience.cjs"}
CONSOLIDATED_REPAIR=BOOTSTRAP|{"frontend/src/components/GameNightPayments.tsx","frontend/src/app/payments/payment-workspace.css","frontend/tests/app-experience.cjs","frontend/tests/game-night-polish.cjs","frontend/tests/unified-player-access.cjs","frontend/tests/five-page-workspace.cjs","frontend/tests/viewport-smoke.cjs","frontend/scripts/capture-launch-gallery.cjs","frontend/tests/organised-service-workspaces.cjs"}

VINEXT_REPAIR=BOOTSTRAP|{"frontend/src/components/GameNightPayments.tsx","frontend/tests/app-experience.cjs","frontend/tests/tab-contrast.cjs","frontend/tests/viewport-smoke.cjs","frontend/tests/unified-player-access.cjs","frontend/tests/payments-redesign-browser.cjs",".github/workflows/vinext-query-release-verification.yml"}

def validate_request(q,sha,digest):
    require(isinstance(q,dict),"Invalid staging request")
    extra={"migration_sha256","allow_database_migration","activate_invitations"}
    require(q.get("operation")==OPERATION and q.get("allow_api_publish") is True
            and q.get("allow_database_migration") is True and q.get("activate_invitations") is True
            and pub.HASH.fullmatch(digest) and q.get("migration_sha256")==digest,
            "Explicit exact staging invitation migration approval required")
    old={k:v for k,v in q.items() if k not in extra}
    old.update(operation="update_existing_branded_frontend_only",allow_api_publish=False)
    u.validate_request(old,sha)
    return q

def context(env,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME") in ("push","workflow_dispatch")
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),
            "Protected exact manual staging request required")
    event=read(env["GITHUB_EVENT_PATH"])
    require((event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO
            and event.get("ref") in (pub.REF,pub.BRANCH),"Wrong protected dispatch identity")
    if env.get("GITHUB_EVENT_NAME")=="push":
        parent=git("rev-parse","HEAD^")
        require(pub.SHA.fullmatch(parent),"Invalid protected request parent")
        paths=set(git("diff","--name-only",parent,sha).splitlines())
        require(paths in ({FILE},BOOTSTRAP,DIAGNOSTICS_REPAIR,BROWSER_REPAIR,CONSOLIDATED_REPAIR,VINEXT_REPAIR),"Only the reviewed request and exact bootstrap, diagnostic or consolidated regression repair may change")
        require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
                and all(event.get(k) is False for k in ("forced","deleted","created")),
                "Stale or unexpected protected push")
        q=validate_request(read(ROOT/FILE),parent,migration_digest())
    else:
        inputs=event.get("inputs") or {}
        require(set(inputs)=={"expected_commit","release_request"} and inputs["expected_commit"]==sha
                and isinstance(inputs["release_request"],str) and len(inputs["release_request"])<16000,
                "Exact reviewed request inputs required")
        q=validate_request(json.loads(inputs["release_request"]),sha,migration_digest())
    require(git("diff","--name-only",q["previous_api"]["sha"],sha,"--","worker/migrations")==MIGRATION_PATH,
            "Unexpected migration scope; no other migration permitted")
    require(not git("diff","--name-only",q["previous_api"]["sha"],sha,"--",
                    "worker/wrangler.staging.toml","worker/wrangler.toml","worker/package.json","worker/package-lock.json"),
            "Worker binding, production config or dependencies changed")
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Exact candidate tree required")
    return {"sha":sha,"tree":tree},q

def plain_bindings():
    # Full values remain only in this process. Never emit provider settings.
    b=m.result(m.cloud,m.SCRIPTS+"/"+m.API+"/settings")["bindings"]
    backend.verify_secret_bindings(b)
    plain=[(x["name"],x.get("text")) for x in b if x.get("type")=="plain_text"]
    require(len(dict(plain))==len(plain),"Duplicate Worker variable binding")
    return dict(plain)

def worker_config(sha,before):
    require(before.get("PKR_RSVP_V2")=="1" and before.get("PKR_INVITATIONS_V1") in (None,"0"),
            "Existing RSVP v2 must be active and invitations disabled")
    raw=backend.validate_config((backend.ROOT/"wrangler.staging.toml").read_text(),sha,
                                backend.BRANDED_FRONTEND,branded=True)
    cfg=raw.replace("[vars]\n","[vars]\nPKR_INVITATIONS_V1 = \"1\"\nPKR_RSVP_V2 = \"1\"\n",1)
    parsed=tomllib.loads(cfg)
    require(parsed["name"]==m.API and parsed["d1_databases"]==[{"binding":"DB","database_name":DB_NAME,"database_id":backend.DB}]
            and parsed["kv_namespaces"]==[{"binding":"KV","id":backend.KV}]
            and parsed["vars"]["PKR_ENV"]=="staging" and parsed["vars"]["PKR_STRIPE_NEW_CHECKOUT_V1"]=="0"
            and parsed["vars"]["PKR_INVITATIONS_V1"]=="1"
            and parsed["vars"]["PKR_STAGE_BRANDED_ORIGINS"]=="1","Unsafe generated invitation config")
    expected={**before,"PKR_RELEASE_COMMIT":sha,"PKR_INVITATIONS_V1":"1"}
    require(all(expected.get(k)==v for k,v in parsed["vars"].items()),"Generated config would change unrelated Worker variables")
    return cfg,expected

def read_sql(sql):
    result=backend.api("POST","/d1/database/"+backend.DB+"/query",{"sql":sql})
    require(isinstance(result,list) and len(result)==1 and result[0].get("success",True) is True
            and isinstance(result[0].get("results"),list),"Invalid isolated D1 result")
    return result[0]["results"]

def policy(enabled):
    require(read_sql("SELECT id,enabled FROM pkr_invitation_policy")==[{"id":1,"enabled":enabled}],
            "Invitation policy did not match reviewed state")

def export_private(path):
    require(not path.exists(),"Private export path already exists")
    backend.command("npx","--no-install","wrangler","d1","export",DB_NAME,"--config","wrangler.staging.toml",
                    "--remote","--skip-confirmation","--output",str(path))
    require(path.is_file() and 4000<path.stat().st_size<512*1024*1024,"Full isolated private export unavailable")
    path.chmod(0o600)
    db=sqlite3.connect(":memory:")
    try:
        db.executescript(path.read_text(encoding="utf-8"));db.execute("PRAGMA foreign_keys=ON")
        verify_integrity(db)
        return db
    except Exception:
        db.close();raise
    finally:
        path.unlink(missing_ok=True)

def capability(status,authenticated=False):
    path="/my-games" if authenticated else "/capabilities"
    req=urllib.request.Request("https://api-staging.mypkr.app/invitations/v1"+path,
                               headers={"Accept":"application/json","Cache-Control":"no-store"})
    opener=urllib.request.build_opener(backend.NoRedirect())
    try:
        response=opener.open(req,timeout=20)
    except urllib.error.HTTPError as error:
        response=error
    with response as r:
        require(r.status==status,"Unexpected isolated invitation HTTP status")
        require("no-store" in r.headers.get("Cache-Control","").lower(),"Invitation response cache policy missing")
        body=json.loads(r.read(65537))
    if status==503:require(body.get("code")=="INVITATIONS_NOT_READY","Invitations must fail closed before activation")
    if status==200:require(body.get("enabled") is True and body.get("account_rsvp") is True,"Invitation activation not verified")

def public_pair(sha,old_frontend,output):
    backend.health(sha)
    u.verify_frontend(sha,old_frontend)
    m.cli_command(["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",sha,str(output),sha],
                  ROOT,timeout=360)
    m.cli_command(["node","-e","require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1]}).catch(()=>{process.exitCode=1})",sha],
                  ROOT,timeout=180)

def publish(identity,q,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1","Protected staging release disabled")
    require(cli.is_absolute() and cli.is_file(),"Reviewed pinned frontend CLI required")
    sha=identity["sha"];old=m.baseline_ids(q["previous_frontend"])
    m.current(sha,token);u.inventory(q,old);u.api_baseline(q)
    before=plain_bindings();cfg,expected=worker_config(sha,before)
    backend.schema()
    u.verify_frontend(q["previous_frontend"]["sha"])
    backend.health(q["previous_api"]["sha"])
    backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    require(not any(row["name"] in TABLES for row in read_sql("SELECT name FROM sqlite_master WHERE type='table'")),
            "Invitation migration already present; independent recovery review required")
    evidence={"schema":1,**identity,"target":m.TARGET,"previous_frontend":q["previous_frontend"],
              "previous_api":q["previous_api"],"legacy_frontend":q["legacy_frontend"],"production":q["production"],
              "domains":q["domains"],"migration_sha256":q["migration_sha256"],"state":"preflight",
              "hostedRuntimeAccepted":False,"authenticatedAcceptance":False,"commercialApproval":False,
              "paidCheckoutEnabled":False,"productionUnchanged":True,"legacyFrontendUnchanged":True,
              "invitationPolicyEnabled":False}
    ep=work/"rollout-evidence.json";m.save(ep,evidence)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-invitations-staging-",dir=backend.ROOT,delete=False) as f:
        f.write(cfg);config=Path(f.name)
    try:
        with tempfile.TemporaryDirectory(prefix="pkr-private-stage-invitations-") as folder:
            private=Path(folder)
            bookmark=backend.command("npx","--no-install","wrangler","d1","time-travel","info","DB","--config","wrangler.staging.toml")
            found=re.search(r"bookmark is\s+['\"]([0-9a-fA-F-]+)['\"]",bookmark)
            require(found is not None,"Isolated D1 recovery bookmark unavailable")
            evidence["recoveryBookmark"]=found.group(1)
            db=phase("invitation_private_restore",export_private,private/"before.sql")
            try:
                columns=original_columns(db);original=private_record_snapshot(db,columns)
                expected_schema=phase("invitation_migration_rehearsal",rehearse,db)
            finally:db.close()
            evidence["state"]="private_restore_rehearsed";m.save(ep,evidence)
            with tempfile.TemporaryDirectory() as bundle:
                phase("invitation_worker_dry_run",backend.command,"npx","--no-install","wrangler","deploy",
                      "--config",config.name,"--keep-vars","--dry-run","--outdir",bundle)
            phase("invitation_frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            m.current(sha,token);u.inventory(q,old);require(plain_bindings()==before,"Staging settings changed")
            evidence["state"]="migration_requested";m.save(ep,evidence)
            require(migration_digest()==q["migration_sha256"],"Reviewed migration changed")
            phase("invitation_migrate_disabled",backend.command,"npx","--no-install","wrangler","d1","execute","DB",
                  "--config","wrangler.staging.toml","--remote","--file","migrations/20261227_invitation_system.sql")
            policy(0)
            post=phase("invitation_post_migration_restore",export_private,private/"after.sql")
            try:
                require_records_preserved(post,columns,original)
                actual=schema_inventory(post)
                require(all(actual.get(k)==v for k,v in expected_schema.items()),"Live migration schema differs from rehearsal")
                require(all(post.execute('SELECT count(*) FROM "'+t+'"').fetchone()[0]==0 for t in TABLES-{POLICY}),
                        "Unexpected new invitation records")
            finally:post.close()
            evidence["state"]="migration_disabled_records_preserved";m.save(ep,evidence)
        m.current(sha,token);u.inventory(q,old);require(plain_bindings()==before,"Worker settings changed before API release")
        evidence["state"]="api_publish_requested";m.save(ep,evidence)
        phase("invitation_api_publish",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars")
        new_api=m.active(m.cloud,m.API)
        require(new_api!=m.baseline_ids(q["previous_api"]) and plain_bindings()==expected,"New API or variables not verified")
        backend.settings();backend.schema();backend.health(sha);policy(0);capability(503)
        current={**q,"previous_api":{"sha":sha,**new_api}}
        u.inventory(current,old)
        evidence.update(state="api_published_invitation_disabled",brandedApi=new_api);m.save(ep,evidence)
        m.current(sha,token);u.inventory(current,old)
        evidence["state"]="frontend_publish_requested";m.save(ep,evidence)
        phase("invitation_frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision",
              "--message","PKR staging invitations "+sha,"--tag",sha],project,True)
        new_frontend=m.active(m.cloud,m.TARGET)
        require(new_frontend!=old,"New frontend deployment not confirmed")
        u.inventory(current,new_frontend)
        evidence.update(state="frontend_published_invitation_disabled",brandedFrontend=new_frontend);m.save(ep,evidence)
        public_pair(sha,q["previous_frontend"]["sha"],output)
        m.current(sha,token);u.inventory(current,new_frontend)
        require(plain_bindings()==expected,"Worker settings changed before invitation activation")
        policy(0);capability(503)
        evidence["state"]="activation_requested";m.save(ep,evidence)
        # This is the only post-migration D1 mutation. Explicit request and protected approval required.
        backend.api("POST","/d1/database/"+backend.DB+"/query",{"sql":"UPDATE pkr_invitation_policy SET enabled=1 WHERE id=1 AND enabled=0"})
        policy(1);capability(200);capability(401,authenticated=True)
        u.inventory(current,new_frontend)
        backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
        require(plain_bindings()==expected,"Worker settings changed after invitation activation")
        public_pair(sha,None,output)
        evidence.update(state="public_staging_verified",invitationPolicyEnabled=True,hostedRuntimeAccepted=True)
        m.save(ep,evidence)
        print("PASS coordinated isolated staging update. Signed-in and physical-device acceptance still required.",flush=True)
    finally:config.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"));p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path);a=p.parse_args()
    identity,q=phase("invitation_context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","");require(bool(token),"Scoped GitHub read token required")
    # A protected push request must wait for its own exact package and required
    # PR checks; manual dispatch remains fail-fast on an already verified head.
    # Publish never waits or accepts an artifact from another revision.
    wait=a.mode=="prepare" and os.environ.get("GITHUB_EVENT_NAME")=="push"
    identity,size,outer=phase("invitation_exact_candidate",m.ready,identity,token,wait)
    if a.mode=="prepare":
        require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
        identity,_,_=phase("invitation_restore_package",m.verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for k in ("sha","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    require(a.cli is not None,"Pinned frontend CLI required")
    require(all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Approved package identity changed")
    identity,project,output=phase("invitation_restore_package",m.verified_package,identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    phase("invitation_publish",publish,identity,q,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:raise SystemExit("Protected invitation release stopped. Inspect non-secret release state and actual provider identities; never blindly retry or roll back accepted records.") from None
