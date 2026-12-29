#!/usr/bin/env python3
"""Complete only the exact already-migrated staging frontend. No API or D1 writes."""
import argparse, importlib.util, json, os, tempfile, time, zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("advanced",HERE/"update-branded-stage-advanced-tournament.py")
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
r=a.r;m=a.m;u=a.u;pub=a.pub;backend=a.backend;require=a.require
from stage_diagnostics import failure_code
SOURCE="a74185be16d315a27fc3e06e39977eff59818cee"
REQUEST=".github/pkr-branded-advanced-tournament-recovery.json"
WORKFLOW=".github/workflows/branded-advanced-tournament-recovery.yml"
BRANCH="release-request/pkr-resume-advanced-tournament-20261229"
FILES={REQUEST,WORKFLOW,"frontend/scripts/resume-branded-stage-advanced-tournament.py","frontend/tests/branded-advanced-tournament-recovery.py"}
FIELDS={"schema","operation","source","tree","build_run","build_artifact","build_digest","failed_run","failed_job","evidence_artifact","evidence_digest","requires_environment_review","allow_production","allow_api_publish","allow_database_migration","allow_billing","allow_domain_changes"}
def validate(q):
    require(isinstance(q,dict) and set(q)==FIELDS and q["schema"]==1 and q["source"]==SOURCE
            and q["operation"]=="resume_verified_advanced_tournament_frontend_only"
            and q["requires_environment_review"] is True
            and all(q[k] is False for k in ("allow_production","allow_api_publish","allow_database_migration","allow_billing","allow_domain_changes")),
            "Exact frontend-only recovery required")
    require(pub.SHA.fullmatch(q["tree"]) and all(pub.HASH.fullmatch(q[k]) for k in ("build_digest","evidence_digest"))
            and all(isinstance(q[k],str) and q[k].isdigit() for k in ("build_run","build_artifact","failed_run","failed_job","evidence_artifact")),
            "Invalid recovery identities")
    return q

def context(env,mode,git=pub.git,read=pub.read_request_json):
    head=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_EVENT_NAME")=="push"
            and pub.SHA.fullmatch(head) and git("rev-parse","HEAD")==head and not git("status","--porcelain","--untracked-files=no"),"Exact recovery checkout required")
    q=validate(read(ROOT/REQUEST))
    require(git("rev-parse",SOURCE+"^{tree}")==q["tree"] and set(git("diff","--name-only",SOURCE,head).splitlines())==FILES,
            "Recovery cannot change runtime source or migrations")
    if mode=="preflight":
        require(env.get("GITHUB_REF")=="refs/heads/"+BRANCH,"Exact review branch required")
    else:
        require(env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
                and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF and git("rev-parse","HEAD^")==SOURCE,
                "Protected staging recovery required")
        event=read(env["GITHUB_EVENT_PATH"])
        require(event.get("before")==SOURCE and event.get("after")==head and event.get("ref")==pub.REF
                and (event.get("repository") or {}).get("id")==pub.REPO_ID and (event.get("repository") or {}).get("full_name")==pub.REPO
                and all(event.get(k) is False for k in ("forced","created","deleted")),"Stale recovery push")
    return head,q

def original_request():
    old=pub.read_request_json(ROOT/a.FILE)
    require(old==json.loads(pub.git("show",SOURCE+":"+a.FILE)),"Original request changed")
    return a.validate_request(old,pub.git("rev-parse",SOURCE+"^"),a.digest())

def validate_evidence(e,logs,q,old,identity):
    require(all(e.get(k)==v for k,v in identity.items()) and e.get("digest")==q["build_digest"]
            and e.get("state")=="api_publish_requested" and e.get("target")==m.TARGET
            and e.get("productionUnchanged") is True and e.get("existingRecordsPreserved") is True
            and e.get("advancedTournamentEnabled") is False and e.get("hostedRuntimeAccepted") is False
            and e.get("paidCheckoutEnabled") is False and bool(e.get("recoveryBookmark"))
            and all(e.get(k)==old[k] for k in ("previous_frontend","previous_api","legacy_frontend","production","domains","migration_sha256")),
            "Prior migration and preservation evidence differs")
    labels=("private_restore","migration_rehearsal","migration","post_migration_restore","preservation","api_publish")
    require(all("PKR_ADVANCED_TOURNAMENT "+k+" PASS" in logs for k in labels)
            and not any(x.startswith("PKR_ADVANCED_TOURNAMENT frontend_publish ") for x in logs),"Previous API publication or preservation unproven")

