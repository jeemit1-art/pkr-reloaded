#!/usr/bin/env python3
"""Recovery of the already migrated, exact staging release. Never redeploy API or migrate."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("original",HERE/"update-branded-stage-invitations.py")
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
m=r.m;u=r.u;pub=r.pub;backend=r.backend;require=r.require;phase=r.phase
from stage_diagnostics import failure_code

SOURCE="9bb0699c9b97a644936b82ca0f7c47e97e588cc8"
REQUEST=".github/pkr-branded-invitation-recovery.json"
BRANCH="release-request/pkr-resume-partial-staging-20261228"
FILES={REQUEST,r.WORKFLOW,"frontend/scripts/resume-branded-stage-invitations.py","frontend/tests/branded-invitation-recovery.py"}
FIELDS={"schema","operation","source","tree","build_run","build_artifact","build_digest","failed_run","failed_job",
        "evidence_artifact","evidence_digest","deployed_api","requires_environment_review","allow_production","allow_api_publish",
        "allow_database_migration","allow_billing","allow_domain_changes","activate_invitations"}
def validate(q):
    require(isinstance(q,dict) and set(q)==FIELDS and q["schema"]==1 and q["source"]==SOURCE
            and q["operation"]=="resume_existing_staging_frontend_and_policy" and q["deployed_api"]["sha"]==SOURCE
            and q["requires_environment_review"] is True and q["activate_invitations"] is True
            and all(q[k] is False for k in ("allow_production","allow_api_publish","allow_database_migration","allow_billing","allow_domain_changes")),
            "Exact recovery scope required")
    m.exact_baseline(q["deployed_api"])
    require(pub.SHA.fullmatch(q["tree"]) and all(pub.HASH.fullmatch(q[k]) for k in ("build_digest","evidence_digest"))
            and all(isinstance(q[k],str) and q[k].isdigit() for k in ("build_run","build_artifact","failed_run","failed_job","evidence_artifact")),
            "Invalid recovery identities")
    return q

def context(env,mode,git=pub.git,read=pub.read_request_json):
    head=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_EVENT_NAME")=="push"
            and pub.SHA.fullmatch(head) and git("rev-parse","HEAD")==head
            and not git("status","--porcelain","--untracked-files=no"),"Exact recovery checkout required")
    q=validate(read(ROOT/REQUEST))
    require(git("rev-parse",SOURCE+"^{tree}")==q["tree"]
            and set(git("diff","--name-only",SOURCE,head).splitlines())==FILES,
            "Recovery cannot change any runtime source or migration")
    if mode=="preflight":
        require(env.get("GITHUB_REF")=="refs/heads/"+BRANCH,"Exact recovery review branch required")
    else:
        require(env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
                and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+r.WORKFLOW+"@"+pub.REF
                and git("rev-parse","HEAD^")==SOURCE,"Protected staging recovery required")
        event=read(env["GITHUB_EVENT_PATH"])
        require(event.get("before")==SOURCE and event.get("after")==head and event.get("ref")==pub.REF
                and (event.get("repository") or {}).get("id")==pub.REPO_ID
                and (event.get("repository") or {}).get("full_name")==pub.REPO
                and all(event.get(k) is False for k in ("forced","created","deleted")),
                "Stale recovery push")
    return head,q

def original_request():
    old=pub.read_request_json(ROOT/r.FILE)
    require(old==json.loads(pub.git("show",SOURCE+":"+r.FILE)),"Original request changed")
    return r.validate_request(old,pub.git("rev-parse",SOURCE+"^"),r.migration_digest())

def validate_evidence(e,logs,q,old,identity):
    require(all(e.get(k)==v for k,v in identity.items()) and e.get("digest")==q["build_digest"]
            and e.get("state")=="api_publish_requested" and e.get("target")==m.TARGET
            and e.get("productionUnchanged") is True and e.get("legacyFrontendUnchanged") is True
            and e.get("invitationPolicyEnabled") is False and e.get("hostedRuntimeAccepted") is False
            and e.get("paidCheckoutEnabled") is False and bool(e.get("recoveryBookmark"))
            and all(e.get(k)==old[k] for k in ("previous_frontend","previous_api","legacy_frontend","production","domains","migration_sha256")),
            "Prior preservation evidence differs")
    labels=("invitation_private_restore","invitation_migration_rehearsal","invitation_migrate_disabled",
            "invitation_post_migration_restore","invitation_api_publish")
    require(all("PKR_STAGE_CHECK "+k+" PASS" in logs for k in labels)
            and "PKR_STAGE_CHECK invitation_frontend_publish START" not in logs,
            "Prior migration and preservation not proven")

def restore_prior(q,old,token,work):
    identity={"sha":SOURCE,"tree":q["tree"],"run":q["build_run"],"artifact":q["build_artifact"]}
    pub.release.verify_ci(pub.release.read_runs(SOURCE,token),SOURCE)
    pub.verify_run(pub.github("/actions/runs/"+q["build_run"],token),identity,m.BUILD)
    size,outer=pub.verify_artifact(pub.github("/actions/runs/"+q["build_run"]+"/artifacts?per_page=100",token),identity,m.ARTIFACT)
    run=pub.github("/actions/runs/"+q["failed_run"],token)
    require(run.get("id")==int(q["failed_run"]) and run.get("path")==r.WORKFLOW
            and run.get("head_sha")==SOURCE and run.get("head_branch")==pub.BRANCH and run.get("event")=="push"
            and run.get("status")=="completed" and run.get("conclusion")=="failure"
            and (run.get("repository") or {}).get("full_name")==pub.REPO,"Wrong previous publisher run")
    jobs=pub.github("/actions/runs/"+q["failed_run"]+"/jobs?per_page=100",token).get("jobs",[])
    require(any(j.get("name")=="publish" and j.get("id")==int(q["failed_job"]) and j.get("conclusion")=="failure" for j in jobs)
            and all(any(j.get("name")==name and j.get("conclusion")=="success" for j in jobs) for name in ("regression","prepare")),
            "Previous protected preparation not verified")
    eid={"sha":SOURCE,"run":q["failed_run"],"artifact":q["evidence_artifact"]}
    esize,edigest=pub.verify_artifact(pub.github("/actions/runs/"+q["failed_run"]+"/artifacts?per_page=100",token),eid,"pkr-branded-invitation-update-evidence")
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

def branded_health():
    h,_=pub.diag.read_public_json("branded-api-health")
    require(h.get("ok") is True and h.get("environment")=="staging" and h.get("staging_commit")==SOURCE
            and h.get("release_commit")==SOURCE and h.get("features",{}).get("new_paid_checkout_configured") is False
            and all(h.get("offline_pilot",{}).get(k) is True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")),
            "Branded API identity or health differs")

def public_api(enabled):
    # Public, credential-free probe. The branded origin is the approved API pair.
    phase("branded_existing_api_health",branded_health)
    js="""const assert=require('node:assert/strict');
    const {verifyBackend}=require('./frontend/scripts/check-hosted-cloudflare-stage.cjs');
    (async()=>{await verifyBackend({sha:process.argv[1],origin:'https://staging.mypkr.app',apiOrigin:'https://api-staging.mypkr.app'});
    const enabled=process.argv[2]==='1', base='https://api-staging.mypkr.app/invitations/v1';
    const read=route=>fetch(base+route,{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
    const res=await read('/capabilities');assert.equal(res.status,enabled?200:503);
    assert.match(res.headers.get('cache-control')||'',/no-store/i);
    const b=await res.json();if(enabled){assert.equal(b.enabled,true);assert.equal(b.account_rsvp,true);
    const a=await read('/my-games');assert.equal(a.status,401);assert.match(a.headers.get('cache-control')||'',/no-store/i);await a.body?.cancel();}
    else assert.equal(b.code,'INVITATIONS_NOT_READY');
    })().catch(()=>{process.exitCode=1});"""
    phase("branded_hosted_frontend_suite",m.cli_command,["node","-e",js,SOURCE,"1" if enabled else "0"],ROOT,timeout=180)

def provider_state(q,old,head,token,front):
    m.current(head,token)
    current={**old,"previous_api":q["deployed_api"]}
    phase("branded_inventory",u.inventory,current,front)
    u.api_baseline(current);backend.schema()
    flags=r.plain_bindings()
    require(flags.get("PKR_RELEASE_COMMIT")==SOURCE and flags.get("PKR_INVITATIONS_V1")=="1" and flags.get("PKR_RSVP_V2")=="1"
            and flags.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Wrong staged API feature flags")
    # Compare reviewed provider versions without emitting any binding values.
    def vars_for(version):
        d=m.result(m.cloud,m.SCRIPTS+"/"+m.API+"/versions/"+version)
        b=d.get("resources",{}).get("bindings",[])
        backend.verify_secret_bindings(b)
        return {x["name"]:x.get("text") for x in b if x.get("type")=="plain_text"}
    prior=vars_for(old["previous_api"]["versionId"])
    expected={**prior,"PKR_RELEASE_COMMIT":SOURCE,"PKR_INVITATIONS_V1":"1"}
    require(flags==expected and vars_for(q["deployed_api"]["versionId"])==expected,"Unexpected API variables")
    backend.verify_cloudflare_frontend(old["legacy_frontend"]["sha"])
    return current,flags

def private_check(db):
    before=r.schema_inventory(db)
    require(r.TABLES<=set(before) and db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()==[(1,0)],
            "Previous migrated schema not disabled")
    require(all(db.execute('SELECT COUNT(*) FROM "'+t+'"').fetchone()[0]==0 for t in r.TABLES-{r.POLICY}),"Invitation records already exist")
    cols=r.original_columns(db);rows=r.private_record_snapshot(db,cols)
    # Rehearse only in the fresh private in-memory copy. No remote migration.
    db.executescript(r.MIGRATION.read_text(encoding="utf-8"))
    r.require_records_preserved(db,cols,rows)
    require(r.schema_inventory(db)==before,"Migrated schema differs from reviewed migration")
    r.verify_integrity(db)

def publish(head,q,old,e,identity,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1" and cli.is_absolute() and cli.is_file(),"Protected release environment unavailable")
    front=m.baseline_ids(old["previous_frontend"])
    current,flags=provider_state(q,old,head,token,front)
    phase("hosted_frontend_proof",u.verify_frontend,old["previous_frontend"]["sha"])
    r.policy(0);public_api(False)
    with tempfile.TemporaryDirectory(prefix="pkr-private-recovery-") as directory:
        db=phase("invitation_post_migration_restore",r.export_private,Path(directory)/"restored.sql")
        try:phase("invitation_migration_rehearsal",private_check,db)
        finally:db.close()
    ep=work/"rollout-evidence.json"
    e={**e,"recoveryControlCommit":head,"state":"api_published_invitation_disabled",
       "brandedApi":m.baseline_ids(q["deployed_api"]),"apiUnchangedDuringRecovery":True}
    m.save(ep,e)
    phase("invitation_frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
    require(provider_state(q,old,head,token,front)[1]==flags,"API settings changed");r.policy(0)
    e["state"]="frontend_publish_requested";m.save(ep,e)
    phase("invitation_frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision",
          "--message","PKR exact staging recovery "+SOURCE,"--tag",SOURCE],project,True)
    updated=m.active(m.cloud,m.TARGET)
    require(updated!=front,"Frontend publication not confirmed")
    e.update(state="frontend_published_invitation_disabled",brandedFrontend=updated);m.save(ep,e)
    require(provider_state(q,old,head,token,updated)[1]==flags,"API settings changed")
    phase("hosted_frontend_proof",u.verify_frontend,SOURCE,old["previous_frontend"]["sha"])
    phase("branded_hosted_frontend_suite",m.cli_command,["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",SOURCE,str(output),SOURCE],ROOT,timeout=360)
    require(provider_state(q,old,head,token,updated)[1]==flags,"API settings changed")
    r.policy(0);public_api(False)
    e["state"]="activation_requested";m.save(ep,e)
    backend.api("POST","/d1/database/"+backend.DB+"/query",{"sql":"UPDATE pkr_invitation_policy SET enabled=1 WHERE id=1 AND enabled=0"})
    r.policy(1);public_api(True)
    require(provider_state(q,old,head,token,updated)[1]==flags,"API settings changed")
    phase("hosted_frontend_proof",u.verify_frontend,SOURCE)
    phase("branded_hosted_frontend_suite",m.cli_command,["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",SOURCE,str(output),SOURCE],ROOT,timeout=360)
    e.update(state="public_staging_verified",hostedRuntimeAccepted=True,invitationPolicyEnabled=True)
    m.save(ep,e)
    print("PASS recovered exact reviewed staging frontend and invitation activation. Authenticated and device acceptance remain separate.",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("preflight","prepare","publish"));p.add_argument("--workspace",required=True,type=Path);p.add_argument("--cli",type=Path)
    a=p.parse_args();head,q=context(os.environ,a.mode)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","");require(bool(token),"Scoped GitHub read token required")
    old=original_request()
    if a.mode=="preflight":m.current(SOURCE,token)
    else:m.current(head,token)
    if a.mode!="publish":
        require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free review required")
    e,identity,project,output=phase("invitation_restore_package",restore_prior,q,old,token,a.workspace)
    if a.mode!="publish":
        public_api(False)
        if a.mode=="prepare":
            with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
                for k in ("sha","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID"),("digest","BUILD_ARCHIVE_SHA256"))),"Approved package identity changed")
    phase("invitation_publish",publish,head,q,old,e,identity,project,output,a.workspace,a.cli,token)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("PKR_RECOVERY_STOP "+failure_code(exc),flush=True)
        raise SystemExit("Recovery stopped; inspect non-secret evidence before retry.") from None
