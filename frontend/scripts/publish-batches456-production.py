#!/usr/bin/env python3
"""Protected cumulative Batches 4–6 existing-account production release.

Exact staged runtime; only two reviewed additive migrations. No billing,
routing, credential, native distribution or new-device-registry activation.
Actual signed-in reviewer evidence and a separate request-only protected
main merge are mandatory. Never restore live customer data automatically.
"""
import argparse
import importlib.util
import os
from pathlib import Path
import tempfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
s=load("reviewed_batches456_stage",HERE/"publish-batches456-staging.py")
old=load("reviewed_production_helpers",HERE/"publish-batches12-production.py")
e,m,pub,require=s.e,s.m,s.pub,s.require
p,r=e.p,e.r
STAGE="3ac810c77a88af33f478ae3d9398971d96069cfc"
STAGE_RUN=53233642781
REF="refs/heads/main"
SCRIPT="frontend/scripts/publish-batches456-production.py"
WORKFLOW=".github/workflows/pkr-batches456-production.yml"
DOC="docs/PKR_BATCHES456_PRODUCTION_RELEASE.md"
REQUEST=".github/pkr-batches456-production-request.json"
# Only this pinned credential-free legacy test differs from the hosted
# staging tree in addition to production controls.
LEGACY_BROWSER_TEST="frontend/tests/app-experience.cjs"
LEGACY_BROWSER_BLOB="d8d4db90c073cc54f210375577dc53a5e752bee1"
CONTROLS={SCRIPT,WORKFLOW,DOC,LEGACY_BROWSER_TEST}
def verify_legacy_browser_test():
    require(pub.git("hash-object",LEGACY_BROWSER_TEST)==LEGACY_BROWSER_BLOB,
            "Reviewed legacy browser harness changed")
BASELINE={
    "pkr-reloaded-worker-staging": {
        "deploymentId": "d256303a-f412-4f60-88fc-fced2e5537eb",
        "versionId": "40b70b43-4399-4906-a35a-1aa33be2752a",
        "sha": "3ac810c77a88af33f478ae3d9398971d96069cfc"
    },
    "pkr-reloaded-frontend-branded-staging": {
        "deploymentId": "054e62f4-5c59-4f77-bea3-3594bc44ab55",
        "versionId": "626f79f3-51cf-4b86-84c0-de5520ecf776",
        "sha": "3ac810c77a88af33f478ae3d9398971d96069cfc"
    },
    "pkr-reloaded-frontend-staging": {
        "deploymentId": "ee277a25-1a9e-4f37-a57a-8926c9446551",
        "versionId": "62ae9a59-8a79-49b6-b098-01932221cf7f",
        "sha": "615cb2f999ba06ec4203970f2d109ddbe03b8e02"
    },
    "pkr-reloaded-worker": {
        "deploymentId": "dfeb2ac9-66e4-430e-bf7c-ed1767cd5b8a",
        "versionId": "1c63ebf5-f61b-4d2c-a106-a985f50c9baa",
        "sha": "282568171d270b2189d28e33790116735425e4ee"
    },
    "pkr-reloaded-frontend": {
        "deploymentId": "c3ca127e-2902-4f56-8317-a32568d63f76",
        "versionId": "5db362eb-02d2-43f5-b166-7adf1ec3eba0",
        "sha": "204e812992efbb974ca5940c3376de43500fee90"
    }
}
CHECKS={"host_sign_in_and_home","player_sign_in_and_private_club",
        "payments_and_history","attendance_and_invitations",
        "notification_preferences_and_device","installed_mobile_navigation",
        "membership_and_reporting","account_entitlement_and_recovery"}
