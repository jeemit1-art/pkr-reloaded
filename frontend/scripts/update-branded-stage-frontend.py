#!/usr/bin/env python3
"""Protected update of an already attached branded frontend. API and data untouched."""
import argparse
import importlib.util
import os
from pathlib import Path
import time

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("branded",HERE/"publish-branded-stage.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
pub=m.pub
require=m.require
phase=m.phase
FILE=".github/pkr-branded-frontend-update.json"
WORKFLOW=".github/workflows/branded-frontend-update.yml"
BOOTSTRAP={FILE,WORKFLOW,"frontend/scripts/update-branded-stage-frontend.py",
           "frontend/tests/branded-frontend-update.py","frontend/scripts/build-cloudflare-candidate.sh",
           "docs/PKR_BRANDED_FRONTEND_UPDATE.md"}
BRANDED_PAIR_REPAIR=BOOTSTRAP-{"frontend/scripts/build-cloudflare-candidate.sh"}
PROD="pkr-reloaded-worker"

def context(env,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),"Protected frontend update required")
    parent=git("rev-parse","HEAD^")
    require(pub.SHA.fullmatch(parent),"Invalid request parent")
    paths=set(git("diff","--name-only",parent,sha).splitlines())
    require(paths in ({FILE},BOOTSTRAP,BRANDED_PAIR_REPAIR),"Only reviewed update request/control files allowed")
    event=read(env.get("GITHUB_EVENT_PATH",""))
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and all(event.get(k) is False for k in ("forced","deleted","created"))
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO,"Stale request")
    q=read(ROOT/FILE)
    validate_request(q,parent)
    # Frontend-only release is not allowed to conceal an API runtime/config change.
    require(not git("diff","--name-only",q["previous_api"]["sha"],sha,"--",
        "worker/src","worker/package.json","worker/package-lock.json","worker/wrangler.staging.toml","worker/migrations"),
        "API source/config differs from deployed release; separate coordinated review required")
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Invalid exact tree")
    return {"sha":sha,"tree":tree},q

def validate_request(q,parent):
    require(set(q)=={"schema","operation","base_sha","branch","target","requires_environment_review",
             "allow_production","allow_api_publish","allow_billing","allow_domain_changes","previous_frontend",
             "previous_api","legacy_frontend","production","domains"},"Unexpected request fields")
    require(q["schema"]==1 and q["operation"]=="update_existing_branded_frontend_only" and q["base_sha"]==parent
            and q["branch"]==pub.BRANCH and q["target"]==m.TARGET and q["requires_environment_review"] is True
            and all(q[k] is False for k in ("allow_production","allow_api_publish","allow_billing","allow_domain_changes")),
            "Unapproved frontend update scope")
    for k in ("previous_frontend","previous_api","legacy_frontend"):m.exact_baseline(q[k])
    prod=q["production"]
    require(set(prod)=={"deploymentId","versionId"} and all(isinstance(v,str) and m.UUID.fullmatch(v) for v in prod.values()),"Invalid production rollback reference")
    require(set(q["domains"])==set(m.DOMAINS),"Exact existing staging hostnames required")
    for host,row in q["domains"].items():
        require(set(row)=={"id","service","zone_id"} and isinstance(row["id"],str) and m.DOMAIN_ID.fullmatch(row["id"])
                and row["service"]==m.DOMAINS[host] and row["zone_id"]==m.ZONE,"Unapproved existing hostname identity")

def inventory(q,frontend,read=m.cloud):
    zone=m.result(read,m.ZPATH)
    require(zone.get("id")==m.ZONE and zone.get("name")=="mypkr.app" and zone.get("status")=="active"
            and zone.get("account",{}).get("id")==pub.ACCOUNT,"Unexpected staging zone")
    require(m.result(read,m.ZPATH+"/workers/routes")==[],"Unexpected zone routes")
    raw=m.result(read,m.DPATH)
    require(m.domain_map(raw)==q["domains"] and all(x.get("enabled",True) is True and x.get("previews_enabled",False) is False for x in raw),"Existing custom domains changed")
    for name,version in ((m.TARGET,frontend),(m.API,m.baseline_ids(q["previous_api"])),
                         (m.LEGACY,m.baseline_ids(q["legacy_frontend"])),(PROD,q["production"])):
        require(m.active(read,name)==version,"Worker version changed; review before continuing")
    for name in (m.TARGET,m.LEGACY):
        bindings=m.result(read,m.SCRIPTS+"/"+name+"/settings")["bindings"]
        require(len(bindings)==1 and bindings[0].get("name")=="ASSETS" and bindings[0].get("type")=="assets","Unexpected frontend binding")
    return q["domains"]

def api_baseline(q):
    settings=m.backend.settings()
    require(settings.get("PKR_RELEASE_COMMIT")==q["previous_api"]["sha"]
            and settings.get("FRONTEND_URL")==m.backend.BRANDED_FRONTEND
            and settings.get("PKR_STAGE_BRANDED_ORIGINS")=="1"
            and settings.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0"
            and all(settings.get(k)=="1" for k in m.backend.FLAGS),"Isolated staging API baseline differs")
    return settings

