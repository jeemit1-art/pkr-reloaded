#!/usr/bin/env python3
"""Protected, one-time branded staging handoff. Never deploy production or change data."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
sys.path.insert(0,str(ROOT/"worker/scripts"))
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

pub=load("publisher",HERE/"publish-cloudflare-stage.py")
old=load("legacy_prepare",HERE/"prepare-cloudflare-stage-request.py")
backend=load("backend",ROOT/"worker/scripts/deploy-offline-staging.py")
require=pub.require
phase=backend.phase

ZONE="2e05133f01553b43ae8a493c247994f6"
TARGET=pub.pack.BRANDED_TARGET
API=backend.WORKER
LEGACY=pub.WORKER
DOMAINS={"api-staging.mypkr.app":API,"staging.mypkr.app":TARGET}
FILE=".github/pkr-branded-stage-request.json"
WORKFLOW=".github/workflows/cloudflare-branded-stage-request.yml"
BUILD=".github/workflows/branded-stage-compatibility.yml"
ARTIFACT="pkr-cloudflare-branded-stage-package"
UUID=re.compile(r"[a-f0-9-]{36}")
# Cloudflare returned an actual 40-character hexadecimal custom-domain ID.
# Retain legacy 32-hex and canonical UUID representations; do not confuse domain IDs with Worker version IDs.
DOMAIN_ID=re.compile(r"(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})")

def exact_baseline(value):
    require(isinstance(value,dict) and set(value)=={"sha","deploymentId","versionId"}
            and pub.SHA.fullmatch(value.get("sha",""))
            and all(isinstance(value[k],str) and UUID.fullmatch(value[k]) for k in ("deploymentId","versionId")),
            "Exact reviewed rollback baseline required")
    return value

def context(env,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==pub.REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),
            "Protected exact branded stage request required")
    parent=git("rev-parse","HEAD^")
    require(pub.SHA.fullmatch(parent) and git("diff","--name-only",parent,sha)==FILE,
            "Only a new single-file request commit is allowed")
    event=read(env.get("GITHUB_EVENT_PATH",""))
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and all(event.get(k) is False for k in ("forced","deleted","created"))
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO,
            "Stale or unexpected request event")
    request=read(ROOT/FILE)
    frontend=exact_baseline(request["previous_frontend"])
    api=exact_baseline(request["previous_api"])
    require(request=={"schema":1,"operation":"initial_branded_staging_pair","branch":pub.BRANCH,
                      "base_sha":parent,"target":TARGET,"requires_environment_review":True,
                      "allow_production":False,"allow_billing":False,"domains":DOMAINS,
                      "previous_frontend":frontend,"previous_api":api},
            "Unapproved branded request contents")
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Exact source tree required")
    return {"sha":sha,"tree":tree,"previous_frontend":frontend,"previous_api":api}

def current(sha,token):
    pub.verify_ref(pub.github("/git/ref/heads/"+pub.BRANCH,token),sha)

def ready(identity,token,wait=False,allow_web_only_apk_reuse=False):
    sha=identity["sha"]
    query=urllib.parse.urlencode({"head_sha":sha,"event":"push","per_page":100})
    deadline=time.monotonic()+(2700 if wait else 0)
    while True:
        current(sha,token)
        rows=old.latest_runs(pub.github("/actions/runs?"+query,token),{BUILD},sha,"push")
        pr=pub.release.read_runs(sha,token)
        checks=old.latest_runs(pr,set(pub.release.WORKFLOWS),sha,"pull_request")
        for row in [*rows.values(),*checks.values()]:
            if row.get("status")=="completed":
                require(row.get("conclusion")=="success","A required exact candidate workflow did not pass")
        if set(rows)=={BUILD} and set(checks)==set(pub.release.WORKFLOWS) and all(
                x.get("status")=="completed" for x in [*rows.values(),*checks.values()]):
            verified=pub.release.verify_ci(pr,sha)
            from pkr_native_ci import api, full_apk, run_matches, reusable_apk, WORKFLOW as APK_WORKFLOW
            native_read=api(token)
            native_id=verified[APK_WORKFLOW]
            native_run=native_read("/actions/runs/"+str(native_id))
            require(native_run.get("id")==native_id and run_matches(native_run,sha,("pull_request",)),
                    "Exact Android workflow identity mismatch")
            native_proof=full_apk(native_run,native_read)
            if not native_proof:
                require(allow_web_only_apk_reuse,"Actual exact Android APK required")
                native_proof=reusable_apk(sha,native_read,pub.git)
                require(bool(native_proof),"No verified equivalent prior Android build; full APK required")
                print("Verified web-only APK reuse: "+json.dumps(native_proof,sort_keys=True),flush=True)
            run=str(rows[BUILD]["id"])
            pub.verify_run(rows[BUILD],{**identity,"run":run},BUILD)
            doc=pub.github("/actions/runs/"+run+"/artifacts?per_page=100",token)
            matches=[x for x in doc.get("artifacts",[]) if x.get("name")==ARTIFACT]
            require(len(matches)==1 and type(matches[0].get("id")) is int,"Exact branded artifact missing")
            result={**identity,"run":run,"artifact":str(matches[0]["id"])}
            size,outer=pub.verify_artifact(doc,result,ARTIFACT)
            return result,size,outer
        require(wait and time.monotonic()<deadline,"Exact release tests are not complete")
        pending=sorted((set(pub.release.WORKFLOWS)-set(checks)) |
            {path for path,row in checks.items() if row.get("status")!="completed"} |
            (set([BUILD])-set(rows)) |
            {path for path,row in rows.items() if row.get("status")!="completed"})
        print("Awaiting: "+", ".join(path.rsplit("/",1)[-1] for path in pending),flush=True)
        time.sleep(20)

def verified_package(identity,size,outer,token,work,expected_digest=None):
    work.mkdir()
    archive=work/"reviewed.zip"
    pub.download(identity,token,archive,size,outer)
    with tempfile.TemporaryDirectory(prefix="pkr-branded-inspect-",dir=work) as temporary:
        pkg=Path(temporary)/"package"
        pub.extract_verified_zip(archive,pkg,size,outer)
        manifest=pub.restore.checked_json(pkg/"manifest.json",8*1024*1024)
        digest=manifest.get("archiveSha256","")
        require(pub.HASH.fullmatch(digest) and (expected_digest is None or digest==expected_digest),
                "Reviewed inner archive hash differs")
    result={**identity,"digest":digest}
    project,output=pub.restore_project(archive,work/"verified",result,size,outer,profile="branded")
    return result,project,output

def cloud(method,path,body=None):
    # Fixed account and zone only. No secret readout, redirects or arbitrary URLs.
    token=os.environ.get("CLOUDFLARE_API_TOKEN","")
    require(bool(token) and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==pub.ACCOUNT,
            "Dedicated staging credential and exact account required")
    request=urllib.request.Request("https://api.cloudflare.com/client/v4"+path,method=method,
        headers={"Authorization":"Bearer "+token,"Content-Type":"application/json","Cache-Control":"no-cache"},
        data=None if body is None else json.dumps(body).encode())
    value,_=backend.get_json(request)
    require(value.get("success") is True,"Cloudflare request not confirmed")
    return value

ACCOUNT="/accounts/"+pub.ACCOUNT
ZPATH="/zones/"+ZONE
DPATH=ACCOUNT+"/workers/domains"
SCRIPTS=ACCOUNT+"/workers/scripts"
def result(read,path):
    return read("GET",path)["result"]

def domain_map(rows):
    require(isinstance(rows,list) and all(isinstance(x,dict) for x in rows),"Incomplete custom domain list")
    mapping={}
    for row in rows:
        host=row.get("hostname")
        require(isinstance(host,str) and host not in mapping and isinstance(row.get("id"),str)
                and isinstance(row.get("service"),str),"Unexpected custom domain identity")
        mapping[host]={"id":row["id"],"service":row["service"],"zone_id":row.get("zone_id")}
    return mapping

def assert_dns_clear(rows,hosts):
    require(isinstance(rows,list) and all(isinstance(x.get("name"),str) for x in rows),"Incomplete DNS inventory")
    for row in rows:
        name=row["name"].lower().rstrip(".")
        require(name not in hosts and not (name.startswith("*.") and any(h.endswith(name[1:]) for h in hosts)),
                "Conflicting DNS record; no override or deletion allowed")

def dns_clear(read,hosts):
    doc=read("GET",ZPATH+"/dns_records?per_page=100")
    rows=doc["result"]
    require(isinstance(rows,list) and doc.get("result_info",{}).get("total_count")==len(rows),
            "Incomplete DNS record inventory")
    assert_dns_clear(rows,hosts)

def active(read,worker):
    rows=result(read,SCRIPTS+"/"+worker+"/deployments")["deployments"]
    require(isinstance(rows,list) and bool(rows),"Missing current Worker deployment")
    row=rows[0]
    versions=row.get("versions",[])
    require(len(versions)==1 and versions[0].get("percentage")==100,"Unexpected traffic split")
    value={"deploymentId":row.get("id"),"versionId":versions[0].get("version_id")}
    require(all(isinstance(x,str) and UUID.fullmatch(x) for x in value.values()),"Invalid active deployment identity")
    return value

def baseline_ids(baseline):
    return {k:baseline[k] for k in ("deploymentId","versionId")}

def inventory(identity,read=cloud):
    zone=phase("branded_zone",result,read,ZPATH)
    require(zone.get("id")==ZONE and zone.get("name")=="mypkr.app" and zone.get("status")=="active"
            and zone.get("account",{}).get("id")==pub.ACCOUNT,"Wrong or inactive zone")
    phase("branded_dns",dns_clear,read,set(DOMAINS))
    require(phase("branded_routes",result,read,ZPATH+"/workers/routes")==[],"Unexpected existing zone routes; review first")
    domains=phase("branded_domains",lambda:domain_map(result(read,DPATH)))
    require(not any(h in domains for h in DOMAINS) and not any(
        row["service"]==TARGET for row in domains.values()),"Branded domain already assigned; review first")
    require(not any(h.startswith("*.") and any(x.endswith(h[1:]) for x in DOMAINS) for h in domains),
            "Conflicting wildcard Worker domain")
    workers=phase("branded_workers",result,read,SCRIPTS)
    require(isinstance(workers,list) and len(workers)<100,"Complete Worker inventory required")
    names=[x.get("id") for x in workers]
    require(all(names.count(n)==1 for n in ("pkr-reloaded-worker",API,LEGACY)) and TARGET not in names,
            "Unexpected Worker inventory; no replacement of an existing branded Worker")
    require(phase("branded_legacy_version",active,read,LEGACY)==baseline_ids(identity["previous_frontend"])
            and phase("branded_api_version",active,read,API)==baseline_ids(identity["previous_api"]),"Staging deployment changed; review again")
    legacy=phase("branded_legacy_bindings",lambda:result(read,SCRIPTS+"/"+LEGACY+"/settings")["bindings"])
    require(len(legacy)==1 and legacy[0].get("name")=="ASSETS" and legacy[0].get("type")=="assets",
            "Unexpected legacy frontend binding")
    return domains

def require_unchanged(read,expected):
    require(domain_map(result(read,DPATH))==expected,"Custom domains changed; stop without retry")

def attach(read,host,expected):
    require(host in DOMAINS and host not in expected,"Unapproved domain mutation")
    require_unchanged(read,expected)
    dns_clear(read,{host})
    row=read("PUT",DPATH,{"hostname":host,"service":DOMAINS[host],"zone_id":ZONE})["result"]
    require(row.get("hostname")==host and row.get("service")==DOMAINS[host]
            and row.get("zone_id")==ZONE and isinstance(row.get("id"),str)
            and DOMAIN_ID.fullmatch(row["id"]),"Domain attachment not confirmed")
    new={**expected,host:{"id":row["id"],"service":DOMAINS[host],"zone_id":ZONE}}
    require_unchanged(read,new)
    return new

def save(path,data):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,indent=2)+"\n")
    tmp.replace(path)

def cli_command(command,cwd,credentialed=False,timeout=600):
    env={"PATH":os.environ.get("PATH",""),"HOME":os.environ.get("HOME",""),"CI":"true"}
    if credentialed:
        for key in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_ACCOUNT_ID"):
            env[key]=os.environ[key]
    p=subprocess.run(command,cwd=cwd,env=env,capture_output=True,text=True,timeout=timeout)
    require(p.returncode==0,"Reviewed command did not complete; inspect state before retry")

def wait_public(kind,check):
    deadline=time.monotonic()+180
    while True:
        try:
            body,headers=pub.diag.read_public_json(kind)
        except (RuntimeError,OSError):
            require(time.monotonic()<deadline,"Branded endpoint not ready; no mutation retry")
            time.sleep(10)
            continue
        check(body,headers)
        return

def publish(identity,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1","Protected staging publisher is disabled")
    phase("branded_cli",require,cli.is_absolute() and cli.is_file(),"Reviewed pinned cf CLI required")
    phase("branded_head",current,identity["sha"],token)
    domains=phase("branded_inventory",inventory,identity)
    before=phase("branded_api_settings",backend.settings)
    phase("branded_settings_match",require,before.get("FRONTEND_URL")==backend.CLOUDFLARE_FRONTEND
            and before.get("PKR_STAGE_BRANDED_ORIGINS") in (None,"0")
            and before.get("PKR_RELEASE_COMMIT")==identity["previous_api"]["sha"]
            and before.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Unexpected previous isolated API settings")
    backend.schema()
    phase("hosted_frontend_proof",backend.verify_cloudflare_frontend,identity["previous_frontend"]["sha"])
    phase("branded_previous_health",backend.health,identity["previous_api"]["sha"])
    phase("backend_config",backend.command,"node","scripts/check-staging-config.mjs")
    cfg=phase("branded_config",backend.validate_config,(backend.ROOT/"wrangler.staging.toml").read_text(),identity["sha"],
                               backend.BRANDED_FRONTEND,branded=True)
    evidence={"schema":1,**identity,"target":TARGET,"domainsBefore":domains,"createdDomains":{},
              "legacyFrontendUnchanged":True,"hostedRuntimeAccepted":False,"authenticatedAcceptance":False,
              "commercialApproval":False,"paidCheckoutEnabled":False,"state":"preflight"}
    ep=work/"rollout-evidence.json"
    save(ep,evidence)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-branded-stage-",dir=backend.ROOT,delete=False) as f:
        f.write(cfg)
        config=Path(f.name)
    try:
        with tempfile.TemporaryDirectory() as temp:
            phase("worker_dry_run",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,
                            "--keep-vars","--dry-run","--outdir",temp)
        phase("branded_frontend_dry_run",cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
        current(identity["sha"],token)
        require(inventory(identity)==domains and backend.settings()==before,"Staging baseline changed before mutation")
        evidence["state"]="frontend_publish_requested"
        save(ep,evidence)
        phase("branded_frontend_publish",cli_command,[str(cli),"deploy","--prebuilt","--no-provision","--message",
                     "PKR branded staging "+identity["sha"],"--tag",identity["sha"]],project,True)
        frontend_version=active(cloud,TARGET)
        bindings=result(cloud,SCRIPTS+"/"+TARGET+"/settings")["bindings"]
        require(len(bindings)==1 and bindings[0].get("name")=="ASSETS" and bindings[0].get("type")=="assets",
                "Unexpected branded frontend binding")
        require_unchanged(cloud,domains)
        evidence.update(state="frontend_published",brandedFrontend=frontend_version)
        save(ep,evidence)
        current(identity["sha"],token)
        require(active(cloud,API)==baseline_ids(identity["previous_api"]) and backend.settings()==before
                and active(cloud,LEGACY)==baseline_ids(identity["previous_frontend"]),"Staging changed before API mutation")
        evidence["state"]="api_publish_requested"
        save(ep,evidence)
        phase("branded_api_publish",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars")
        after=backend.settings()
        require(all(after.get(k)=="1" for k in backend.FLAGS)
                and after.get("PKR_RELEASE_COMMIT")==identity["sha"]
                and after.get("FRONTEND_URL")==backend.BRANDED_FRONTEND
                and after.get("PKR_STAGE_BRANDED_ORIGINS")=="1"
                and after.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Branded API configuration not confirmed")
        new_api=active(cloud,API)
        require(new_api!=baseline_ids(identity["previous_api"]),"API version did not change")
        evidence.update(state="api_published",brandedApi=new_api)
        save(ep,evidence)
        backend.health(identity["sha"])
        for host in DOMAINS:
            current(identity["sha"],token)
            require(active(cloud,API)==new_api and active(cloud,TARGET)==frontend_version
                    and active(cloud,LEGACY)==baseline_ids(identity["previous_frontend"]),"Worker baseline changed before domain attachment")
            evidence["state"]="attachment_requested:"+host
            save(ep,evidence)
            expected=phase("branded_attach_api" if host=="api-staging.mypkr.app" else "branded_attach_frontend",attach,cloud,host,domains)
            evidence["createdDomains"][host]=expected[host]
            domains=expected
            evidence["state"]="attached:"+host
            save(ep,evidence)
        def check_api(body,headers):
            require(body.get("ok") is True and body.get("environment")=="staging"
                    and body.get("release_commit")==identity["sha"] and body.get("staging_commit")==identity["sha"]
                    and body.get("features",{}).get("new_paid_checkout_configured") is False,"Wrong branded API health")
        def check_frontend(body,headers):
            require(body=={"schema":1,"commit":identity["sha"],"environment":"staging","api_origin":pub.pack.BRANDED_API}
                    and "no-store" in headers.get("Cache-Control","").lower(),"Wrong branded frontend proof")
        wait_public("branded-api-health",check_api)
        wait_public("branded-frontend-proof",check_frontend)
        # Both pairs: legacy API must continue to serve legacy frontend; branded API its own.
        cli_command(["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",identity["sha"],str(output),identity["sha"]],ROOT,timeout=360)
        cli_command(["node","-e","require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1]}).catch(()=>{process.exitCode=1})",identity["sha"]],ROOT,timeout=180)
        backend.verify_cloudflare_frontend(identity["previous_frontend"]["sha"])
        require(active(cloud,LEGACY)==baseline_ids(identity["previous_frontend"]),"Legacy frontend changed")
        require_unchanged(cloud,domains)
        evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True)
        save(ep,evidence)
        print("PASS branded and legacy staging pairs. Signed-in acceptance still required.",flush=True)
    finally:
        config.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"))
    p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path)
    a=p.parse_args()
    identity=phase("branded_context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    if a.mode=="prepare":
        require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
        identity,size,outer=phase("branded_ready",ready,identity,token,True)
        identity,_,_=phase("branded_restore",verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for key in ("sha","run","artifact","digest"):
                f.write(key+"="+identity[key]+"\n")
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as f:
            f.write("### Branded staging release review\nExact candidate: "+identity["sha"]+"\n\nArchive SHA-256: "+identity["digest"]+
                    "\n\nTen PR workflows and branded push build passed. Separate branded frontend, isolated API and two staging custom domains only. Existing frontend retained; no production, billing or database changes. Protected approval required.\n")
        return
    require(a.cli is not None,"Pinned cf CLI required")
    identity,size,outer=phase("branded_ready",ready,identity,token)
    phase("branded_package_identity",require,identity["sha"]==os.environ.get("EXPECTED_COMMIT")
            and identity["run"]==os.environ.get("BUILD_RUN_ID") and identity["artifact"]==os.environ.get("BUILD_ARTIFACT_ID")
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Approved package identity changed")
    identity,project,output=phase("branded_restore",verified_package,identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    phase("branded_preflight",publish,identity,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:
        main()
    except Exception:
        raise SystemExit("Protected branded staging stopped. Inspect retained rollback evidence and provider state; do not retry an uncertain mutation.") from None
