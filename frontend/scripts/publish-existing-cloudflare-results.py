#!/usr/bin/env python3
"""Protected publication recovery for already verified notification and payment packages.
Reuse the exact restored candidate packages. Never run migrations, edit DNS,
change billing, write D1 records, or replace any credential. Keep the migration
workflow disabled. A failed check stops; no automatic data restore or retry.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import tomllib
import urllib.error
import urllib.request

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
import importlib.util
spec=importlib.util.spec_from_file_location("existing_release",HERE/"publish-cloudflare-production.py")
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
m=p.m
pub=p.pub
backend=m.backend
require=p.require
f=p.load("final_parity",HERE/"update-branded-stage-final-parity.py")
r=p.load("production_backup",ROOT/"worker/scripts/deploy-settlement-v2-production.py")
FILES={"frontend/scripts/publish-existing-cloudflare-results.py",".github/workflows/pkr-existing-cloudflare-results-release.yml"}
WORKFLOW=".github/workflows/pkr-existing-cloudflare-results-release.yml"
STAGE_SOURCE="220ae6f0e6225ef28ddc9e2e37ad2d374de9fcce"
STAGE_PARENT="092ff9146acf3faeb2f05d97c7a88e404f173835"
STAGE_TREE="149a21a6357562e5facc68f3d03f403066332440"
NOTIFICATION_TEST_SOURCE="fa2dbe472d9b1a46c0c778f04113b38f910ea8ff"
PROD_PARENT="95fcb9abfd8450fa384065883b2aec72c806c28b"
STAGE_DELTA=set() # Control-only recovery; reuse the combined source package.
# Reuse the independently restored exact main package. The recovery merge
# may alter only the two reviewed publication controls, not app source.
PROD_SOURCE=PROD_PARENT
PROD_TREE="8f9370ff6e3addd63c69101040934a151da67fb3"
APP_FILES=set([".github/workflows/pkr-notification-readiness.yml","frontend-clean/app/device-alert-state.ts","frontend-clean/app/device-alerts.tsx","frontend-clean/app/workspace.tsx","frontend-clean/tests/device-alert-state.cjs","native/App.tsx","worker/src/routes/events.ts","worker/src/routes/push-self-test.test.ts"])
SHARED_FILES=set([".github/scripts/pkr-ci-plan.cjs",".github/workflows/pkr-notification-readiness.yml",".github/workflows/responsive-browser.yml","frontend-clean/app/device-alert-state.ts","frontend-clean/app/device-alerts.tsx","frontend-clean/app/payments.tsx","frontend-clean/app/workspace.tsx","frontend-clean/production/browser.cjs","frontend-clean/reference/README.md","frontend-clean/reference/runtime-adaptations.css","frontend-clean/tests/device-alert-state.cjs","frontend/src/app/payments/payment-workspace.css","frontend/tests/payments-redesign-browser.cjs","frontend/tests/viewport-smoke.cjs","native/App.tsx","worker/src/routes/events.ts","worker/src/routes/push-self-test.test.ts"])
STAGE_BUILD={}
STAGE_ZIP=""
PROD_BUILD={}
OLD_STAGE="c72cb92cde017465ea6e6db78d83b94951a6584e"
OLD_PROD="87cc2a3eff0ab9eb7a098a6401bd2d59592adb41"
NAMES={"staging":(m.API,m.TARGET),"production":(p.API,p.TARGET)}
BASELINES={
 m.API:{"deploymentId":"c7b6986e-622a-4ce3-8b42-196058b66936","versionId":"4c82c094-e5de-4b37-b882-18260e537667"},
 m.TARGET:{"deploymentId":"bb410ce7-b82f-48a5-beb6-e4de99dd319a","versionId":"cca8cf0a-eb16-4a8c-b0f6-ae93c153843a"},
 p.API:{"deploymentId":"ec343986-296b-4605-96bd-c4748d30fd20","versionId":"bd5e4f32-e222-48f0-a4e1-ce377191c8d6"},
 p.TARGET:{"deploymentId":"b7e7643b-c545-4990-9c62-999331a6f336","versionId":"9c1f3ddc-422e-4fc1-a461-3f07026d72ed"},
}
DOMAINS={
 "api-staging.mypkr.app":{"id":"d29b73eb9b213b54d88909b7a525dff3e95d444d","service":m.API,"zone_id":m.ZONE},
 "staging.mypkr.app":{"id":"e0e929c4ee6270974c49dcfada6a71e1f81e2e6e","service":m.TARGET,"zone_id":m.ZONE},
 "mypkr.app":{"id":"13e38393350ed6943308902b28f882225db0649e","service":p.TARGET,"zone_id":m.ZONE},
}
DB={"staging":"03577857-fc94-49ed-bd1b-5cd658aa0978","production":"e21a4823-ef28-496a-9f49-fa3e04dc73bf"}
KV={"staging":"9e86adbcfb5d4817a32dfd4482d3dbf9","production":"35132989116243c6b9a79f7a8151e328"}
RUNTIME_DIFF=set(["worker/src/routes/events.ts","worker/src/routes/push-self-test.test.ts"]) # Exact self-test route and regression only.
def checked(label,fn,*args,**kwargs):
    print("PKR_CODE_ONLY "+label+" START",flush=True)
    try: result=fn(*args,**kwargs)
    except Exception as exc:
        print("PKR_CODE_ONLY "+label+" FAIL "+type(exc).__name__,flush=True)
        raise
    print("PKR_CODE_ONLY "+label+" PASS",flush=True)
    return result
def mode_values(mode):
    require(mode in NAMES,"Unknown release environment")
    return ((STAGE_SOURCE,STAGE_TREE,OLD_STAGE,pub.REF) if mode=="staging" else (PROD_SOURCE,PROD_TREE,OLD_PROD,"refs/heads/main"))
def guard_scope(mode,paths,worker_paths,parent,tree):
    source,expected_tree,_,_=mode_values(mode)
    require(parent==(STAGE_PARENT if mode=="staging" else PROD_PARENT) and tree==expected_tree,"Reviewed source or parent moved")
    require(set(paths)==FILES,"Unexpected recovery control scope")
    require(set(worker_paths)==RUNTIME_DIFF,"Unexpected Worker, migration, dependency or config change")
def context(mode,env,check_switch=True):
    source,tree,old,ref=mode_values(mode)
    sha=env.get("GITHUB_SHA")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_REF")==ref
            and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+ref
            and pub.SHA.fullmatch(sha or "") and pub.git("rev-parse","HEAD")==sha
            and not pub.git("status","--porcelain","--untracked-files=no"),"Protected exact request required")
    event=pub.read_request_json(env["GITHUB_EVENT_PATH"])
    parent=pub.git("rev-parse","HEAD^")
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==ref
            and all(event.get(k) is False for k in ("forced","created","deleted"))
            and (event.get("repository") or {}).get("id")==pub.REPO_ID,"Stale request")
    require(set(pub.git("diff","--name-only",source,sha).splitlines())==FILES,"Recovery must reuse exact reviewed application source")
    if mode=="production":
        require(pub.git("rev-parse",STAGE_SOURCE+"^{tree}")==STAGE_TREE,"Reviewed stage source changed")
        require(not pub.git("diff","--name-only",STAGE_SOURCE,source,"--",*sorted(SHARED_FILES)),"Production combined source differs from reviewed staging")
    guard_scope(mode,pub.git("diff","--name-only",STAGE_PARENT if mode=="staging" else PROD_PARENT,sha).splitlines(),
                pub.git("diff","--name-only",old,source,"--","worker/src","worker/migrations","worker/package.json","worker/package-lock.json","worker/wrangler.toml","worker/wrangler.staging.toml").splitlines(),
                parent,pub.git("rev-parse",source+"^{tree}"))
    if check_switch:
        require(env.get("PKR_MIGRATION_ENABLED")=="0" if mode=="production" else env.get("PKR_STAGE_ENABLED")=="1","Existing release switch does not permit this operation")
    return sha
def current(mode,head,token):
    _,_,_,ref=mode_values(mode)
    doc=pub.github("/git/ref/heads/"+ref.removeprefix("refs/heads/"),token)
    require(doc.get("ref")==ref and doc.get("object",{}).get("sha")==head,"Protected branch moved")
def restore(mode,token,work):
    if mode=="production":
        project,_=p.restore(PROD_BUILD,token,work)
        return project,project/".cloudflare/output/v1"
    q=STAGE_BUILD
    run=pub.github("/actions/runs/"+q["run"],token)
    pub.verify_run(run,q,m.BUILD)
    jobs=pub.github("/actions/runs/"+q["run"]+"/jobs?per_page=100",token)
    require(jobs.get("total_count")==2 and {x["name"] for x in jobs["jobs"]}=={"stage-boundary","branded-local-runtime"}
            and all(x["conclusion"]=="success" and x["head_sha"]==q["sha"] for x in jobs["jobs"]),"Exact branded build tests required")
    size,outer=pub.verify_artifact(pub.github("/actions/runs/"+q["run"]+"/artifacts?per_page=100",token),q,m.ARTIFACT)
    require(outer==STAGE_ZIP,"Branded package digest changed")
    _,project,output=m.verified_package(q,size,outer,token,work)
    return project,output
def active(name):
    return m.active(m.cloud,name)
def routes():
    domains,dns=p.routing()
    require(domains==DOMAINS,"Custom domains changed")
    return domains,dns
def version_config(value,expected_id):
    require(value.get("id")==expected_id,"Unexpected version metadata")
    resources=value["resources"]
    result={**resources["script_runtime"],"bindings":resources["bindings"]}
    rows=result["bindings"]
    require(isinstance(rows,list) and len({b["name"] for b in rows})==len(rows),"Duplicate version bindings")
    return result
def settings(name):
    # The script settings endpoint describes the latest upload, which can
    # differ from the active version after a successful code rollback.
    deployment=active(name)
    value=m.result(m.cloud,m.SCRIPTS+"/"+name+"/versions/"+deployment["versionId"])
    result=version_config(value,deployment["versionId"])
    require(active(name)==deployment,"Active deployment moved while reading bindings")
    return result
def latest_settings(name):
    value=m.result(m.cloud,m.SCRIPTS+"/"+name+"/settings")
    rows=value["bindings"]
    require(isinstance(rows,list) and len({b["name"] for b in rows})==len(rows),"Duplicate latest bindings")
    return value
KNOWN_STAGE_ROLLBACKS={"e2799c0e-8fac-464a-a525-05906c315ccc":NOTIFICATION_TEST_SOURCE,"ffa2f804-27b5-492f-b722-23a867c1c55c":STAGE_SOURCE}
def known_inheritance(mode,before,latest,latest_id,active_id):
    # Wrangler inherits from the most recently uploaded version. Only the
    # specifically observed, already rolled-back staging release may differ
    # from the active version, and ONLY in its plain release identifier.
    sig=api_signature(before)
    new=api_signature(latest)
    require(before.get("compatibility_date")==latest.get("compatibility_date")
            and sorted(before.get("compatibility_flags",[]))==sorted(latest.get("compatibility_flags",[])),
            "Latest version runtime differs from active")
    if latest_id==active_id:
        require(new==sig,"Latest version bindings differ from active")
        return
    require(mode=="staging" and active_id=="4c82c094-e5de-4b37-b882-18260e537667"
            and latest_id in KNOWN_STAGE_ROLLBACKS,"Unexpected inactive upload")
    wanted=[{**b,"text":KNOWN_STAGE_ROLLBACKS[latest_id]} if b["name"]=="PKR_RELEASE_COMMIT" and b["type"]=="plain_text" else b for b in sig]
    require(new==wanted,"Unexpected inherited binding change")
def verify_inheritance(mode,name,before):
    baseline=active(name)
    versions=m.result(m.cloud,m.SCRIPTS+"/"+name+"/versions?per_page=5")
    items=versions["items"]
    require(isinstance(items,list) and bool(items) and all(type(x.get("number")) is int for x in items),"Latest version unavailable")
    latest_id=max(items,key=lambda x:x["number"])["id"]
    latest=latest_settings(name)
    version=version_config(m.result(m.cloud,m.SCRIPTS+"/"+name+"/versions/"+latest_id),latest_id)
    require(api_signature(latest)==api_signature(version),"Latest script and version binding inventories differ")
    known_inheritance(mode,before,latest,latest_id,baseline["versionId"])
    require(active(name)==baseline,"Active deployment moved during inheritance check")
    return latest_id
def api_signature(value):
    # Secret values are never read or printed. Keep the complete set of
    # binding types and all non-secret values in process memory.
    return sorted([{"name":b["name"],"type":b["type"],**({"text":b.get("text")} if b["type"]=="plain_text" else {}),
                    **({"id":b.get("id")} if b["type"]=="d1" else {}),
                    **({"namespace_id":b.get("namespace_id")} if b["type"]=="kv_namespace" else {})}
                    for b in value["bindings"]],key=lambda b:b["name"])
def frontend_binding(name):
    b=settings(name)["bindings"]
    require(len(b)==1 and b[0].get("name")=="ASSETS" and b[0].get("type")=="assets","Unexpected website binding")
def config(mode,source,old,before):
    by={x["name"]:x for x in before["bindings"]}
    plain={k:v["text"] for k,v in by.items() if v["type"]=="plain_text"}
    require(by["DB"]["id"]==DB[mode] and by["KV"]["namespace_id"]==KV[mode] and plain.get("PKR_ENV")==mode
            and plain.get("PKR_RELEASE_COMMIT")==old and plain.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Wrong API data or release identity")
    for key in ("GOOGLE_CLIENT_SECRET","JWT_SECRET","PKR_CONTACT_KEY"):
        require(by[key]["type"]=="secret_text","Existing credential missing")
    expected={**plain,"PKR_RELEASE_COMMIT":source}
    if mode=="staging":
        backend.verify_secret_bindings(before["bindings"])
        raw,expected=f.worker_config(source,plain)
    else:
        p.host.verify_bindings(before["bindings"])
        require(plain.get("PKR_HOST_FEATURES_APPROVED_COMMIT")==old,"Production host approval moved")
        expected["PKR_HOST_FEATURES_APPROVED_COMMIT"]=source
        raw=(ROOT/"worker/wrangler.toml").read_text()
    cfg=tomllib.loads(raw)
    api,_=NAMES[mode]
    require(cfg["name"]==api and cfg["account_id"]==pub.ACCOUNT
            and cfg["d1_databases"][0]["database_id"]==DB[mode] and cfg["kv_namespaces"][0]["id"]==KV[mode]
            and all(expected.get(k)==v for k,v in cfg["vars"].items())
            and cfg["compatibility_date"]==before.get("compatibility_date")
            and sorted(cfg["compatibility_flags"])==sorted(before.get("compatibility_flags",[])),"Unsafe config")
    changes={"PKR_RELEASE_COMMIT":source}
    if mode=="production":changes["PKR_HOST_FEATURES_APPROVED_COMMIT"]=source
    wanted=[{**b,"text":changes[b["name"]]} if b["name"] in changes and b["type"]=="plain_text" else b for b in api_signature(before)]
    return raw,wanted
def safe_read_retry(label,operation,sleep=time.sleep,attempts=6):
    # A deployed version can propagate at different times across domains.
    # Retry READS only. Never repeat a deployment or relax a success check.
    for attempt in range(attempts):
        try:
            result=operation()
            print("PKR_PUBLIC_READ "+label+" PASS",flush=True)
            return result
        except (RuntimeError,ValueError,OSError,subprocess.SubprocessError) as exc:
            status=getattr(exc,"status",None)
            code="HTTP_"+str(status) if type(status) is int and 100<=status<=599 else type(exc).__name__
            print("PKR_PUBLIC_READ "+label+" attempt "+str(attempt+1)+" FAIL "+code,flush=True)
            if attempt==attempts-1:raise
            sleep(min(5*(attempt+1),15))
def verify_stage_health(kind,source,read=pub.diag.read_public_json):
    data,_=read(kind)
    require(data.get("ok") is True and data.get("environment")=="staging"
            and data.get("release_commit")==source and data.get("staging_commit")==source,"Exact staging health identity not confirmed")
    require(data.get("features",{}).get("new_paid_checkout_configured") is False,"Staging acquisition unexpectedly enabled")
    require(all(data.get("offline_pilot",{}).get(k) is True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")),"Staging offline features unavailable")
    host=data.get("host_features",{})
    require(host.get("version")==1 and all(host.get(k) is True for k in ("custom_tournament","coordination","advanced_tournament","invitations")),"Staging host features unavailable")
def archive_probe_status(origin,runner=subprocess.run):
    allowed=("https://api-staging.mypkr.app","https://pkr-reloaded-worker-staging.jeemit1.workers.dev",p.p.API)
    require(origin in allowed,"Unapproved API probe origin")
    js="(async()=>{const r=await fetch(process.argv[1],{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});process.stdout.write(String(r.status));if(r.body)await r.body.cancel().catch(()=>{})})().catch(()=>process.exitCode=1)"
    result=runner(["node","-e",js,origin+"/events/pkr-release-probe-invalid-id/archive-status"],cwd=ROOT,env={"PATH":os.environ.get("PATH",""),"CI":"true"},capture_output=True,text=True,timeout=25)
    require(result.returncode==0 and result.stdout.strip().isdigit() and len(result.stdout.strip())==3,"Anonymous route transport unavailable")
    code=int(result.stdout.strip())
    require(100<=code<=599,"Invalid anonymous route status")
    print("PKR_ARCHIVE_PROBE HTTP_"+str(code),flush=True)
    return code
def require_anonymous_denial(code):
    # A 2xx response, redirect, missing route or other unexpected response
    # remains a deployment failure. No body or credentials are recorded.
    require(code in (401,403),"Owner-only route did not deny anonymous access")
def verify_api(mode,source):
    if mode=="staging":
        for kind in ("api-health","branded-api-health"):
            safe_read_retry(kind,lambda k=kind:verify_stage_health(k,source))
        origins=("https://api-staging.mypkr.app","https://pkr-reloaded-worker-staging.jeemit1.workers.dev")
    else:
        def health():
            h=p.public(p.p.API,"/health")
            p.health.verify_production(h,source);p.health.verify_host_features(h)
        safe_read_retry("production-health",health)
        origins=(p.p.API,)
    for origin in origins:
        def probe(url=origin):
            code=archive_probe_status(url)
            if code in (408,425,429,500,502,503,504):
                raise RuntimeError("Anonymous probe temporarily unavailable")
            return code
        # Only retry temporary transport/service failures, not an unsafe response.
        code=safe_read_retry("archive-transport",probe)
        require_anonymous_denial(code)
# Retry only read-only public checks to allow CDN/Worker version propagation.
# Never retry a mutation or accept a different release. The old publisher
# swallowed stderr, and its undefined failure formatter masked the error.
PUBLIC_MARKERS=("Frontend Worker failed","Expected HTML for","Cloudflare staging route must not be indexed","Missing application HTML","Installed app asset must be fresh","Brand image differs from build artwork","Wrong MIME type","Local brand image failed","Release proof must not be cached","Expected exactly one reviewed public asset root","Missing URLs must not silently become successful pages","Unsafe CORS origin accepted","OAuth callback still points away","Expected values to be strictly equal","fetch failed","TimeoutError","Unexpected approved brand PNG length","Expected PNG signature")
def public_command(args):
    result=subprocess.run(args,cwd=ROOT,env={"PATH":os.environ.get("PATH",""),"HOME":os.environ.get("HOME",""),"CI":"true"},capture_output=True,text=True,timeout=180)
    if result.returncode:
        # Whitelist fixed diagnostic categories; never log a response body,
        # OAuth state, credentials or endpoint subscription.
        marker=next((x for x in PUBLIC_MARKERS if x in result.stderr),"read-only hosted check failed")
        print("PKR_PUBLIC_CHECK "+marker,flush=True)
        raise RuntimeError(marker)
def verify_front(mode,source,old=None,output=None):
    if mode=="staging":
        if output is None:f.u.verify_frontend(source,old);return
        for attempt in range(4):
            try:
                checked("hosted_api_before_frontend",verify_stage_health,"api-health",source)
                checked("hosted_frontend_identity",f.u.verify_frontend,source,old)
                checked("hosted_frontend_suite",public_command,["node","frontend/scripts/check-hosted-cloudflare-stage.cjs","--branded",source,str(output),source])
                checked("hosted_legacy_api_suite",public_command,["node","-e","require('./frontend/scripts/check-hosted-cloudflare-stage.cjs').verifyBackend({sha:process.argv[1]}).catch(e=>{console.error(e.message);process.exitCode=1})",source])
                return
            except (ValueError,RuntimeError,OSError,subprocess.SubprocessError) as exc:
                print("PKR_PUBLIC_CHECK attempt "+str(attempt+1)+": "+type(exc).__name__,flush=True)
                if attempt==3:raise
                time.sleep(10*(attempt+1))
    else:
        p.verify_public(p.LIVE,{"main":source})
        p.verify_public(p.HOSTED,{"main":source})
def wait_for(label,probe,wait):
    # GitHub read-only readiness polling. Never retry a failed deployment.
    for attempt in range(180 if wait else 1):
        value=probe()
        if value is not None:return value
        if wait and attempt<179:time.sleep(5)
    raise RuntimeError(label+" not ready")

def exact_run(run,sha,branch,token,wait=False,path=None):
    def probe():
        d=pub.github("/actions/runs/"+str(run),token)
        require(d.get("head_sha")==sha and d.get("head_branch")==branch and d.get("event")=="push"
                and d.get("repository",{}).get("full_name")==pub.REPO
                and d.get("head_repository",{}).get("full_name")==pub.REPO
                and (path is None or d.get("path")==path),"Unexpected build identity")
        if d.get("status")!="completed":return None
        require(d.get("conclusion")=="success","Exact source verification failed")
        return d
    return wait_for("Exact successful build "+str(run),probe,wait)

def exact_workflow_run(path,sha,branch,token,wait=False):
    def probe():
        rows=pub.github("/actions/workflows/"+path.rsplit("/",1)[-1]+"/runs?head_sha="+sha+"&event=push&per_page=20",token)
        matches=[w for w in rows["workflow_runs"] if w.get("head_sha")==sha and w.get("head_branch")==branch and w.get("event")=="push" and w.get("path")==path]
        require(len(matches)<=1,"Ambiguous exact build workflow")
        if not matches:return None
        if matches[0].get("status")!="completed":return None
        return exact_run(matches[0]["id"],sha,branch,token,path=path)
    return wait_for("Verified workflow "+path,probe,wait)

def artifact_row(run,name,token):
    doc=pub.github("/actions/runs/"+str(run)+"/artifacts?per_page=100",token)
    rows=doc.get("artifacts",[])
    require(doc.get("total_count")==len(rows)<=100,"Incomplete exact artifact inventory")
    matches=[x for x in rows if x.get("name")==name]
    require(len(matches)==1,"Expected one exact build package")
    a=matches[0]
    digest=a.get("digest","")
    require(a.get("expired") is False and isinstance(digest,str) and digest.startswith("sha256:")
            and pub.HASH.fullmatch(digest[7:]) and type(a.get("id")) is int,"Invalid package metadata")
    return a

def resolve_build(mode,token,wait=False):
    global STAGE_ZIP,PROD_BUILD
    if mode=="staging":
        run=exact_workflow_run(m.BUILD,STAGE_SOURCE,pub.BRANCH,token,wait)
        STAGE_BUILD.update(sha=STAGE_SOURCE,tree=STAGE_TREE,run=str(run["id"]))
        a=artifact_row(run["id"],m.ARTIFACT,token)
        STAGE_BUILD["artifact"]=str(a["id"]);STAGE_ZIP=a["digest"][7:]
        # Full source, package metadata, outer hash, inner hash and restored
        # manifest are independently verified by restore().
    else:
        run=exact_workflow_run(p.BUILD,PROD_SOURCE,"main",token,wait)
        attempt=str(run["run_attempt"])
        a=artifact_row(run["id"],"pkr-production-candidate-package-"+attempt,token)
        PROD_BUILD={"main":PROD_SOURCE,"tree":PROD_TREE,"run":str(run["id"]),"attempt":attempt,"artifact":str(a["id"]),"digest":a["digest"][7:]}
        p.exact_artifact(PROD_BUILD,token)

def stage_release_ready(token,wait=False):
    def probe():
        head=pub.github("/git/ref/heads/"+pub.BRANCH,token)["object"]["sha"]
        if head==STAGE_SOURCE:return None
        if head==STAGE_PARENT:return None
        require(pub.git("rev-parse",head+"^")==STAGE_PARENT,"Unexpected staging release-control parent")
        require(set(pub.git("diff","--name-only",STAGE_SOURCE,head).splitlines())==FILES,"Unexpected staging release-control changes")
        require(not pub.git("diff","--name-only",head,pub.git("rev-parse","HEAD"),"--",*sorted(FILES|SHARED_FILES)),"Staging publication controls or app differ")
        runs=pub.github("/actions/workflows/"+WORKFLOW.rsplit("/",1)[-1]+"/runs?head_sha="+head+"&event=push&per_page=20",token)
        matches=[w for w in runs["workflow_runs"] if w["head_sha"]==head and w["head_branch"]==pub.BRANCH and w["event"]=="push" and w["path"]==WORKFLOW]
        require(len(matches)<=1,"Ambiguous staging release")
        if not matches or matches[0]["status"]!="completed":return None
        require(matches[0]["conclusion"]=="success","Protected staging publication failed")
        jobs=pub.github("/actions/runs/"+str(matches[0]["id"])+"/jobs?per_page=100",token)["jobs"]
        require(any(x["name"]=="publish-staging" and x["conclusion"]=="success" for x in jobs),"Staging publish job not verified")
        return head
    return wait_for("Protected staging publication",probe,wait)

def stage_verified(token):
    stage_release_ready(token)
    verify_api("staging",STAGE_SOURCE)
    verify_front("staging",STAGE_SOURCE)
    return {w:active(w) for w in NAMES["staging"]}
def bookmark(mode):
    value=m.result(m.cloud,m.ACCOUNT+"/d1/database/"+DB[mode]+"/time_travel/bookmark")["bookmark"]
    require(p.m0.bookmark(value),"Missing recovery bookmark")
    return value
def private_snapshot(folder):
    r.verify_live_storage()
    db=r.restored_extensions(folder/"restore.sql")
    try:
        snap=p.m0.snapshot(db)
        require(db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()==[(1,1)],"Invitation policy changed")
        schema=tuple(db.execute("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name").fetchall())
        return snap,schema
    finally:db.close()
def verify_source_ci(mode,token,wait=False):
    exact_run(52744745212,"3064c30560175b33db90995f17a88dad51f261f8","fix/pkr-notification-banner-delivery-20261230",token,wait,".github/workflows/pkr-notification-readiness.yml")
    for run in (52744961131,52744961082,52744961008,52744961089):
        exact_run(run,NOTIFICATION_TEST_SOURCE,pub.BRANCH,token,wait)
    # The original notification source already passed the native/Worker tests.
    # Recovery adds only the separately approved modal patch and release controls.
    for workflow in (m.BUILD,p.BUILD,".github/workflows/staging-isolation.yml"):
        exact_workflow_run(workflow,STAGE_SOURCE,pub.BRANCH,token,wait)
    resolve_build(mode,token,wait)
def publish(mode,head,token,project,output,cli,evidence):
    source,_,old,_=mode_values(mode);api,front=NAMES[mode]
    require(cli.is_file() and cli.is_absolute(),"Reviewed frontend CLI missing")
    current(mode,head,token)
    routing=checked("routing_before",routes)
    if mode=="production":
        others=checked("staging_accepted",stage_verified,token)
    else:others={w:BASELINES[w] for w in NAMES["production"]}
    baseline={**others,api:BASELINES[api],front:BASELINES[front]}
    def versions(expected):
        require(all(active(w)==v for w,v in expected.items()),"Unexpected active deployment")
    checked("baseline_versions",versions,baseline)
    checked("old_frontend",verify_front,mode,old)
    # Existing API predates the new route; verify existing capabilities only.
    checked("old_api",verify_api,mode,old)
    if mode=="staging":
        backend.schema()
        schema_before=f.schema_inventory()
    frontend_binding(front)
    before=settings(api)
    inherited_from=checked("latest_inheritance",verify_inheritance,mode,api,before)
    raw,wanted=checked("preserved_bindings",config,mode,source,old,before)
    evidence.update(state="preflight",previous=baseline,source=source,environment=mode,
                    databaseMigration=False,dnsChanged=False,billingChanged=False,authenticatedAcceptance=False)
    def save():m.save(Path(os.environ["RUNNER_TEMP"])/"pkr-code-only-evidence.json",evidence)
    save()
    with tempfile.TemporaryDirectory(prefix="pkr-code-only-private-") as d:
        folder=Path(d)
        fd=tempfile.NamedTemporaryFile("w",dir=ROOT/"worker",suffix=".toml",prefix="pkr-code-only-",delete=False)
        cfg=Path(fd.name)
        with fd:fd.write(raw)
        try:
            worker=ROOT/"worker"
            args=[str(worker/"node_modules/.bin/wrangler"),"deploy","--config",str(cfg),"--keep-vars"]
            if mode=="production":
                args+=["--var","PKR_RELEASE_COMMIT:"+source,"--var","PKR_HOST_FEATURES_APPROVED_COMMIT:"+source]
            checked("worker_dry_run",m.cli_command,args+["--dry-run","--outdir",str(folder/"bundle")],worker)
            checked("frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            if mode=="production":
                checkpoint=bookmark(mode)
                original=checked("fresh_private_restore",private_snapshot,folder)
                require(bookmark(mode)==checkpoint,"Live data changed during recovery check")
            current(mode,head,token)
            require(routes()==routing and api_signature(settings(api))==api_signature(before),"Routing or API bindings changed")
            versions(baseline)
            require(verify_inheritance(mode,api,before)==inherited_from,"Latest upload changed before publication")
            if mode=="production":require(bookmark(mode)==checkpoint,"Live data changed before publication")
            published={}
            try:
                evidence["state"]="api_publish_requested";save()
                checked("api_publish",m.cli_command,args,worker,True)
                new_api=active(api);require(new_api!=baseline[api],"API not updated")
                published[api]=new_api
                evidence.update(state="api_published",publishedApi=new_api);save()
                require(api_signature(settings(api))==wanted,"Published API binding mismatch")
                checked("api_health",verify_api,mode,source)
                versions({**baseline,api:new_api});require(routes()==routing,"Routing changed after API release")
                current(mode,head,token)
                evidence["state"]="frontend_publish_requested";save()
                checked("frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision","--message","PKR code-only "+source,"--tag",source],project,True)
                new_front=active(front);require(new_front!=baseline[front],"Frontend not updated")
                published[front]=new_front
                evidence.update(state="frontend_published",publishedFrontend=new_front);save()
                checked("public_frontend",verify_front,mode,source,old,output)
                checked("final_api_health",verify_api,mode,source)
                versions({**baseline,api:new_api,front:new_front})
                require(routes()==routing and api_signature(settings(api))==wanted,"Routing or bindings changed")
                frontend_binding(front)
            except Exception:
                if published:
                    evidence["state"]="code_rollback_requested";save()
                    checked("code_rollback",rollback_pair,mode,baseline,published,routing,old,evidence)
                raise
            if mode=="production":
                after=checked("final_private_restore",private_snapshot,folder)
                require(after==original,"Live record or schema comparison changed; inspect concurrent activity. Do not restore data.")
                evidence["originalRecordsPreserved"]=True
            else:
                backend.schema()
                require(f.schema_inventory()==schema_before,"Staging schema changed")
                f.r.policy(1)
            evidence.update(state="public_pair_verified",routingPreserved=True)
            save()
            print("PASS exact existing "+mode+" application pair; no migration, DNS or billing operation. Signed-in acceptance remains.",flush=True)
        finally:cfg.unlink(missing_ok=True)
def prepare_tools(mode,install=False):
    # Same credential-free preparation on PR checks and the deploy runner.
    # Match the existing audited Cloudflare tools' exact directory contract.
    require(mode in NAMES and not any(os.environ.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY","VERCEL_TOKEN","STRIPE_SECRET_KEY","JWT_SECRET","GOOGLE_CLIENT_SECRET")),"Credential-free dependency preparation required")
    runner=Path(os.environ["RUNNER_TEMP"])
    prefix="pkr-cloudflare-candidate.production-candidate.tools." if mode=="production" else "pkr-cloudflare-candidate.branded-tools."
    with tempfile.TemporaryDirectory(prefix=prefix,dir=runner) as tmp:
        work=Path(tmp)
        archive=subprocess.Popen(["git","archive","HEAD"],cwd=ROOT,stdout=subprocess.PIPE)
        try:
            subprocess.run(["tar","-x","-C",str(work)],stdin=archive.stdout,check=True,timeout=60)
        finally:
            archive.stdout.close()
            require(archive.wait(timeout=60)==0,"Exact archive failed")
        env=dict(os.environ)
        env.pop("VERCEL_ENV",None)
        env.pop("VERCEL_GIT_COMMIT_SHA",None)
        for key in ("PKR_BRANDED_STAGE_BUILD","PKR_PRODUCTION_CANDIDATE","PKR_PRODUCTION_REHEARSAL","NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE","NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW"):
            env.pop(key,None)
        env.update(CI="true",PKR_CLOUDFLARE_BUILD="1",NEXT_PUBLIC_PKR_ENV=mode,
                   NEXT_PUBLIC_API_URL="https://api-staging.mypkr.app" if mode=="staging" else p.p.API)
        if mode=="staging":env["PKR_BRANDED_STAGE_BUILD"]="1"
        else:env.update(PKR_PRODUCTION_CANDIDATE="1",NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE="1",NEXT_PUBLIC_PKR_SAME_ORIGIN_REVIEW="1")
        front=work/"frontend"
        def run(*args):
            subprocess.run(args,cwd=front,env=env,check=True,timeout=300)
        run("node","scripts/patch-cloudflare-dependencies.cjs")
        (front/"package-lock.json").unlink()
        run("python3","scripts/restore-cloudflare-reviewed-lock.py")
        run("node","scripts/patch-cloudflare-dependencies.cjs","verify")
        if install:
            run("npm","ci","--no-audit","--no-fund")
            run("node","-e",'if(require("./node_modules/cf/package.json").version!=="1.4.0")throw Error("Unreviewed CLI")')
            # Keep the reviewed installed toolchain, not a second app build.
            # The prefix remains valid, the tool destination is fixed for the deploy step.
            target=runner/"pkr-cloudflare-candidate.code-only-tools"
            require(not target.exists(),"Unexpected previous toolchain")
            import shutil
            shutil.move(str(front),str(target))
            worker=ROOT/"worker"
            subprocess.run(["npm","ci","--no-audit","--no-fund"],cwd=worker,env=env,check=True,timeout=300)
            # Worker typecheck and app regressions already passed exact-source CI.
    print("PASS exact "+mode+" dependency preparation"+(" and pinned CLI installation" if install else ""),flush=True)

def rollback_pair(mode,baseline,published,routing,old,evidence):
    # Only revert code versions that this job actually observed after its own
    # publication. Never use force, reset data, or override a newer deploy.
    api,front=NAMES[mode]
    require(routes()==routing,"Routing changed; do not automate rollback")
    for name in baseline:
        require(active(name)==published.get(name,baseline[name]),"Concurrent deployment; inspect manually")
    for name in (front,api):
        if name not in published:continue
        require(active(name)==published[name],"Deployment changed before rollback")
        prior=baseline[name]["versionId"]
        m.cloud("POST",m.SCRIPTS+"/"+name+"/deployments",{"strategy":"percentage","versions":[{"version_id":prior,"percentage":100}],"annotations":{"workers/message":"PKR automatic code rollback after failed health verification"}})
        require(active(name)["versionId"]==prior,"Prior code version was not restored")
    require(routes()==routing,"Unexpected routing change")
    verify_front(mode,old)
    if mode=="staging":f.verify_capabilities(old)
    else:
        h=p.public(p.p.API,"/health");p.health.verify_production(h,old);p.health.verify_host_features(h)
    evidence["state"]="code_rollback_verified"
    evidence["dataRestored"]=False
    m.save(Path(os.environ["RUNNER_TEMP"])/"pkr-code-only-evidence.json",evidence)

def self_test():
    for mode in NAMES:
        source,tree,_,_=mode_values(mode)
        paths=FILES
        parent=STAGE_PARENT if mode=="staging" else PROD_PARENT
        guard_scope(mode,paths,RUNTIME_DIFF,parent,tree)
        for bad in ({"worker/migrations/forbidden.sql"},{"worker/wrangler.toml"},{"worker/src/routes/games.ts"}):
            try:guard_scope(mode,paths,bad,parent,tree)
            except Exception:pass
            else:raise AssertionError("Unexpected Worker scope accepted")
        for bad in (paths|{"frontend-clean/app/game.tsx"},paths-{"frontend/scripts/publish-existing-cloudflare-results.py"}):
            try:guard_scope(mode,bad,RUNTIME_DIFF,parent,tree)
            except Exception:pass
            else:raise AssertionError("Unexpected application scope accepted")
    require(DB["staging"]!=DB["production"] and KV["staging"]!=KV["production"],"Unsafe data isolation")
    require(len(APP_FILES)==8 and not STAGE_DELTA and len(SHARED_FILES)==17 and not SHARED_FILES&FILES,"Unexpected combined scope")
    before={"compatibility_date":"2024-05-01","compatibility_flags":["nodejs_compat"],"bindings":[
        {"name":"DB","type":"d1","id":DB["staging"]},{"name":"KV","type":"kv_namespace","namespace_id":KV["staging"]},
        {"name":"PKR_RELEASE_COMMIT","type":"plain_text","text":OLD_STAGE},{"name":"JWT_SECRET","type":"secret_text"}]}
    doc={"id":"old","resources":{"script_runtime":{"compatibility_date":"2024-05-01","compatibility_flags":["nodejs_compat"]},"bindings":before["bindings"]}}
    require(version_config(doc,"old")==before,"Active version configuration shape changed")
    latest={**before,"bindings":[{**b,"text":NOTIFICATION_TEST_SOURCE} if b["name"]=="PKR_RELEASE_COMMIT" else dict(b) for b in before["bindings"]]}
    known_inheritance("staging",before,latest,"e2799c0e-8fac-464a-a525-05906c315ccc","4c82c094-e5de-4b37-b882-18260e537667")
    known_inheritance("production",before,before,"same","same")
    retry_latest={**before,"bindings":[{**b,"text":STAGE_SOURCE} if b["name"]=="PKR_RELEASE_COMMIT" else dict(b) for b in before["bindings"]]}
    known_inheritance("staging",before,retry_latest,"ffa2f804-27b5-492f-b722-23a867c1c55c","4c82c094-e5de-4b37-b882-18260e537667")
    for mode,doc,lid,aid in [
        ("production",latest,"e2799c0e-8fac-464a-a525-05906c315ccc","4c82c094-e5de-4b37-b882-18260e537667"),
        ("staging",latest,"unknown","4c82c094-e5de-4b37-b882-18260e537667"),
        ("staging",{**latest,"bindings":latest["bindings"]+[{"name":"unexpected","type":"secret_text"}]},"e2799c0e-8fac-464a-a525-05906c315ccc","4c82c094-e5de-4b37-b882-18260e537667"),
        ("staging",{**latest,"bindings":[{**b,"id":"wrong-db"} if b["name"]=="DB" else b for b in latest["bindings"]]},"e2799c0e-8fac-464a-a525-05906c315ccc","4c82c094-e5de-4b37-b882-18260e537667")]:
        try:known_inheritance(mode,before,doc,lid,aid)
        except ValueError:pass
        else:raise AssertionError("Unsafe inheritance accepted")
    # Exercise the same read-only retry and strict identity/route logic used in publication.
    attempts=[]
    def temporary():
        attempts.append(1)
        if len(attempts)<3:raise RuntimeError("Synthetic temporary failure")
        return 401
    require(safe_read_retry("synthetic-retry",temporary,sleep=lambda _:None,attempts=3)==401 and len(attempts)==3,"Bounded retry regression")
    require_anonymous_denial(401);require_anonymous_denial(403)
    for status in (200,302,404,500):
        try:require_anonymous_denial(status)
        except ValueError:pass
        else:raise AssertionError("Anonymous denial weakened")
    health={"ok":True,"environment":"staging","release_commit":STAGE_SOURCE,"staging_commit":STAGE_SOURCE,
        "features":{"new_paid_checkout_configured":False},
        "offline_pilot":{k:True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")},
        "host_features":{"version":1,**{k:True for k in ("custom_tournament","coordination","advanced_tournament","invitations")}}}
    verify_stage_health("api-health",STAGE_SOURCE,read=lambda _: (health,{}))
    for changed in ({**health,"release_commit":OLD_STAGE},{**health,"environment":"production"},{**health,"features":{"new_paid_checkout_configured":True}}):
        try:verify_stage_health("api-health",STAGE_SOURCE,read=lambda _: (changed,{}))
        except ValueError:pass
        else:raise AssertionError("Stale or unsafe health accepted")
    print("PASS exact recovery scope, known rollback, bounded read-only retries, strict health and anonymous route guards")
def main():
    parser=argparse.ArgumentParser();parser.add_argument("mode",choices=("self-test","staging","production","prepare-staging","prepare-production","await-staging","await-production"));parser.add_argument("--cli",type=Path);parser.add_argument("--install",action="store_true");a=parser.parse_args()
    if a.mode=="self-test":self_test();return
    if a.mode.startswith("prepare-"):prepare_tools(a.mode.removeprefix("prepare-"),a.install);return
    if a.mode.startswith("await-"):
        mode=a.mode.removeprefix("await-")
        head=checked("context",context,mode,os.environ,False)
        token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
        require(bool(token) and not os.environ.get("CLOUDFLARE_API_TOKEN"),"Credential-free readiness required")
        checked("source_ci",verify_source_ci,mode,token,True)
        if mode=="production":checked("staging_publication",stage_release_ready,token,True)
        current(mode,head,token)
        return
    head=checked("context",context,a.mode,os.environ)
    token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(bool(token) and bool(os.environ.get("CLOUDFLARE_API_TOKEN")),"Protected environment credentials missing")
    checked("source_ci",verify_source_ci,a.mode,token)
    with tempfile.TemporaryDirectory(prefix="pkr-code-only-package-",dir=os.environ["RUNNER_TEMP"]) as d:
        project,output=checked("verified_package",restore,a.mode,token,Path(d)/"candidate")
        publish(a.mode,head,token,project,output,a.cli,{})
if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Protected code-only release stopped. Inspect retained checkpoint and provider state; known failed code versions are rolled back when safe. No automatic database restore.") from None