def restore_prior(q,old,token,work):
    identity={"sha":SOURCE,"tree":q["tree"],"run":q["build_run"],"artifact":q["build_artifact"]}
    pub.release.verify_ci(pub.release.read_runs(SOURCE,token),SOURCE)
    pub.verify_run(pub.github("/actions/runs/"+q["build_run"],token),identity,m.BUILD)
    size,outer=pub.verify_artifact(pub.github("/actions/runs/"+q["build_run"]+"/artifacts?per_page=100",token),identity,m.ARTIFACT)
    run=pub.github("/actions/runs/"+q["failed_run"],token)
    require(run.get("id")==int(q["failed_run"]) and run.get("path")==a.WORKFLOW
            and run.get("head_sha")==SOURCE and run.get("head_branch")==pub.BRANCH and run.get("event")=="push"
            and run.get("status")=="completed" and run.get("conclusion")=="failure"
            and (run.get("repository") or {}).get("full_name")==pub.REPO,"Wrong previous publisher run")
    jobs=pub.github("/actions/runs/"+q["failed_run"]+"/jobs?per_page=100",token).get("jobs",[])
    require(any(j.get("name")=="publish" and j.get("id")==int(q["failed_job"]) and j.get("conclusion")=="failure" for j in jobs)
            and all(any(j.get("name")==name and j.get("conclusion")=="success" for j in jobs) for name in ("regression","prepare")),
            "Previous protected preparation not verified")
    eid={"sha":SOURCE,"run":q["failed_run"],"artifact":q["evidence_artifact"]}
    esize,edigest=pub.verify_artifact(pub.github("/actions/runs/"+q["failed_run"]+"/artifacts?per_page=100",token),eid,"pkr-branded-advanced-tournament-update-evidence")
    require(edigest==q["evidence_digest"] and esize<1024*1024,"Wrong preservation evidence")
    work.mkdir()
    archive=work/"prior-evidence.zip"
    pub.download(eid,token,archive,esize,edigest)
    with zipfile.ZipFile(archive) as z:
        require(set(z.namelist())=={"pkr-branded-diagnostics/checkpoints.txt","pkr-branded-publish/rollout-evidence.json"}
                and all(x.file_size<65536 for x in z.infolist()),"Unexpected evidence archive")
        e=json.loads(z.read("pkr-branded-publish/rollout-evidence.json"))
        logs=z.read("pkr-branded-diagnostics/checkpoints.txt").decode().splitlines()
    validate_evidence(e,logs,q,old,identity)
    exact,project,output=m.verified_package(identity,size,outer,token,work/"package",q["build_digest"])
    return e,exact,project,output

