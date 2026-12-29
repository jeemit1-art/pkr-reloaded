#!/usr/bin/env python3
"""One-time domain-only recovery. Never publish a Worker or mutate data."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import time
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("branded",HERE/"publish-branded-stage.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
pub=m.pub
require=m.require
phase=m.phase
REQUEST=".github/pkr-branded-stage-recovery.json"
WORKFLOW=".github/workflows/branded-stage-domain-recovery.yml"
FILES={REQUEST,WORKFLOW,"frontend/scripts/recover-branded-stage-domains.py",
       "frontend/tests/branded-stage-domain-recovery.py","worker/scripts/stage-public-probe.cjs",
       "worker/scripts/stage_diagnostics.py","docs/PKR_BRANDED_STAGE_DOMAIN_RECOVERY.md",
       "frontend/scripts/publish-branded-stage.py","frontend/tests/branded-stage-rollout.py"}
DEPLOYED="af69285b30697fdc3ed796d087d277914e616792"
PREVIOUS_RECOVERY="c66066f33e3d501eee22cd29b755c38f0e98ff7b"
API_HOST="api-staging.mypkr.app"
FRONT_HOST="staging.mypkr.app"
RECONCILED={API_HOST:{"id":"d29b73eb9b213b54d88909b7a525dff3e95d444d","service":m.API,"zone_id":m.ZONE}}
PRODUCTION="pkr-reloaded-worker"

def validate_request(q):
    require(set(q)=={"schema","operation","deployed","interrupted","brandedFrontend","brandedApi",
                    "previous_frontend","previous_api","production","domains","requires_environment_review",
                    "allow_production","allow_billing","allow_worker_publish","prior_recovery","existing_domains"},"Unexpected recovery request")
    require(q["schema"]==1 and q["operation"]=="resume_remaining_branded_frontend_domain_only"
            and q["deployed"]["sha"]==DEPLOYED and q["domains"]==m.DOMAINS
            and q["requires_environment_review"] is True and q["allow_production"] is False
            and q["allow_billing"] is False and q["allow_worker_publish"] is False,"Unapproved recovery scope")
    d=q["deployed"]
    require(set(d)=={"sha","tree","run","artifact","digest","outerDigest"}
            and pub.SHA.fullmatch(d["tree"]) and all(re.fullmatch(r"[1-9][0-9]*",d[k]) for k in ("run","artifact"))
            and all(pub.HASH.fullmatch(d[k]) for k in ("digest","outerDigest")),"Invalid package identity")
    i=q["interrupted"]
    require(set(i)=={"run","job","artifact","digest","size"} and all(re.fullmatch(r"[1-9][0-9]*",i[k]) for k in ("run","job","artifact"))
            and pub.HASH.fullmatch(i["digest"]) and type(i["size"]) is int and 0<i["size"]<131072,"Invalid interruption evidence")
    p=q["prior_recovery"]
    require(set(p)=={"sha","run","job","artifact","digest","size"} and p["sha"]==PREVIOUS_RECOVERY
            and all(re.fullmatch(r"[1-9][0-9]*",p[k]) for k in ("run","job","artifact"))
            and pub.HASH.fullmatch(p["digest"]) and type(p["size"]) is int and 0<p["size"]<131072,
            "Invalid prior recovery evidence")
    require(q["existing_domains"]==RECONCILED and m.DOMAIN_ID.fullmatch(RECONCILED[API_HOST]["id"]),
            "Existing API attachment must match reviewed provider identity")
    for k in ("brandedFrontend","brandedApi","production"):
        require(set(q[k])=={"deploymentId","versionId"} and all(m.UUID.fullmatch(v) for v in q[k].values()),"Invalid active version identity")
    for k in ("previous_frontend","previous_api"):m.exact_baseline(q[k])
    return q

def context(env,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_REF")==pub.REF
            and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),"Protected recovery branch required")
    parent=git("rev-parse","HEAD^")
    event=read(env["GITHUB_EVENT_PATH"])
    require(parent==PREVIOUS_RECOVERY and event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and all(event.get(k) is False for k in ("forced","deleted","created"))
            and event.get("repository",{}).get("id")==pub.REPO_ID
            and event.get("repository",{}).get("full_name")==pub.REPO,"Recovery must directly follow the reviewed interrupted recovery")
    require(set(git("diff","--name-only",DEPLOYED,sha).splitlines())==FILES
            and all(line.startswith(("A\t","M\t")) for line in git("diff","--name-status",DEPLOYED,sha).splitlines()),
            "Recovery tooling only; application source must remain unchanged")
    require(git("rev-parse",PREVIOUS_RECOVERY+"^")==DEPLOYED,"Unexpected original recovery ancestry")
    q=validate_request(read(ROOT/REQUEST))
    require(git("rev-parse",DEPLOYED+"^{tree}")==q["deployed"]["tree"],"Original deployed tree differs")
    return sha,q

def validate_receipt(receipt,q):
    d=q["deployed"]
    require(isinstance(receipt,dict) and receipt.get("schema")==1 and all(receipt.get(k)==d[k] for k in ("sha","tree","run","artifact","digest"))
            and receipt.get("target")==m.TARGET and receipt.get("domainsBefore")=={} and receipt.get("createdDomains")=={}
            and all(receipt.get(k) is False for k in ("hostedRuntimeAccepted","authenticatedAcceptance","commercialApproval","paidCheckoutEnabled"))
            and receipt.get("legacyFrontendUnchanged") is True
            and receipt.get("state") in ("api_publish_requested","api_published")
            and receipt.get("brandedFrontend")==q["brandedFrontend"]
            and receipt.get("previous_frontend")==q["previous_frontend"] and receipt.get("previous_api")==q["previous_api"],
            "Interrupted deployment receipt does not match reviewed state")
    require(receipt.get("brandedApi") is None if receipt["state"]=="api_publish_requested" else receipt.get("brandedApi")==q["brandedApi"],"Interrupted API identity differs")

def validate_prior_recovery(receipt,q):
    d=q["deployed"]
    require(isinstance(receipt,dict) and receipt.get("schema")==1
            and all(receipt.get(k)==d[k] for k in ("sha","tree","run","artifact","digest"))
            and receipt.get("target")==m.TARGET and receipt.get("state")=="attachment_requested:"+API_HOST
            and receipt.get("domainsBefore")=={} and receipt.get("createdDomains")=={}
            and receipt.get("recoveryRequestCommit")==PREVIOUS_RECOVERY
            and receipt.get("interruptedArtifact")==q["interrupted"]["artifact"]
            and receipt.get("brandedApi")==q["brandedApi"] and receipt.get("brandedFrontend")==q["brandedFrontend"]
            and receipt.get("previous_frontend")==q["previous_frontend"] and receipt.get("previous_api")==q["previous_api"]
            and receipt.get("legacyFrontendUnchanged") is True
            and all(receipt.get(k) is False for k in ("hostedRuntimeAccepted","authenticatedAcceptance","commercialApproval","paidCheckoutEnabled")),
            "Prior API attachment receipt not accepted")

def prior_recovery(q,token,work):
    i=q["prior_recovery"]
    run=pub.github("/actions/runs/"+i["run"],token)
    require(run.get("id")==int(i["run"]) and run.get("path")==WORKFLOW and run.get("head_sha")==PREVIOUS_RECOVERY
            and run.get("head_branch")==pub.BRANCH and run.get("event")=="push" and run.get("conclusion")=="failure"
            and run.get("repository",{}).get("full_name")==pub.REPO,"Unexpected prior recovery run")
    jobs=pub.github("/actions/runs/"+i["run"]+"/jobs?per_page=100&filter=latest",token)
    require(any(j.get("id")==int(i["job"]) and j.get("name")=="attach" and j.get("conclusion")=="failure" for j in jobs.get("jobs",[])),
            "Prior recovery job changed")
    rows=pub.github("/actions/runs/"+i["run"]+"/artifacts?per_page=100",token)
    matches=[a for a in rows.get("artifacts",[]) if a.get("id")==int(i["artifact"])]
    require(rows.get("total_count")==len(rows.get("artifacts",[])) and len(matches)==1,"Missing prior recovery artifact")
    a=matches[0]; ar=a.get("workflow_run",{})
    require(a.get("name")=="pkr-branded-stage-domain-recovery-evidence" and a.get("expired") is False
            and a.get("size_in_bytes")==i["size"] and a.get("digest")=="sha256:"+i["digest"]
            and ar.get("id")==int(i["run"]) and ar.get("head_sha")==PREVIOUS_RECOVERY
            and ar.get("repository_id")==pub.REPO_ID,"Incorrect prior recovery artifact")
    archive=work/"prior-recovery.zip"
    pub.download({"artifact":i["artifact"]},token,archive,i["size"],i["digest"])
    with zipfile.ZipFile(archive) as z:
        entries=[x for x in z.infolist() if not x.is_dir() and Path(x.filename).name=="rollout-evidence.json"]
        require(len(entries)==1 and 0<entries[0].file_size<=32768,"Missing prior rollout evidence")
        receipt=json.loads(z.read(entries[0]))
    validate_prior_recovery(receipt,q)

def package(q,token,work):
    d=q["deployed"]; i=q["interrupted"]
    pub.release.verify_ci(pub.release.read_runs(d["sha"],token),d["sha"])
    pub.verify_run(pub.github("/actions/runs/"+d["run"],token),d,m.BUILD)
    doc=pub.github("/actions/runs/"+d["run"]+"/artifacts?per_page=100",token)
    size,outer=pub.verify_artifact(doc,d,m.ARTIFACT)
    require(outer==d["outerDigest"],"Original build artifact digest changed")
    interrupted=pub.github("/actions/runs/"+i["run"],token)
    require(interrupted.get("id")==int(i["run"]) and interrupted.get("path")==m.WORKFLOW
            and interrupted.get("head_sha")==d["sha"] and interrupted.get("head_branch")==pub.BRANCH
            and interrupted.get("event")=="push" and interrupted.get("conclusion")=="failure"
            and interrupted.get("repository",{}).get("full_name")==pub.REPO,"Unexpected interrupted deployment")
    jobs=pub.github("/actions/runs/"+i["run"]+"/jobs?per_page=100&filter=latest",token)
    require(any(j.get("id")==int(i["job"]) and j.get("name")=="publish" and j.get("conclusion")=="failure" for j in jobs.get("jobs",[])),
            "Latest interrupted publish job differs")
    rows=pub.github("/actions/runs/"+i["run"]+"/artifacts?per_page=100",token)
    matches=[a for a in rows.get("artifacts",[]) if a.get("id")==int(i["artifact"])]
    require(rows.get("total_count")==len(rows.get("artifacts",[])) and len(matches)==1,"Missing exact recovery evidence")
    a=matches[0]; ar=a.get("workflow_run",{})
    require(a.get("name")=="pkr-branded-stage-rollout-evidence" and a.get("expired") is False and a.get("size_in_bytes")==i["size"]
            and a.get("digest")=="sha256:"+i["digest"] and ar.get("id")==int(i["run"])
            and ar.get("head_sha")==d["sha"] and ar.get("repository_id")==pub.REPO_ID,"Incorrect interrupted evidence archive")
    work.mkdir()
    evidence=work/"interrupted.zip"
    pub.download({"artifact":i["artifact"]},token,evidence,i["size"],i["digest"])
    with zipfile.ZipFile(evidence) as z:
        entries=[x for x in z.infolist() if not x.is_dir() and Path(x.filename).name=="rollout-evidence.json"]
        require(len(entries)==1 and 0<entries[0].file_size<=32768,"Missing or oversized rollout evidence")
        receipt=json.loads(z.read(entries[0]))
    validate_receipt(receipt,q)
    prior_recovery(q,token,work)
    identity={k:v for k,v in d.items() if k!="outerDigest"}
    verified,_,output=m.verified_package(identity,size,outer,token,work/"package",d["digest"])
    require(verified==identity,"Recovered package differs")
    return output

def check_health(body,headers,sha):
    require(body.get("ok") is True and body.get("environment")=="staging"
            and body.get("release_commit")==sha and body.get("staging_commit")==sha
            and body.get("features",{}).get("new_paid_checkout_configured") is False
            and all(body.get("offline_pilot",{}).get(k) is True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")),
            "Staging health not accepted")

def check_proof(body,headers,sha):
    require(body=={"schema":1,"commit":sha,"environment":"staging","api_origin":pub.pack.BRANDED_API}
            and "no-store" in headers.get("Cache-Control","").lower(),"Exact branded proof required")

def wait_check(kind,check,read=pub.diag.read_public_json,sleep=time.sleep,clock=time.monotonic):
    deadline=clock()+180
    while True:
        try:body,headers=read(kind)
        except (RuntimeError,OSError,TimeoutError):
            require(clock()<deadline,"Public endpoint did not become available")
            sleep(10)
            continue
        # Never accept wrong environment, wrong source, enabled billing or wrong pairing.
        check(body,headers)
        return

def readback(q,expected,read=m.cloud):
    zone=m.result(read,m.ZPATH)
    require(zone.get("id")==m.ZONE and zone.get("name")=="mypkr.app" and zone.get("status")=="active"
            and zone.get("account",{}).get("id")==pub.ACCOUNT,"Zone identity changed")
    require(m.result(read,m.ZPATH+"/workers/routes")==[],"Unexpected existing routes")
    raw_domains=m.result(read,m.DPATH)
    require(m.domain_map(raw_domains)==expected,"Custom domain inventory differs")
    require(all(row.get("enabled",True) is True and row.get("previews_enabled",False) is False for row in raw_domains),
            "Unexpected domain routing mode")
    for worker,version in ((m.API,q["brandedApi"]),(m.TARGET,q["brandedFrontend"]),
                           (m.LEGACY,m.baseline_ids(q["previous_frontend"])),(PRODUCTION,q["production"])):
        require(m.active(read,worker)==version,"Active Worker version changed; stop")
    for worker in (m.TARGET,m.LEGACY):
        bindings=m.result(read,m.SCRIPTS+"/"+worker+"/settings")["bindings"]
        require(len(bindings)==1 and bindings[0].get("name")=="ASSETS" and bindings[0].get("type")=="assets","Unexpected frontend binding")
    remaining=set(m.DOMAINS)-set(expected)
    if remaining:m.dns_clear(read,remaining)

def api_settings(q):
    b=m.backend.settings()
    require(b.get("PKR_RELEASE_COMMIT")==q["deployed"]["sha"] and b.get("FRONTEND_URL")==m.backend.BRANDED_FRONTEND
            and b.get("PKR_STAGE_BRANDED_ORIGINS")=="1" and b.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0"
            and all(b.get(k)=="1" for k in m.backend.FLAGS),"Wrong isolated API settings")
    return b

def recover(head,q,output,work,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1","Protected staging publishing disabled")
    m.current(head,token)
    expected={host:dict(value) for host,value in q["existing_domains"].items()}
    phase("branded_inventory",readback,q,expected)
    before=phase("branded_api_settings",api_settings,q)
    m.backend.schema()
    sha=q["deployed"]["sha"]
    phase("hosted_frontend_proof",m.backend.verify_cloudflare_frontend,q["previous_frontend"]["sha"])
    phase("branded_previous_health",wait_check,"api-health",lambda b,h:check_health(b,h,sha))
    phase("branded_public_checks",wait_check,"branded-worker-proof",lambda b,h:check_proof(b,h,sha))
    phase("branded_existing_api_health",wait_check,"branded-api-health",lambda b,h:check_health(b,h,sha))
    evidence={"schema":1,**{k:q["deployed"][k] for k in ("sha","tree","run","artifact","digest")},
              "target":m.TARGET,"domainsBefore":expected,"createdDomains":dict(expected),"reconciledDomains":dict(expected),"previous_frontend":q["previous_frontend"],
              "previous_api":q["previous_api"],"brandedFrontend":q["brandedFrontend"],"brandedApi":q["brandedApi"],
              "legacyFrontendUnchanged":True,"hostedRuntimeAccepted":False,"authenticatedAcceptance":False,
              "commercialApproval":False,"paidCheckoutEnabled":False,"recoveryRequestCommit":head,
              "interruptedArtifact":q["interrupted"]["artifact"],"priorRecoveryArtifact":q["prior_recovery"]["artifact"],"state":"domain_recovery_preflight"}
    ep=work/"rollout-evidence.json";m.save(ep,evidence)
    # Only the remaining frontend custom-domain PUT is permitted. Never reattach the reconciled API.
    for host in (FRONT_HOST,):
        m.current(head,token)
        readback(q,expected)
        require(api_settings(q)==before,"API configuration changed")
        evidence["state"]="attachment_requested:"+host;m.save(ep,evidence)
        expected=phase("branded_attach_api" if host=="api-staging.mypkr.app" else "branded_attach_frontend",m.attach,m.cloud,host,expected)
        evidence["createdDomains"][host]=expected[host];evidence["state"]="attached:"+host;m.save(ep,evidence)
    phase("branded_public_checks",wait_check,"branded-api-health",lambda b,h:check_health(b,h,sha))
    phase("branded_public_checks",wait_check,"branded-frontend-proof",lambda b,h:check_proof(b,h,sha))
    phase("branded_hosted_frontend_suite",m.cli_command,["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",sha,str(output),sha],ROOT,timeout=360)
    phase("branded_legacy_api_suite",m.cli_command,["node","-e","require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1]}).catch(()=>{process.exitCode=1})",sha],ROOT,timeout=180)
    m.backend.verify_cloudflare_frontend(q["previous_frontend"]["sha"])
    readback(q,expected)
    require(api_settings(q)==before,"API configuration changed")
    evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True);m.save(ep,evidence)
    print("PASS both exact staging domains; no authenticated or commercial acceptance claimed.",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","attach"))
    p.add_argument("--workspace",type=Path,required=True)
    a=p.parse_args()
    head,q=phase("branded_context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    m.current(head,token)
    output=phase("branded_restore",package,q,token,a.workspace)
    if a.mode=="prepare":
        require(not os.environ.get("CLOUDFLARE_API_TOKEN"),"Credential-free preparation required")
        print("PASS exact deployed package and interrupted recovery evidence. Domain-only protected review required.",flush=True)
        return
    phase("branded_preflight",recover,head,q,output,a.workspace,token)

if __name__=="__main__":
    try:main()
    except Exception:raise SystemExit("Domain-only recovery stopped. Inspect exact versions and retained evidence; do not blindly retry.") from None
