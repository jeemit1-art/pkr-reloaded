#!/usr/bin/env python3
"""Exact-main Cloudflare frontend publication and separately approved apex cutover.
No data writes, billing changes, Vercel promotion or automatic rollback.
"""
import argparse,hashlib,importlib.util,json,os,re,shutil,stat,subprocess,time,urllib.request,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[1]
def load(name,path):
    s=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
p=load("candidate",HERE/"package-production-candidate.py");pub=p.pub
m=load("provider",HERE/"publish-branded-stage.py")
review=pub.release
host=load('host_features',ROOT/'worker/scripts/production_host_feature_release.py')
m0=load('m0',ROOT/'worker/scripts/production_preservation_m0.py')
health=load("health",ROOT/"worker/scripts/check-commercial-release.py")
legacy=load("vercel_hold",ROOT/"worker/scripts/check-frontend-release.py")
require=p.require
TARGET=p.TARGET;API="pkr-reloaded-worker";LIVE="https://mypkr.app";HOSTED="https://pkr-reloaded-frontend.jeemit1.workers.dev"
STAGE="refs/heads/"+pub.BRANCH
WORKFLOW=".github/workflows/deploy-cloudflare-production.yml"
BUILD=".github/workflows/production-candidate.yml"
REPORTS=("dependency-audit.json","runtime-checks.txt","release-proof.json","workspace-proof.json","prebuilt-dry-run.txt","public-legal-checks.txt","brand-runtime-checks.txt")
FIELDS={"schema","main","tree","stage","run","attempt","artifact","digest","previous_live","previous_api","stage_frontend","stage_api","routing_digest","allow_domain_cutover"}
def sha(v):return isinstance(v,str) and pub.SHA.fullmatch(v)
def digest(v):return isinstance(v,str) and pub.HASH.fullmatch(v)
def ids(v):return isinstance(v,dict) and set(v)=={"deploymentId","versionId"} and all(isinstance(x,str) and m.UUID.fullmatch(x) for x in v.values())
def validate(q,main,stage,tree):
    require(isinstance(q,dict) and set(q)==FIELDS and q["schema"]==1 and (q["main"],q["stage"],q["tree"])==(main,stage,tree),"Exact approved receipt required")
    require(all(sha(q[k]) for k in ("main","tree","stage","previous_live")) and all(digest(q[k]) for k in ("digest","routing_digest")),"Invalid source or routing identity")
    require(all(isinstance(q[k],str) and pub.NUMBER.fullmatch(q[k]) for k in ("run","attempt","artifact")) and all(ids(q[k]) for k in ("previous_api","stage_frontend","stage_api")),"Invalid release identity")
    require(type(q["allow_domain_cutover"]) is bool,"Explicit cutover decision required")
    return q
def current(q,git=pub.git,env=None):
    require(git("rev-parse","HEAD")==q["main"] and git("ls-remote","origin","refs/heads/main").split()==[q["main"],"refs/heads/main"] and git("ls-remote","origin",STAGE).split()==[q["stage"],STAGE],"Main or accepted staging moved")
    require(review.verify_release_source(os.environ if env is None else env,git,q["main"],q["stage"])==q["tree"]
            and not git("status","--porcelain","--untracked-files=no"),"Accepted source or approved control scope changed")