def validate(q,parent):
    require(isinstance(q,dict) and set(q)=={"schema","operation","main_parent",
        "stage","stage_run","migration_sha256s","baseline","routing_digest",
        "approval","authenticated_acceptance","allow_billing","allow_domain_changes","allow_device_registry"},
        "Exact cumulative production release request required")
    require(q["schema"]==1 and q["operation"]=="batches456_existing_production_pair"
            and q["main_parent"]==parent and pub.SHA.fullmatch(parent)
            and q["stage"]==STAGE and q["stage_run"]==STAGE_RUN
            and q["migration_sha256s"]==s.digest() and q["baseline"]==BASELINE
            and pub.HASH.fullmatch(q["routing_digest"])
            and q["approval"]=="apply_reviewed_batches456_production_migrations"
            and all(q[k] is False for k in ("allow_billing","allow_domain_changes","allow_device_registry")),
            "Unexpected release identity, schema or feature approval")
    a=q["authenticated_acceptance"]
    require(isinstance(a,dict) and set(a)=={"stage","checks","reviewer","evidence"}
            and a["stage"]==STAGE and isinstance(a["checks"],dict)
            and set(a["checks"])==CHECKS and all(x is True for x in a["checks"].values())
            and isinstance(a["reviewer"],str) and 0<len(a["reviewer"].strip())<=100
            and isinstance(a["evidence"],str) and 0<len(a["evidence"].strip())<=500,
            "Actual signed-in staging acceptance must be recorded by the reviewer")
    return q

