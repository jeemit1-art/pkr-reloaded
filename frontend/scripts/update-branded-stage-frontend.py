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
PROD="pkr-reloaded-worker"
PROD_FRONTEND="pkr-reloaded-frontend"
LIVE_DOMAINS={**m.DOMAINS,"mypkr.app":PROD_FRONTEND}
PROD_DB="e21a4823-ef28-496a-9f49-fa3e04dc73bf"
PROD_KV="35132989116243c6b9a79f7a8151e328"
BATCH12_FLAGS=("PKR_NOTIFICATION_DELIVERY_V2","PKR_PAYMENT_HISTORY_V1")
BATCH12_TABLES=("pkr_notification_delivery_daily","pkr_reminder_dispatch",
                "pkr_payment_event_details","pkr_payment_reminder_observations")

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
    require(paths in ({FILE},BOOTSTRAP),"Only reviewed update request/control files allowed")
    event=read(env.get("GITHUB_EVENT_PATH",""))
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and all(event.get(k) is False for k in ("forced","deleted","created"))
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO,"Stale request")
    q=read(ROOT/FILE)
    validate_request(q,parent)
    if q["schema"] in (2,3):
        require(paths=={FILE},"Post-cutover release requires a separate request-only commit")
    # Frontend-only release is not allowed to conceal an API runtime/config change.
    require(not git("diff","--name-only",q["previous_api"]["sha"],sha,"--",
        "worker/src","worker/package.json","worker/package-lock.json","worker/wrangler.staging.toml","worker/migrations"),
        "API source/config differs from deployed release; separate coordinated review required")
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Invalid exact tree")
    return {"sha":sha,"tree":tree},q

def validate_request(q,parent):
    require(isinstance(q,dict) and type(q.get("schema")) is int and q["schema"] in (1,2,3),
            "Unknown frontend release request schema")
    modern=q["schema"] in (2,3)
    expected={"schema","operation","base_sha","branch","target","requires_environment_review",
             "allow_production","allow_api_publish","allow_billing","allow_domain_changes","previous_frontend",
             "previous_api","legacy_frontend","production","domains"}
    if modern:expected|={"production_frontend","allow_database_changes"}
    require(set(q)==expected,"Unexpected request fields")
    require(q["operation"]=="update_existing_branded_frontend_only" and q["base_sha"]==parent
            and q["branch"]==pub.BRANCH and q["target"]==m.TARGET and q["requires_environment_review"] is True
            and all(q[k] is False for k in ("allow_production","allow_api_publish","allow_billing","allow_domain_changes")),
            "Unapproved frontend update scope")
    if modern:
        require(q["allow_database_changes"] is False,"Database changes are not permitted")
        m.exact_baseline(q["production_frontend"])
    for k in ("previous_frontend","previous_api","legacy_frontend"):m.exact_baseline(q[k])
    prod=q["production"]
    if q["schema"]==3:
        # A frontend-only production release does not update the API source.
        # Pin its independent immutable release SHA and both provider IDs.
        m.exact_baseline(prod)
    else:
        require(set(prod)=={"deploymentId","versionId"} and all(isinstance(v,str) and m.UUID.fullmatch(v) for v in prod.values()),"Invalid production rollback reference")
    domains=LIVE_DOMAINS if modern else m.DOMAINS
    require(set(q["domains"])==set(domains),"Exact existing hostnames required")
    for host,row in q["domains"].items():
        require(set(row)=={"id","service","zone_id"} and isinstance(row["id"],str) and m.DOMAIN_ID.fullmatch(row["id"])
                and row["service"]==domains[host] and row["zone_id"]==m.ZONE,"Unapproved existing hostname identity")

def active_bindings(read,name,version):
    # Script settings may describe an inactive upload. Inspect only the
    # immutable version that actually serves 100% of traffic.
    detail=m.result(read,m.SCRIPTS+"/"+name+"/versions/"+version["versionId"])
    require(detail.get("id")==version["versionId"],"Unexpected active Worker version")
    rows=detail.get("resources",{}).get("bindings")
    require(isinstance(rows,list) and all(isinstance(b,dict) and isinstance(b.get("name"),str) for b in rows)
            and len(rows)==len({b["name"] for b in rows}),"Incomplete or duplicate active bindings")
    require(m.active(read,name)==version,"Worker moved during active binding review")
    return rows

def verify_api_bindings(rows,environment,source):
    by={b["name"]:b for b in rows}
    db,kv=(m.backend.DB,m.backend.KV) if environment=="staging" else (PROD_DB,PROD_KV)
    require(by.get("DB",{}).get("type")=="d1" and by["DB"].get("id")==db
            and by.get("KV",{}).get("type")=="kv_namespace" and by["KV"].get("namespace_id")==kv,
            "Unexpected active API data bindings")
    plain={b["name"]:b.get("text") for b in rows if b.get("type")=="plain_text"}
    require(plain.get("PKR_ENV")==environment and plain.get("PKR_RELEASE_COMMIT")==source,
            "Unexpected active API release identity")
    if environment=="staging":
        m.backend.verify_secret_bindings(rows)
        require(plain.get("FRONTEND_URL")==m.backend.BRANDED_FRONTEND
                and plain.get("PKR_STAGE_BRANDED_ORIGINS")=="1"
                and plain.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0"
                and all(plain.get(k)=="1" for k in (*m.backend.FLAGS,*BATCH12_FLAGS)),
                "Existing isolated staging capabilities not confirmed")
    else:
        require(plain.get("FRONTEND_URL")=="https://mypkr.app","Unexpected production frontend origin")