def context(env):
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_REF")=="refs/heads/main" and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@refs/heads/main","Protected manual main release only")
    require(env.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED")=="1" and env.get("PKR_PRODUCTION_EXTENSION_SCHEMA_APPROVED_SHA")==env.get("GITHUB_SHA"),"Explicit production approval required")
    host.release_vars(env.get("GITHUB_SHA"),env)
    raw=env.get("PKR_CLOUDFLARE_CUTOVER_RECEIPT","")
    require(0<len(raw)<=16000,"Protected reviewed receipt required")
    q=validate(json.loads(raw),env.get("GITHUB_SHA"),env.get("PKR_ACCEPTED_STAGE_SHA"),pub.git("rev-parse","HEAD^{tree}"));current(q,env=env)
    review.validate_selected_review(env,q["main"],q["tree"],q["stage"],int(time.time()))
    # Do not start the coordinated database/API rollout if the final frontend
    # and apex decisions have not been accepted. Detached-only preparation is
    # not an authorisation for this coordinated production workflow.
    require(q["allow_domain_cutover"] is True and env.get("PKR_PRODUCTION_FRONTEND_PUBLISH_APPROVED_SHA")==q["main"] and env.get("PKR_PRODUCTION_DOMAIN_CUTOVER_APPROVED_SHA")==q["main"],"Exact frontend and apex approvals required before any mutation")
    m0.context(env)
    return q
def exact_artifact(q,token,read=pub.github):
    r=read("/actions/runs/"+q["run"],token)
    require(r.get("path")==BUILD and r.get("id")==int(q["run"]) and r.get("run_attempt")==int(q["attempt"]) and r.get("head_sha")==q["main"] and r.get("head_branch")=="main" and r.get("event")=="push" and r.get("conclusion")=="success" and r.get("status")=="completed" and r.get("repository",{}).get("full_name")==pub.REPO and r.get("head_repository",{}).get("full_name")==pub.REPO,"Exact successful main candidate required")
    j=read("/actions/runs/"+q["run"]+"/attempts/"+q["attempt"]+"/jobs?per_page=100",token);rows=j.get("jobs",[])
    require(j.get("total_count")==len(rows)==2 and {x.get("name") for x in rows}=={"build","independent-restore"} and all(x.get("conclusion")=="success" and x.get("head_sha")==q["main"] for x in rows),"Independent restoration not verified")
    d=read("/actions/runs/"+q["run"]+"/artifacts?per_page=100",token);rows=d.get("artifacts",[])
    require(d.get("total_count")==len(rows)<=100,"Incomplete artifact inventory")
    a=[x for x in rows if x.get("name")=="pkr-production-candidate-package-"+q["attempt"]]
    require(len(a)==1,"Exact attempt artifact missing")
    a=a[0];r=a.get("workflow_run",{});size=a.get("size_in_bytes")
    require(a.get("id")==int(q["artifact"]) and a.get("expired") is False and a.get("digest")=="sha256:"+q["digest"] and r.get("id")==int(q["run"]) and r.get("head_sha")==q["main"] and r.get("repository_id")==r.get("head_repository_id")==pub.REPO_ID and type(size) is int and 0<size<=211*1024*1024,"Wrong artifact")
    return size
def restore(q,token,work):
    size=exact_artifact(q,token);work.mkdir()
    archive=work/"reviewed.zip"
    # Never forward Cloudflare, Vercel or private review secrets to the download subprocess.
    child={"PATH":os.environ.get("PATH",""),"HOME":os.environ.get("HOME",""),"CI":"true","GH_TOKEN":token}
    with archive.open("xb") as stream:
        result=subprocess.run(["gh","api","--method","GET","repos/"+pub.REPO+"/actions/artifacts/"+q["artifact"]+"/zip"],env=child,stdout=stream,stderr=subprocess.DEVNULL,timeout=120)
    require(result.returncode==0 and archive.stat().st_size==size and p.p.sha256_file(archive)==q["digest"],"Reviewed archive bytes differ")
    limits={"manifest.json":8*1024*1024,p.ARCHIVE:p.p.MAX_BYTES,**{"reports/"+n:8*1024*1024 for n in REPORTS}}
    package=work/"package";package.mkdir()
    with zipfile.ZipFile(archive) as z:
        rows=z.infolist()
        require(len(rows)==len(limits) and {x.filename for x in rows}==set(limits) and sum(x.file_size for x in rows)<=211*1024*1024,"Unexpected ZIP inventory")
        for x in rows:
            require(not x.is_dir() and stat.S_IFMT(x.external_attr>>16) in (0,stat.S_IFREG) and 0<x.file_size<=limits[x.filename],"Unsafe ZIP member")
            out=package/x.filename;out.parent.mkdir(parents=True,exist_ok=True)
            with z.open(x) as a,out.open("xb") as b:shutil.copyfileobj(a,b,1024*1024)
    output=work/"project/.cloudflare/output/v1"
    manifest=p.verify(package,output,{"sourceSha":q["main"],"sourceTree":q["tree"],"sourceRef":"refs/heads/main","runId":q["run"],"runAttempt":q["attempt"]})
    return output.parents[2],manifest["archiveSha256"]
def public(origin,path):
    require(origin in (LIVE,HOSTED,"https://staging.mypkr.app","https://api-staging.mypkr.app",p.API,health.STAGING.removesuffix("/health")) and path in ("/health","/release-proof.json","/pkr-app/workspace-proof.json"),"Unapproved public origin")
    try:
        req=urllib.request.Request(origin+path,headers={"Cache-Control":"no-cache"})
        with urllib.request.build_opener(pub.NoRedirect()).open(req,timeout=20) as r:
            body=r.read(1024*1024+1);require(r.status==200 and len(body)<=1024*1024,"Invalid public proof")
            if path!="/health":require("no-store" in r.headers.get("Cache-Control","").lower(),"Cached public proof")
            return json.loads(body)
    except Exception:raise ValueError("Public release proof unavailable") from None
def proof(sha,env,api):return {"schema":1,"commit":sha,"environment":env,"api_origin":api}
def routing(read=m.cloud):
    zone=m.result(read,m.ZPATH);require(zone.get("name")=="mypkr.app" and zone.get("id")==m.ZONE and zone.get("status")=="active","Wrong zone")
    domains=m.domain_map(m.result(read,m.DPATH));routes=m.result(read,m.ZPATH+"/workers/routes");require(routes==[],"Unexpected routes")
    doc=read("GET",m.ZPATH+"/dns_records?per_page=100");rows=doc.get("result",[])
    require(doc.get("result_info",{}).get("total_count")==len(rows)<=100,"Complete DNS inventory required")
    dns=[{k:r.get(k) for k in ("id","name","type","content","ttl","proxied","priority","data","comment","tags")} for r in rows]
    dns.sort(key=lambda r:r["id"])
    return domains,dns
def fingerprint(domains,dns):return hashlib.sha256(json.dumps({"domains":domains,"dns":dns},sort_keys=True,separators=(",",":")).encode()).hexdigest()
def before_routing(q,domains,dns):
    require(fingerprint(domains,dns)==q["routing_digest"] and "mypkr.app" not in domains and not any(x.get("service")==TARGET for x in domains.values()),"Unreviewed or already migrated routing")
    web=[x for x in dns if x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME")]
    require(len(web)==1 and web[0]["type"]=="A" and web[0]["content"]=="216.198.79.1" and web[0]["proxied"] is False,"Reviewed Vercel apex record changed")
    return web[0]
def stable_nonweb(before,after):
    return [x for x in before if not (x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME","HTTPS","SVCB","WORKER"))]==[x for x in after if not (x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME","HTTPS","SVCB","WORKER"))]
def staged(q):
    require(m.active(m.cloud,m.TARGET)==q["stage_frontend"] and m.active(m.cloud,m.API)==q["stage_api"],"Accepted staging changed")
    require(public("https://staging.mypkr.app","/release-proof.json")==proof(q["stage"],"staging","https://api-staging.mypkr.app"),"Staging frontend not exact")
    data=public("https://api-staging.mypkr.app","/health");health.verify_staging(data,q["stage"]);health.verify_host_features(data)
def absent():
    rows=m.result(m.cloud,m.SCRIPTS)
    require(isinstance(rows,list) and len(rows)<100 and not any(r.get("id")==TARGET for r in rows),"Existing production frontend requires independent review")
def active():
    b=m.result(m.cloud,m.SCRIPTS+"/"+TARGET+"/settings")["bindings"]
    require(len(b)==1 and b[0].get("name")=="ASSETS" and b[0].get("type")=="assets","Unexpected production frontend binding")
    return m.active(m.cloud,TARGET)
def verify_public(origin,q):
    for i in range(24):
        try:
            require(public(origin,"/release-proof.json")==proof(q["main"],"production",p.API),"Wrong production frontend")
            w=public(origin,"/pkr-app/workspace-proof.json")
            require(w.get("commit")==q["main"] and w.get("environment")=="production" and w.get("api_origin")==p.API and w.get("defaultDashboard") is True and w.get("gameplay")=="existing","Wrong production workspace")
            return
        except ValueError:
            if i==23:raise
            time.sleep(5)
def main():
    a=argparse.ArgumentParser();a.add_argument("mode",choices=("prepare","publish"));a.add_argument("--workspace",required=True,type=Path);a.add_argument("--cli",required=True,type=Path);a=a.parse_args()
    q=context(os.environ);token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(bool(token) and a.cli.is_absolute() and a.cli.is_file(),"Reviewed CLI and scoped read token required")
    legacy.require_project_hold(os.environ.get("VERCEL_TOKEN"))
    review.verify_ci(review.read_runs(q["stage"],token),q["stage"])
    project,archive=restore(q,token,a.workspace)
    ep=a.workspace/"rollout-evidence.json"
    m.cli_command([str(a.cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
    staged(q);current(q);domains,dns=routing();web=before_routing(q,domains,dns);absent()
    require(public(LIVE,"/release-proof.json")==proof(q["previous_live"],"production",p.API),"Live Vercel frontend changed")
    api=m.active(m.cloud,API)
    host.verify_bindings(m.result(m.cloud,m.SCRIPTS+"/"+API+"/settings")["bindings"])
    e={"schema":1,"main":q["main"],"stage":q["stage"],"archiveSha256":archive,"previousApi":q["previous_api"],"previousLiveSha":q["previous_live"],"previousWebRecord":web,"routingDigest":q["routing_digest"],"state":"preflight","domainChanged":False,"billingChanged":False,"authenticatedAcceptance":False,"hostingMigrationOnly":review.hosting_only(os.environ),"commercialActivationApproved":False}
    if a.mode=="prepare":
        require(api==q["previous_api"],"Production API rollback identity changed")
        e["state"]="ready_for_protected_api_release";m.save(ep,e);print("PASS exact main package, accepted staging and rollback baseline; no writes");return
    m0.require_gate(os.environ,verified=True)
    require(os.environ.get("PKR_PRODUCTION_FRONTEND_PUBLISH_APPROVED_SHA")==q["main"],"Separate exact frontend approval required")
    data=public(p.API,"/health");health.verify_production(data,q["main"]);health.verify_host_features(data)
    current(q);require(routing()==(domains,dns),"Routing changed");absent()
    e.update(state="frontend_publish_requested",publishedApi=api);m.save(ep,e)
    m.cli_command([str(a.cli),"deploy","--prebuilt","--no-provision","--message","PKR exact production "+q["main"],"--tag",q["main"]],project,True)
    version=active();e.update(state="detached_frontend_published",publishedFrontend=version);m.save(ep,e)
    require(routing()==(domains,dns) and m.active(m.cloud,API)==api,"Routing or API changed")
    verify_public(HOSTED,q)
    require(public(LIVE,"/release-proof.json")==proof(q["previous_live"],"production",p.API),"Old frontend changed before cutover")
    e["state"]="detached_frontend_verified";m.save(ep,e)
    if not q["allow_domain_cutover"]:
        print("PASS detached Cloudflare production frontend; live Vercel remains");return
    require(os.environ.get("PKR_PRODUCTION_DOMAIN_CUTOVER_APPROVED_SHA")==q["main"],"Separate exact apex cutover approval required")
    current(q);staged(q);require(routing()==(domains,dns) and active()==version and m.active(m.cloud,API)==api,"Cutover baseline changed")
    m0.require_gate(os.environ,verified=True)
    e["state"]="apex_attachment_requested";m.save(ep,e)
    # Cloudflare's documented custom-domain migration replaces the existing
    # origin record and provisions TLS. No standalone DNS delete or override.
    row=m.cloud("PUT",m.DPATH,{"hostname":"mypkr.app","service":TARGET,"zone_id":m.ZONE})["result"]
    require(row.get("hostname")=="mypkr.app" and row.get("service")==TARGET and row.get("zone_id")==m.ZONE and isinstance(row.get("id"),str),"Apex attachment not confirmed")
    e.update(state="apex_attached",domainChanged=True,domainId=row["id"]);m.save(ep,e)
    verify_public(LIVE,q)
    post,post_dns=routing()
    require(post=={**domains,"mypkr.app":{"id":row["id"],"service":TARGET,"zone_id":m.ZONE}} and stable_nonweb(dns,post_dns) and active()==version and m.active(m.cloud,API)==api,"Unexpected post-cutover change")
    data=public(p.API,"/health");health.verify_production(data,q["main"]);health.verify_host_features(data);staged(q);current(q)
    e["state"]="public_production_verified";m.save(ep,e)
    print("PASS Cloudflare apex migration and exact production pair; retain Vercel rollback until signed-in acceptance")
if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Production migration stopped. Inspect retained non-secret evidence and actual provider state before retry; no automatic rollback or DNS deletion.") from None