def context(env=os.environ):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+REF
            and pub.SHA.fullmatch(sha) and pub.git("rev-parse","HEAD")==sha
            and not pub.git("status","--porcelain","--untracked-files=no"),
            "Exact protected main request-only push required")
    event=pub.read_request_json(env["GITHUB_EVENT_PATH"])
    parent=pub.git("rev-parse","HEAD^")
    require((event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO
            and event.get("ref")==REF and event.get("before")==parent and event.get("after")==sha
            and all(event.get(k) is False for k in ("forced","created","deleted"))
            and pub.git("diff","--name-only",parent,sha)==REQUEST,
            "Separate protected request-only production merge required")
    require(set(pub.git("diff","--name-only",STAGE,parent).splitlines())==CONTROLS
            and set(pub.git("diff","--name-only",STAGE,sha).splitlines())==CONTROLS|{REQUEST},
            "Main differs from exact staged application")
    s.verify_browser_test()
    verify_legacy_browser_test()
    require(set(pub.git("diff","--name-only",BASELINE[e.NAMES["production"][1]]["sha"],sha,"--","worker/migrations").splitlines())==set(s.MIGRATIONS)
            and not pub.git("diff","--name-only",BASELINE[e.NAMES["production"][1]]["sha"],sha,"--","worker/wrangler.toml","worker/wrangler.staging.toml","worker/package-lock.json"),
            "Unexpected migration, binding or dependency changes")
    return sha,validate(pub.read_request_json(ROOT/REQUEST),parent)

def current(sha,token):
    e.current("production",sha,token)
    e.current("staging",STAGE,token)

def stage_ci(token):
    s.source_ci(token)
    run=e.exact_run(STAGE_RUN,STAGE,pub.BRANCH,token,path=s.WORKFLOW)
    jobs=pub.github("/actions/runs/"+str(STAGE_RUN)+"/attempts/"+str(run["run_attempt"])+"/jobs?per_page=100",token)
    rows=jobs.get("jobs",[])
    require(jobs.get("total_count")==len(rows)==3 and {x.get("name") for x in rows}=={"regression","prepare","publish"}
            and all(x.get("head_sha")==STAGE and x.get("status")=="completed" and x.get("conclusion")=="success" for x in rows),
            "Actual isolated migration and publication must have succeeded")

def assert_held(wanted):
    by={row["name"]:row for row in wanted}
    require(by.get("PKR_STRIPE_NEW_CHECKOUT_V1",{}).get("text")=="0"
            and ("PKR_APPROVED_DEVICES_V1" not in by or by["PKR_APPROVED_DEVICES_V1"].get("type")=="plain_text" and by["PKR_APPROVED_DEVICES_V1"].get("text")=="0"),
            "Paid checkout and device renewal registry must remain held")

def verify_prior_production():
    api,front=e.NAMES["production"]
    e.verify_api("production",BASELINE[api]["sha"])
    e.verify_front("production",BASELINE[front]["sha"])

def publish(sha,q,project,work,cli,token):
    require(os.environ.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED")=="1"
            and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==pub.ACCOUNT
            and bool(os.environ.get("CLOUDFLARE_API_TOKEN"))
            and cli.is_absolute() and cli.is_file(),
            "Existing protected production approval and reviewed toolchain required")
    current(sha,token)
    routing=e.routes()
    require(p.fingerprint(*routing)==q["routing_digest"],"Reviewed routing changed")
    baseline=s.deployment_ids(q)
    s.b.verify_inventory(baseline,routing)
    e.verify_api("staging",STAGE)
    e.verify_front("staging",STAGE)
    s.r.policy(1)
    assert_held(e.api_signature(e.settings(e.NAMES["staging"][0])))
    api,front=e.NAMES["production"]
    verify_prior_production()
    e.frontend_binding(front)
    r.verify_target()
    before=e.settings(api)
    inherited=e.verify_inheritance("production",api,before)
    raw,wanted=e.config("production",sha,BASELINE[api]["sha"],before)
    assert_held(wanted)
    require(r.remote_query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND UPPER(sql) LIKE 'CREATE VIRTUAL TABLE%'")==[{"n":0}],
            "Complete private backup cannot be verified")
    evidence={"schema":1,"environment":"production","source":sha,"stage":STAGE,"stageRun":STAGE_RUN,
              "baseline":baseline,"migrations":q["migration_sha256s"],"authenticatedStagingAcceptance":True,
              "billingChanged":False,"routingChanged":False,"deviceRegistryEnabled":False,"dataRestored":False}
    def save(state):
        evidence["state"]=state
        m.save(work/"batches456-production-evidence.json",evidence)
    def guard():
        current(sha,token)
        s.b.verify_inventory(baseline,routing)
        require(s.digest()==q["migration_sha256s"] and e.api_signature(e.settings(api))==e.api_signature(before)
                and e.verify_inheritance("production",api,before)==inherited,"Production state changed")
    worker=ROOT/"worker"
    save("preflight")
    with tempfile.TemporaryDirectory(prefix="pkr-batches456-production-private-") as directory:
        private=Path(directory)
        cfg=None
        try:
            with tempfile.NamedTemporaryFile("w",dir=worker,suffix=".toml",prefix="pkr-batches456-production-",delete=False) as fd:
                cfg=Path(fd.name);fd.write(raw)
            wrangler=str(worker/"node_modules/.bin/wrangler")
            args=[wrangler,"deploy","--config",str(cfg),"--keep-vars",
                  "--var","PKR_RELEASE_COMMIT:"+sha,"--var","PKR_HOST_FEATURES_APPROVED_COMMIT:"+sha]
            e.checked("worker_dry_run",m.cli_command,args+["--dry-run","--outdir",str(private/"bundle")],worker)
            e.checked("frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            bookmark=e.bookmark("production")
            db=e.checked("private_production_restore",old.restore_private,private/"before.sql")
            try:
                expected,records,tables=e.checked("exact_two_migrations_private_rehearsal",s.rehearse,db)
            finally:db.close()
            require(e.bookmark("production")==bookmark,"Live records changed during backup; quiet release window required")
            evidence["recoveryBookmark"]=bookmark
            save("private_rehearsal_passed")
            guard()
            require(e.bookmark("production")==bookmark,"Live records changed before migration")
            combined=private/"reviewed-additive.sql"
            combined.write_bytes(b"\n".join((ROOT/path).read_bytes() for path in s.MIGRATIONS))
            execute=[wrangler,"d1","execute","DB","--config","wrangler.toml","--remote","--file"]
            save("migration_requested")
            e.checked("apply_exact_production_migrations",m.cli_command,execute+[str(combined)],worker,True)
            post=e.checked("post_migration_private_restore",old.restore_private,private/"after.sql")
            try:e.checked("all_original_records_preserved",s.verify_restore,post,expected,records,tables,0)
            finally:post.close()
            evidence["originalRecordsPreservedBeforeActivation"]=True
            save("production_migrations_verified_disabled")
            guard()
            published={}
            save("api_publish_requested")
            e.checked("api_publish",m.cli_command,args,worker,True)
            new_api=e.active(api)
            require(new_api!=baseline[api] and e.api_signature(e.settings(api))==wanted,"New production API or bindings not verified")
            published[api]=new_api
            evidence["productionApi"]=new_api
            e.checked("exact_api_health",e.verify_api,"production",sha)
            s.b.verify_inventory({**baseline,**published},routing)
            save("production_api_verified")
            current(sha,token)
            save("frontend_publish_requested")
            e.checked("frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision","--message","PKR Batches 4–6 production "+sha,"--tag",sha],project,True)
            new_front=e.active(front)
            require(new_front!=baseline[front],"New production frontend not verified")
            published[front]=new_front
            evidence["productionFrontend"]=new_front
            e.checked("public_production_pair",e.verify_front,"production",sha)
            e.checked("final_api_health",e.verify_api,"production",sha)
            s.b.verify_inventory({**baseline,**published},routing)
            require(e.api_signature(e.settings(api))==wanted,"Final binding mismatch")
            assert_held(wanted)
            e.frontend_binding(front)
            save("pair_verified_policy_disabled")
            bookmark=e.bookmark("production")
            db=e.checked("preactivation_private_restore",old.restore_private,private/"preactivation.sql")
            try:s.verify_restore(db,expected,records,tables,0)
            finally:db.close()
            current(sha,token)
            s.b.verify_inventory({**baseline,**published},routing)
            require(e.bookmark("production")==bookmark,"Production changed before membership activation")
            activation=private/"activation.sql";activation.write_text(s.ACTIVATE+"\n")
            save("activation_requested")
            e.checked("activate_membership_only",m.cli_command,execute+[str(activation)],worker,True)
            final=e.checked("activated_private_restore",old.restore_private,private/"activated.sql")
            try:e.checked("final_original_records_and_membership",s.verify_restore,final,expected,records,tables,1)
            finally:final.close()
            s.b.verify_inventory({**baseline,**published},routing)
            e.verify_front("production",sha)
            e.verify_api("production",sha)
            require(e.api_signature(e.settings(api))==wanted,"Final API changed")
            evidence["stagingWorkersAndRoutingUnchanged"]=True
            save("public_production_pair_verified_membership_enabled")
            print("PASS exact production pair, additive migrations, original rows and membership activation; signed-in production acceptance remains",flush=True)
        finally:
            if cfg is not None:cfg.unlink(missing_ok=True)
    # Do not retry mutations, reset D1 or assume a failed deployment had no
    # effect. If partial publication occurs, inspect non-secret checkpoints,
    # active versions and current records; any compatible code rollback needs
    # separate review of the original split frontend/API release identities.

def self_test():
    s.verify_browser_test()
    verify_legacy_browser_test()
    s.self_test()
    parent="a"*40
    q={"schema":1,"operation":"batches456_existing_production_pair","main_parent":parent,
       "stage":STAGE,"stage_run":STAGE_RUN,"migration_sha256s":s.digest(),"baseline":BASELINE,
       "routing_digest":"e"*64,"approval":"apply_reviewed_batches456_production_migrations",
       "allow_billing":False,"allow_domain_changes":False,"allow_device_registry":False,
       "authenticated_acceptance":{"stage":STAGE,"checks":{k:True for k in CHECKS},
                                   "reviewer":"Fictional reviewer only","evidence":"Synthetic request guard test only"}}
    assert validate(q,parent)==q
    for invalid in ({"stage":"b"*40},{"main_parent":"b"*40},{"migration_sha256s":{}},{"baseline":{}},
                    {"allow_billing":True},{"allow_domain_changes":True},{"allow_device_registry":True},
                    {"authenticated_acceptance":{}},{"authenticated_acceptance":{**q["authenticated_acceptance"],"checks":{k:False for k in CHECKS}}}):
        try:validate({**q,**invalid},parent)
        except (RuntimeError,ValueError,AssertionError):pass
        else:raise AssertionError("Unsafe request accepted")
    print("PASS exact staged production request and mandatory actual reviewer acceptance guards; fixture only")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("self-test","prepare","publish"))
    parser.add_argument("--workspace",type=Path)
    parser.add_argument("--cli",type=Path)
    a=parser.parse_args()
    if a.mode=="self-test":self_test();return
    sha,q=e.checked("exact_request_context",context)
    token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(token and a.workspace is not None,"Exact release identity and workspace required")
    if a.mode=="prepare":
        require(not os.environ.get("CLOUDFLARE_API_TOKEN"),"Credential-free prepare required")
    current(sha,token)
    e.checked("actual_stage_publication",stage_ci,token)
    identity=e.checked("exact_production_build",old.build,sha,token,a.mode=="prepare")
    if a.mode=="publish":
        require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in
                 (("main","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID"),("digest","BUILD_ARCHIVE_SHA256"))),
                "Exact independently restored production artifact required")
    project,_=e.checked("independent_production_package_restore",p.restore,identity,token,a.workspace)
    if a.mode=="prepare":
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for k in ("main","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    publish(sha,q,project,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Batches 4–6 production stopped. Inspect exact non-secret checkpoints and actual provider state; no automatic retry or database restore.") from None