def branded_health(commit,read=pub.diag.read_public_json):
    require(pub.SHA.fullmatch(commit),"Exact API release required")
    data,_=read("branded-api-health")
    require(data.get("ok") is True and data.get("environment")=="staging" and data.get("staging_commit")==commit
            and data.get("release_commit")==commit,"Branded staging exact-commit health mismatch")
    require(all(data.get("offline_pilot",{}).get(k) is True for k in
                ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")),"Offline pilot features not confirmed")
    require(data.get("features",{}).get("new_paid_checkout_configured") is False,"Paid acquisition must remain disabled")

BRANDED_API_PROBE="""const assert=require('node:assert/strict');
const {verifyBackend}=require('./frontend/scripts/check-hosted-cloudflare-stage.cjs');
(async()=>{
 await verifyBackend({sha:process.argv[1],origin:'https://staging.mypkr.app',apiOrigin:'https://api-staging.mypkr.app'});
 const read=route=>fetch('https://api-staging.mypkr.app/invitations/v1'+route,{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
 const r=await read('/capabilities');assert.equal(r.status,200);assert.match(r.headers.get('cache-control')||'',/no-store/i);
 const b=await r.json();assert.equal(b.enabled,true);assert.equal(b.account_rsvp,true);
 const anon=await read('/my-games');assert.equal(anon.status,401);assert.match(anon.headers.get('cache-control')||'',/no-store/i);await anon.body?.cancel();
})().catch(()=>{process.exitCode=1});"""

def verify_branded_api(commit,run=m.cli_command):
    require(pub.SHA.fullmatch(commit),"Exact API release required")
    # The active API accepts the branded origin and deliberately rejects legacy
    # origin access. Keep the same identity, auth, CORS, OAuth and paid-checkout
    # safeguards; also ensure the already activated invitation service stays live.
    run(["node","-e",BRANDED_API_PROBE,commit],ROOT,timeout=180)

def proof(sha):
    return {"schema":1,"commit":sha,"environment":"staging","api_origin":pub.pack.BRANDED_API}

def verify_frontend(sha,previous=None,read=pub.diag.read_public_json,sleep=time.sleep,clock=time.monotonic):
    deadline=clock()+180
    while True:
        try:body,headers=read("branded-frontend-proof")
        except (RuntimeError,OSError):
            require(previous is not None and clock()<deadline,"Branded frontend unavailable")
            sleep(5);continue
        require("no-store" in headers.get("Cache-Control","").lower(),"Unexpected frontend proof cache policy")
        if body==proof(sha):return
        require(previous is not None and body==proof(previous) and clock()<deadline,
                "Unexpected frontend release identity; inspect deployment")
        sleep(5)

def publish(identity,q,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1","Protected frontend release disabled")
    require(cli.is_absolute() and cli.is_file(),"Pinned reviewed cf CLI required")
    old=m.baseline_ids(q["previous_frontend"])
    phase("branded_head",m.current,identity["sha"],token)
    phase("branded_inventory",inventory,q,old)
    before=phase("branded_api_settings",api_baseline,q)
    m.backend.schema()
    phase("hosted_frontend_proof",verify_frontend,q["previous_frontend"]["sha"])
    phase("branded_previous_health",branded_health,q["previous_api"]["sha"])
    phase("branded_existing_api_health",verify_branded_api,q["previous_api"]["sha"])
    m.backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    evidence={"schema":1,**identity,"target":m.TARGET,"previous_frontend":q["previous_frontend"],
              "previous_api":q["previous_api"],"legacy_frontend":q["legacy_frontend"],"production":q["production"],
              "domains":q["domains"],"apiUnchanged":True,"legacyFrontendUnchanged":True,"productionUnchanged":True,
              "hostedRuntimeAccepted":False,"authenticatedAcceptance":False,"commercialApproval":False,
              "paidCheckoutEnabled":False,"state":"preflight"}
    ep=work/"rollout-evidence.json";m.save(ep,evidence)
    phase("branded_frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
    m.current(identity["sha"],token)
    inventory(q,old)
    require(api_baseline(q)==before,"API settings changed")
    evidence["state"]="frontend_publish_requested";m.save(ep,evidence)
    # Only the independently restored ASSETS-only branded frontend target is published.
    phase("branded_frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision",
          "--message","PKR staging frontend "+identity["sha"],"--tag",identity["sha"]],project,True)
    new=m.active(m.cloud,m.TARGET)
    require(new!=old,"New frontend deployment not confirmed")
    evidence.update(state="frontend_published",brandedFrontend=new);m.save(ep,evidence)
    inventory(q,new)
    phase("branded_public_checks",verify_frontend,identity["sha"],q["previous_frontend"]["sha"])
    phase("branded_hosted_frontend_suite",m.cli_command,
          ["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",identity["sha"],str(output),q["previous_api"]["sha"]],ROOT,timeout=360)
    phase("branded_previous_health",branded_health,q["previous_api"]["sha"])
    phase("branded_existing_api_health",verify_branded_api,q["previous_api"]["sha"])
    m.backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    inventory(q,new)
    require(api_baseline(q)==before,"API settings changed")
    evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True,invitationPolicyEnabled=True);m.save(ep,evidence)
    print("PASS frontend-only branded update. Existing API, data bindings, domains and production retained.",flush=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"))
    p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path)
    a=p.parse_args()
    identity,q=phase("branded_context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    if a.mode=="prepare":
        require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
        identity,size,outer=phase("branded_ready",m.ready,identity,token,True)
        identity,_,_=phase("branded_restore",m.verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for key in ("sha","run","artifact","digest"):f.write(key+"="+identity[key]+"\n")
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as f:
            f.write("### Frontend-only update\nReviewed source "+identity["sha"]+"\n\nExisting branded frontend only. API, domains, production and data untouched. Protected approval required.\n")
        return
    require(a.cli is not None,"Pinned CLI required")
    identity,size,outer=phase("branded_ready",m.ready,identity,token)
    require(all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Approved package identity changed")
    identity,project,output=phase("branded_restore",m.verified_package,identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    phase("branded_preflight",publish,identity,q,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:raise SystemExit("Protected frontend update stopped. Inspect retained evidence and current Worker version; do not blindly retry.") from None