def inventory(q,frontend,read=m.cloud):
    zone=m.result(read,m.ZPATH)
    require(zone.get("id")==m.ZONE and zone.get("name")=="mypkr.app" and zone.get("status")=="active"
            and zone.get("account",{}).get("id")==pub.ACCOUNT,"Unexpected staging zone")
    require(m.result(read,m.ZPATH+"/workers/routes")==[],"Unexpected zone routes")
    raw=m.result(read,m.DPATH)
    require(m.domain_map(raw)==q["domains"] and all(x.get("enabled",True) is True and x.get("previews_enabled",False) is False for x in raw),"Existing custom domains changed")
    modern=q["schema"] in (2,3)
    versions={m.TARGET:frontend,m.API:m.baseline_ids(q["previous_api"]),
              m.LEGACY:m.baseline_ids(q["legacy_frontend"]),
              PROD:m.baseline_ids(q["production"]) if q["schema"]==3 else q["production"]}
    if modern:versions[PROD_FRONTEND]=m.baseline_ids(q["production_frontend"])
    for name,version in versions.items():
        require(m.active(read,name)==version,"Worker version changed; review before continuing")
    for name in (m.TARGET,m.LEGACY,PROD_FRONTEND) if modern else (m.TARGET,m.LEGACY):
        bindings=active_bindings(read,name,versions[name]) if modern else m.result(read,m.SCRIPTS+"/"+name+"/settings")["bindings"]
        require(len(bindings)==1 and bindings[0].get("name")=="ASSETS" and bindings[0].get("type")=="assets","Unexpected frontend binding")
    if modern:
        verify_api_bindings(active_bindings(read,m.API,versions[m.API]),"staging",q["previous_api"]["sha"])
        prod_api_sha=q["production"]["sha"] if q["schema"]==3 else q["production_frontend"]["sha"]
        verify_api_bindings(active_bindings(read,PROD,versions[PROD]),"production",prod_api_sha)
    for name,version in versions.items():
        require(m.active(read,name)==version,"Worker version changed during inventory")
    return q["domains"]

def batch12_schema(read=m.backend.api):
    # Read-only SELECT on the isolated, already migrated staging database.
    # Never create tables, update rows or read player/financial records.
    names=",".join("'"+n+"'" for n in BATCH12_TABLES)
    result=read("POST","/d1/database/"+m.backend.DB+"/query",
                {"sql":"SELECT name,type FROM sqlite_master WHERE name IN ("+names+")"})
    rows=[(row["name"],row["type"]) for item in result for row in item.get("results",[])]
    require(sorted(rows)==sorted((name,"table") for name in BATCH12_TABLES),
            "Existing Batches 1-2 staging tables not confirmed; no migration allowed")

def api_baseline(q):
    settings=m.backend.settings()
    require(settings.get("PKR_RELEASE_COMMIT")==q["previous_api"]["sha"]
            and settings.get("FRONTEND_URL")==m.backend.BRANDED_FRONTEND
            and settings.get("PKR_STAGE_BRANDED_ORIGINS")=="1"
            and settings.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0"
            and all(settings.get(k)=="1" for k in m.backend.FLAGS),"Isolated staging API baseline differs")
    return settings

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
    if q["schema"] in (2,3):phase("existing_batch12_schema",batch12_schema)
    phase("hosted_frontend_proof",verify_frontend,q["previous_frontend"]["sha"])
    phase("branded_previous_health",m.backend.health,q["previous_api"]["sha"])
    m.backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    evidence={"schema":1,**identity,"target":m.TARGET,"previous_frontend":q["previous_frontend"],
              "previous_api":q["previous_api"],"legacy_frontend":q["legacy_frontend"],"production":q["production"],
              "domains":q["domains"],"apiUnchanged":True,"legacyFrontendUnchanged":True,"productionUnchanged":True,
              "hostedRuntimeAccepted":False,"authenticatedAcceptance":False,"commercialApproval":False,
              "paidCheckoutEnabled":False,"state":"preflight"}
    if q["schema"] in (2,3):
        evidence["productionFrontend"]=q["production_frontend"]
        evidence["databaseChangesAllowed"]=False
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
    phase("branded_legacy_api_suite",m.cli_command,["node","-e",
          "require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1]}).catch(()=>{process.exitCode=1})",q["previous_api"]["sha"]],ROOT,timeout=180)
    m.backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    inventory(q,new)
    require(api_baseline(q)==before,"API settings changed")
    if q["schema"] in (2,3):phase("unchanged_batch12_schema",batch12_schema)
    evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True);m.save(ep,evidence)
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