def public_api():
    # Both public staging identities must be exact before any publication.
    for kind in ("api-health","branded-api-health"):
        h,_=pub.diag.read_public_json(kind)
        require(h.get("ok") is True and h.get("environment")=="staging" and h.get("release_commit")==SOURCE
                and h.get("staging_commit")==SOURCE and h.get("features",{}).get("new_paid_checkout_configured") is False
                and all(h.get("offline_pilot",{}).get(k) is True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")),"Staging health identity not verified")
    for origin,api in (("https://staging.mypkr.app","https://api-staging.mypkr.app"),("https://pkr-reloaded-frontend-staging.jeemit1.workers.dev","https://pkr-reloaded-worker-staging.jeemit1.workers.dev")):
        js="require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1],origin:process.argv[2],apiOrigin:process.argv[3]}).catch(()=>{process.exitCode=1})"
        m.cli_command(["node","-e",js,SOURCE,origin,api],ROOT,timeout=180)
    # No authentication credentials or real game identifiers. Ensure the route is not public.
    js="const a=require('node:assert/strict');fetch('https://api-staging.mypkr.app/events/synthetic/games/synthetic/advanced-tournament',{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)}).then(async r=>{a.equal(r.status,401);await r.body?.cancel()}).catch(()=>{process.exitCode=1})"
    m.cli_command(["node","-e",js],ROOT,timeout=30)

def expected_variables(prior,flags,version):
    expected={**prior,"PKR_RELEASE_COMMIT":SOURCE,a.FLAG:"1"}
    require(prior.get(a.FLAG) in (None,"0") and flags==expected and version==expected
            and all(flags.get(k)=="1" for k in ("PKR_INVITATIONS_V1","PKR_RSVP_V2","PKR_CLUB_COORDINATION_V1","PKR_TOURNAMENT_LATE_POLICY_V1","PKR_FINANCIAL_ACTOR_AUDIT"))
            and flags.get("PKR_ENV")=="staging" and flags.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0",
            "Unexpected active API variables")
    return flags

def provider_state(old,head,token,front,confirmed=None):
    m.current(head,token)
    active=m.active(m.cloud,m.API)
    require(active!=m.baseline_ids(old["previous_api"]) and (confirmed is None or active==confirmed),"Unexpected active API identity")
    current={**old,"previous_api":{"sha":SOURCE,**active}}
    u.inventory(current,front);u.api_baseline(current);backend.schema();r.policy(1)
    def vars_for(version):
        d=m.result(m.cloud,m.SCRIPTS+"/"+m.API+"/versions/"+version)
        b=d.get("resources",{}).get("bindings",[])
        backend.verify_secret_bindings(b)
        return {x["name"]:x.get("text") for x in b if x.get("type")=="plain_text"}
    flags=expected_variables(vars_for(old["previous_api"]["versionId"]),r.plain_bindings(),vars_for(active["versionId"]))
    backend.verify_cloudflare_frontend(old["legacy_frontend"]["sha"])
    return active,flags

def private_check(db):
    before=a.checked_schema(db)
    require(a.OBJECTS<=set(before),"Missing previously migrated advanced schema")
    cols=r.original_columns(db);rows=r.private_record_snapshot(db,cols)
    # Validate exact reviewed migration definitions against a clean clone of the
    # existing schema; re-running IF NOT EXISTS alone cannot prove definitions.
    import sqlite3
    clone=sqlite3.connect(":memory:")
    try:
        for name in ("users","events","games"):clone.execute("CREATE TABLE "+name+"(id TEXT PRIMARY KEY)")
        clone.executescript(a.MIGRATION.read_text(encoding="utf-8"))
        expected=r.schema_inventory(clone)
        require(all(before.get(k)==expected.get(k) for k in a.OBJECTS),"Migrated objects differ from reviewed SQL")
    finally:clone.close()
    db.executescript(a.MIGRATION.read_text(encoding="utf-8"))
    require(a.checked_schema(db)==before,"Private migration replay changed schema")
    r.require_records_preserved(db,cols,rows)
    # Already-accepted advanced records, if any, must also be preserved. Never
    # remove rows or require a destructive restoration.

def publish(head,q,old,e,identity,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1" and cli.is_absolute() and cli.is_file(),"Protected staging release required")
    front=m.baseline_ids(old["previous_frontend"])
    active,flags=a.checkpoint("recovery_provider",provider_state,old,head,token,front)
    a.checkpoint("recovery_health",public_api)
    u.verify_frontend(old["previous_frontend"]["sha"])
    with tempfile.TemporaryDirectory(prefix="pkr-private-advanced-recovery-") as folder:
        db=a.checkpoint("recovery_private_restore",r.export_private,Path(folder)/"restored.sql")
        try:a.checkpoint("recovery_schema",private_check,db)
        finally:db.close()
    ep=work/"rollout-evidence.json"
    e={**e,"recoveryControlCommit":head,"state":"api_verified_frontend_pending","brandedApi":active,"advancedTournamentEnabled":True,
       "apiUnchangedDuringRecovery":True,"databaseUnchangedDuringRecovery":True}
    m.save(ep,e)
    a.checkpoint("recovery_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
    require(provider_state(old,head,token,front,active)==(active,flags),"API changed before frontend publication")
    public_api()
    e["state"]="frontend_publish_requested";m.save(ep,e)
    a.checkpoint("recovery_frontend",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision","--message","PKR exact advanced staging recovery "+SOURCE,"--tag",SOURCE],project,True)
    updated=m.active(m.cloud,m.TARGET);require(updated!=front,"Frontend publication not confirmed")
    e.update(state="frontend_published",brandedFrontend=updated);m.save(ep,e)
    require(provider_state(old,head,token,updated,active)==(active,flags),"API changed during frontend publication")
    a.checkpoint("recovery_pair",r.public_pair,SOURCE,old["previous_frontend"]["sha"],output)
    public_api()
    require(provider_state(old,head,token,updated,active)==(active,flags),"API changed after frontend publication")
    e.update(state="public_staging_verified",hostedRuntimeAccepted=True);m.save(ep,e)
    print("PASS recovered exact staged API/frontend pair. No API deploy, migration, billing or production changes.",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("mode",choices=("preflight","prepare","publish"));p.add_argument("--workspace",required=True,type=Path);p.add_argument("--cli",type=Path);args=p.parse_args()
    head,q=context(os.environ,args.mode);token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","");require(bool(token),"Scoped GitHub read token required")
    old=original_request()
    m.current(SOURCE if args.mode=="preflight" else head,token)
    if args.mode!="publish":require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free review required")
    e,identity,project,output=a.checkpoint("recovery_artifact",restore_prior,q,old,token,args.workspace)
    if args.mode!="publish":
        a.checkpoint("recovery_public_api",public_api)
        if args.mode=="prepare":
            with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
                for k in ("sha","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    require(args.cli is not None and all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID"),("digest","BUILD_ARCHIVE_SHA256"))),"Approved package identity changed")
    a.checkpoint("recovery_publish",publish,head,q,old,e,identity,project,output,args.workspace,args.cli,token)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("PKR_ADVANCED_RECOVERY_STOP "+failure_code(exc),flush=True)
        raise SystemExit("Recovery stopped; inspect non-secret checkpoints before retrying.") from None
