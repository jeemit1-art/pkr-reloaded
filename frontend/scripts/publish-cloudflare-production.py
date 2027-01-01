#!/usr/bin/env python3
"""Exact-main Cloudflare frontend publication and separately approved apex cutover.
No data writes, billing changes, Vercel promotion or automatic rollback.
"""
import argparse,hashlib,importlib.util,json,os,re,shutil,stat,subprocess,time,urllib.request,urllib.error,zipfile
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
# Fixed, non-secret diagnostic labels. Never print exception messages,
# response bodies, subprocess stderr or private receipt values.
CHECKS=frozenset(("protected_release_context","prior_receipt_identity","prior_receipt_approvals",
    "vercel_project_hold","accepted_staging_ci","artifact_metadata","artifact_download",
    "artifact_unpack","artifact_restore","frontend_dry_run","stage_worker_versions",
    "stage_frontend_proof","stage_api_health","current_release_identity","routing_inventory",
    "routing_baseline","production_frontend_absent","live_vercel_proof","production_api_identity",
    "production_api_bindings","production_backup_receipt","production_backup_checkpoint",
    "routing_zone","routing_domains","routing_routes","routing_dns","live_vercel_alias",
    "live_vercel_deployment","live_legacy_home"))
SAFE_CODES=frozenset(("MISSING_TOKEN","WRONG_PROJECT","AUTO_ASSIGNMENT_MISSING","AUTO_ASSIGNMENT_ENABLED",
    "INVALID_PROVIDER_RESPONSE","ARTIFACT_BYTES_MISMATCH","ARTIFACT_DOWNLOAD_FAILED","CLI_NOT_READY",
    "BACKUP_CHECKPOINT_CHANGED","INVALID_PUBLIC_RESPONSE"))
class SafeStop(ValueError):
    def __init__(self,code):
        if code not in SAFE_CODES:raise ValueError("Unknown safe diagnostic code")
        super().__init__("Protected check rejected")
        self.code=code
def failure_code(exc):
    if isinstance(exc,SafeStop):return exc.code
    # The stage publisher loads its diagnostics via a different module identity.
    status=exc.code if isinstance(exc,urllib.error.HTTPError) else exc.status if isinstance(exc,(pub.diag.ReadFailure,m.backend.ReadFailure)) else None
    if type(status) is int and 100<=status<=599:return "HTTP_"+str(status)
    if isinstance(exc,(TimeoutError,subprocess.TimeoutExpired)):return "TIMEOUT"
    if isinstance(exc,subprocess.CalledProcessError):return "COMMAND_FAILED"
    if isinstance(exc,(ValueError,KeyError,TypeError,AttributeError)):return "INVALID_OR_REJECTED_DATA"
    if isinstance(exc,RuntimeError):return "REJECTED"
    if isinstance(exc,OSError):return "IO_ERROR"
    return "UNEXPECTED"
def phase(label,action,*args,**kwargs):
    if label not in CHECKS:raise ValueError("Unknown diagnostic phase")
    print("PKR_PRODUCTION_CHECK "+label+" START",flush=True)
    try:value=action(*args,**kwargs)
    except Exception as exc:
        print("PKR_PRODUCTION_CHECK "+label+" FAIL "+failure_code(exc),flush=True)
        raise
    print("PKR_PRODUCTION_CHECK "+label+" PASS",flush=True)
    return value

def vercel_project_hold(token,read=None):
    # Same exact project and disabled-domain condition as legacy.require_project_hold.
    # Preserve the HTTP status and distinguish a missing field from true, without
    # printing the provider's response, request headers or credential.
    if not token:raise SafeStop("MISSING_TOKEN")
    if read is None:
        def read(token):
            url="https://api.vercel.com/v9/projects/"+legacy.PROJECT+"?teamId="+legacy.TEAM
            req=urllib.request.Request(url,headers={"Authorization":"Bearer "+token,
                "Accept":"application/json","Cache-Control":"no-cache"})
            with urllib.request.build_opener(legacy.NoRedirect()).open(req,timeout=25) as r:
                raw=r.read(1024*1024+1)
                if r.status!=200 or len(raw)>1024*1024:raise SafeStop("INVALID_PROVIDER_RESPONSE")
                return json.loads(raw)
    project=read(token)
    if not isinstance(project,dict) or project.get("id")!=legacy.PROJECT:raise SafeStop("WRONG_PROJECT")
    if "autoAssignCustomDomains" not in project:raise SafeStop("AUTO_ASSIGNMENT_MISSING")
    if project["autoAssignCustomDomains"] is not False:raise SafeStop("AUTO_ASSIGNMENT_ENABLED")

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
    size=phase("artifact_metadata",exact_artifact,q,token);work.mkdir()
    archive=work/"reviewed.zip"
    # Never forward Cloudflare, Vercel or private review secrets to the download subprocess.
    child={"PATH":os.environ.get("PATH",""),"HOME":os.environ.get("HOME",""),"CI":"true","GH_TOKEN":token}
    def download():
        with archive.open("xb") as stream:
            result=subprocess.run(["gh","api","--method","GET","repos/"+pub.REPO+"/actions/artifacts/"+q["artifact"]+"/zip"],env=child,stdout=stream,stderr=subprocess.DEVNULL,timeout=120)
        if result.returncode!=0:raise SafeStop("ARTIFACT_DOWNLOAD_FAILED")
        if archive.stat().st_size!=size or p.p.sha256_file(archive)!=q["digest"]:raise SafeStop("ARTIFACT_BYTES_MISMATCH")
    phase("artifact_download",download)
    limits={"manifest.json":8*1024*1024,p.ARCHIVE:p.p.MAX_BYTES,**{"reports/"+n:8*1024*1024 for n in REPORTS}}
    package=work/"package";package.mkdir()
    def unpack():
        with zipfile.ZipFile(archive) as z:
            rows=z.infolist()
            require(len(rows)==len(limits) and {x.filename for x in rows}==set(limits) and sum(x.file_size for x in rows)<=211*1024*1024,"Unexpected ZIP inventory")
            for x in rows:
                require(not x.is_dir() and stat.S_IFMT(x.external_attr>>16) in (0,stat.S_IFREG) and 0<x.file_size<=limits[x.filename],"Unsafe ZIP member")
                out=package/x.filename;out.parent.mkdir(parents=True,exist_ok=True)
                with z.open(x) as a,out.open("xb") as b:shutil.copyfileobj(a,b,1024*1024)
    phase("artifact_unpack",unpack)
    output=work/"project/.cloudflare/output/v1"
    manifest=phase("artifact_restore",p.verify,package,output,{"sourceSha":q["main"],"sourceTree":q["tree"],"sourceRef":"refs/heads/main","runId":q["run"],"runAttempt":q["attempt"]})
    return output.parents[2],manifest["archiveSha256"]
# Staging uses the already exercised, credential-free Node probe shared by
# the branded staging publishers. New production proof URLs use the same
# transport policy; never alter Cloudflare security or bypass a 403.
PUBLIC_PROBE_JS=r"""
const assert=require('node:assert/strict');
const url=process.argv[1];
const proofOrigins=['https://mypkr.app','https://pkr-reloaded-frontend.jeemit1.workers.dev'];
const allowed=new Set([...proofOrigins.flatMap(origin=>[
  origin+'/release-proof.json',origin+'/pkr-app/workspace-proof.json']),
  'https://staging.mypkr.app/pkr-review/review-proof.json',
  'https://mypkr.app/','https://pkr-reloaded-worker.jeemit1.workers.dev/health',
  'https://pkr-reloaded-worker-staging.jeemit1.workers.dev/health']);
(async()=>{
  assert(allowed.has(url),'Unapproved public URL');
  const home=url==='https://mypkr.app/';
  const health=url.endsWith('/health');
  const limit=health?32768:1048576;
  const r=await fetch(url,{redirect:'manual',cache:'no-store',credentials:'omit',
    signal:AbortSignal.timeout(20000)});
  if(r.status!==200){await r.body?.cancel();return {status:r.status};}
  assert.match(r.headers.get('content-type')||'',home?/^text\/html(?:\s*;|\s*$)/i:/^application\/json(?:\s*;|\s*$)/i);
  const cacheControl=r.headers.get('cache-control')||'';
  assert(cacheControl.length<=1024);
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;assert(size<=limit);chunks.push(Buffer.from(value));}
  }finally{await reader.cancel();reader.releaseLock();}
  const content=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
  if(home){assert(/\bPKR\b/i.test(content));return {status:200,home:true};}
  const body=JSON.parse(content);assert(body&&typeof body==='object'&&!Array.isArray(body));
  return {status:200,cacheControl,body};
})().then(result=>process.stdout.write(JSON.stringify(result)+'\n')).catch(()=>{process.exitCode=1;});
"""
def node_public(origin,path,run=subprocess.run):
    child={"PATH":os.environ.get("PATH","")}
    result=run(["node","-e",PUBLIC_PROBE_JS,origin+path],env=child,capture_output=True,text=True,timeout=30)
    if result.returncode!=0 or not 0<len(result.stdout)<=1100000:raise SafeStop("INVALID_PUBLIC_RESPONSE")
    data=json.loads(result.stdout)
    if not isinstance(data,dict) or type(data.get("status")) is not int or not 100<=data["status"]<=599:raise SafeStop("INVALID_PUBLIC_RESPONSE")
    if data["status"]!=200:raise pub.diag.ReadFailure(data["status"])
    if path=="/":
        require(data=={"status":200,"home":True},"Legacy public landing page unavailable")
        return True
    require(set(data)=={"status","cacheControl","body"} and isinstance(data["body"],dict) and isinstance(data["cacheControl"],str) and len(data["cacheControl"])<=1024,"Invalid public JSON proof")
    if path!="/health":require("no-store" in data["cacheControl"].lower(),"Cached public proof")
    return data["body"]
def public(origin,path,stage_read=pub.diag.read_public_json,node_read=node_public):
    kinds={("https://staging.mypkr.app","/release-proof.json"):"branded-frontend-proof",
           ("https://api-staging.mypkr.app","/health"):"branded-api-health"}
    kind=kinds.get((origin,path))
    if kind:
        body,headers=stage_read(kind)
        if path!="/health":require("no-store" in headers.get("Cache-Control","").lower(),"Cached public staging proof")
        return body
    require((origin in (LIVE,HOSTED) and path in ("/release-proof.json","/pkr-app/workspace-proof.json"))
            or (origin=="https://staging.mypkr.app" and path=="/pkr-review/review-proof.json")
            or (origin in (p.API,health.STAGING.removesuffix("/health")) and path=="/health"),
            "Unapproved public origin")
    return node_read(origin,path)
def proof(sha,env,api):return {"schema":1,"commit":sha,"environment":env,"api_origin":api}
def routing_zone(read):
    zone=m.result(read,m.ZPATH)
    require(isinstance(zone,dict) and zone.get("name")=="mypkr.app" and zone.get("id")==m.ZONE and zone.get("status")=="active","Wrong zone")
    return zone
def routing_domains(read):
    doc=read("GET",m.DPATH);rows=doc.get("result")
    require(isinstance(rows,list) and len(rows)<100,"Incomplete custom domain inventory")
    info=doc.get("result_info")
    if info is not None:require(info.get("total_count")==len(rows),"Incomplete custom domain inventory")
    return m.domain_map(rows)
def routing_routes(read):
    routes=m.result(read,m.ZPATH+"/workers/routes")
    require(routes==[],"Unexpected routes")
    return routes
def routing_dns(read):
    doc=read("GET",m.ZPATH+"/dns_records?per_page=100");rows=doc.get("result",[])
    require(isinstance(rows,list) and doc.get("result_info",{}).get("total_count")==len(rows)<=100,"Complete DNS inventory required")
    dns=[{k:r.get(k) for k in ("id","name","type","content","ttl","proxied","priority","data","comment","tags")} for r in rows]
    require(all(isinstance(x["id"],str) and x["id"] for x in dns) and len({x["id"] for x in dns})==len(dns),"Invalid DNS identities")
    dns.sort(key=lambda r:r["id"])
    return dns
def routing(read=m.cloud,independent=False):
    values={};failed=False
    for label,check in (("routing_zone",routing_zone),("routing_domains",routing_domains),
                        ("routing_routes",routing_routes),("routing_dns",routing_dns)):
        try:values[label]=phase(label,check,read)
        except Exception:
            if not independent:raise
            failed=True
    require(not failed,"One or more routing reads were rejected")
    return values["routing_domains"],values["routing_dns"]
def fingerprint(domains,dns):return hashlib.sha256(json.dumps({"domains":domains,"dns":dns},sort_keys=True,separators=(",",":")).encode()).hexdigest()
def before_routing(q,domains,dns):
    require(fingerprint(domains,dns)==q["routing_digest"] and "mypkr.app" not in domains and not any(x.get("service")==TARGET for x in domains.values()),"Unreviewed or already migrated routing")
    web=[x for x in dns if x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME")]
    require(len(web)==1 and web[0]["type"]=="A" and web[0]["content"]=="216.198.79.1" and web[0]["proxied"] is False,"Reviewed Vercel apex record changed")
    return web[0]
def stable_nonweb(before,after):
    return [x for x in before if not (x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME","HTTPS","SVCB","WORKER"))]==[x for x in after if not (x["name"]=="mypkr.app" and x["type"] in ("A","AAAA","CNAME","HTTPS","SVCB","WORKER"))]
def stage_versions(q,read=m.cloud):
    require(m.active(read,m.TARGET)==q["stage_frontend"] and m.active(read,m.API)==q["stage_api"],"Accepted staging changed")
def stage_web(q):
    require(public("https://staging.mypkr.app","/release-proof.json")==proof(q["stage"],"staging","https://api-staging.mypkr.app"),"Staging frontend not exact")
def stage_api(q):
    data=public("https://api-staging.mypkr.app","/health");health.verify_staging(data,q["stage"]);health.verify_host_features(data)
def staged(q,read=m.cloud):
    phase("stage_worker_versions",stage_versions,q,read)
    phase("stage_frontend_proof",stage_web,q)
    phase("stage_api_health",stage_api,q)
def absent(read=m.cloud):
    rows=m.result(read,m.SCRIPTS)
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
        except pub.diag.ReadFailure as exc:
            if i==23 or exc.status not in (404,425,429,500,502,503,504):raise
            time.sleep(5)
        except ValueError:
            if i==23:raise
            time.sleep(5)
DIAGNOSTIC_BASE="9acc9852587f7823159f6d2e358e2ea9f861ccad"
DIAGNOSTIC_TREE="9c1b24f8d4b22fe9383780ea1e3b83ec20e8d9d2"
def diagnostic_context(env,git=pub.git):
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
        and env.get("GITHUB_REF")=="refs/heads/main" and env.get("GITHUB_REF_PROTECTED")=="true"
        and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch"
        and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@refs/heads/main"
        and env.get("PKR_PREFLIGHT_DIAGNOSTIC_ONLY")=="1"
        and env.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED")=="0"
        and review.hosting_only(env),"Explicit protected read-only diagnostic with deployment disabled required")
    head=env.get("GITHUB_SHA")
    require(sha(head) and git("rev-parse","HEAD")==head
        and git("ls-remote","origin","refs/heads/main").split()==[head,"refs/heads/main"]
        and not git("status","--porcelain","--untracked-files=no"),"Protected diagnostic source changed")
    # Old approved receipt is allowed ONLY in diagnostic mode, never in the
    # mutating context. Diagnostic checks the same retained package to isolate
    # the earlier failure without first replacing five approvals and receipts.
    raw=env.get("PKR_CLOUDFLARE_CUTOVER_RECEIPT","")
    require(0<len(raw)<=16000,"Reviewed prior receipt required")
    q=validate(json.loads(raw),DIAGNOSTIC_BASE,review.HOSTING_STAGE,DIAGNOSTIC_TREE)
    require(review.verify_release_source(env,git,q["main"],q["stage"])==q["tree"],"Reviewed prior source changed")
    return q
def get_only(method,path,body=None):
    require(method=="GET" and body is None,"Diagnostic provider access is GET only")
    return m.cloud(method,path)
# Immutable old Vercel source 3bef558... contains the proof utility, but
# neither its package.json prebuild nor Next config generates/serves that
# proof. The approved rollback deployment therefore returns 404 on that URL.
# The narrowly scoped compatibility check uses provider identity AND a public
# health check instead. Never treat a 403, arbitrary missing proof, wrong
# alias, wrong source or any other deployment as accepted.
LEGACY_LIVE_SHA="3bef558f901e80ebd58bf8884efea1c53285a190"
LEGACY_LIVE_DEPLOYMENT="dpl_HUc9cSfKL7RHmG1Rz1bY32mJ6Qc9"
def previous_web_id(q,env):
    receipt=json.loads(env.get("PKR_M0_PRESERVATION_RECEIPT","{}"))
    require(isinstance(receipt,dict) and all(receipt.get(k)==q.get(k) for k in ("main","stage","previous_live","previous_api")),"M0 rollback identity differs from cutover receipt")
    return legacy.deployment_id(receipt.get("previous_frontend_deployment"))
def live_alias(uid,token,api):
    data=api("/v4/aliases/mypkr.app",token)
    require(isinstance(data,dict) and data.get("alias")=="mypkr.app" and data.get("projectId")==legacy.PROJECT
            and data.get("deploymentId")==uid and not data.get("redirect") and not data.get("deletedAt"),"Live Vercel alias changed")
def live_deployment(q,uid,token,api):
    data=api("/v13/deployments/"+uid,token,query={"withGitRepoInfo":"true"})
    return legacy.verify_deployment(data,q["previous_live"],"production",uid)
def require_live_web(q,read=public,api=legacy.api,home=node_public,env=None):
    env=os.environ if env is None else env
    uid=previous_web_id(q,env)
    token=env.get("VERCEL_TOKEN","")
    require(bool(token),"Scoped Vercel read token required")
    phase("live_vercel_alias",live_alias,uid,token,api)
    phase("live_vercel_deployment",live_deployment,q,uid,token,api)
    try:actual=read(LIVE,"/release-proof.json")
    except pub.diag.ReadFailure as exc:
        if exc.status!=404 or q["previous_live"]!=LEGACY_LIVE_SHA or uid!=LEGACY_LIVE_DEPLOYMENT:raise
        phase("live_legacy_home",require,home(LIVE,"/") is True,"Legacy public frontend not healthy")
        return
    require(actual==proof(q["previous_live"],"production",p.API),"Live Vercel frontend changed")
def verify_backup_checkpoint(q,read=m.cloud,env=None):
    env=os.environ if env is None else env
    r=json.loads(env.get("PKR_M0_PRESERVATION_RECEIPT","{}"))
    require(isinstance(r,dict) and r.get("database")==m0.PRODUCTION_DB and all(r.get(k)==q.get(k) for k in ("main","stage","previous_live","previous_api")) and m0.bookmark(r.get("backup_bookmark")),"Invalid prior backup identity")
    data=m.result(read,m.ACCOUNT+"/d1/database/"+m0.PRODUCTION_DB+"/time_travel/bookmark")
    if not isinstance(data,dict) or data.get("bookmark")!=r["backup_bookmark"]:raise SafeStop("BACKUP_CHECKPOINT_CHANGED")
def require_prior_api(q,read=m.cloud):
    api=m.active(read,API);require(api==q["previous_api"],"Production API rollback identity changed");return api
def verify_bindings(read=m.cloud):
    host.verify_bindings(m.result(read,m.SCRIPTS+"/"+API+"/settings")["bindings"])
def diagnostic_dry_run(cli,project,env=None,run=m.cli_command):
    env=os.environ if env is None else env
    if env.get("PKR_DIAGNOSTIC_CLI_READY")!="1" or not cli.is_absolute() or not cli.is_file():
        raise SafeStop("CLI_NOT_READY")
    return run([str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)

def diagnose(a):
    # Never enter production context, M0 capture, a live deploy, a provider PUT,
    # an authenticated app operation or a database export. Run independent
    # checks even if one fails, reporting fixed safe codes only.
    q=phase("prior_receipt_identity",diagnostic_context,os.environ)
    token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(bool(token),"Scoped read token required")
    failed=[]
    def probe(label,action,*args):
        try:return True,phase(label,action,*args)
        except Exception:failed.append(label);return False,None
    probe("prior_receipt_approvals",review.validate_selected_review,os.environ,q["main"],q["tree"],q["stage"],int(time.time()))
    probe("production_backup_receipt",lambda:m0.validate_receipt(json.loads(os.environ.get("PKR_M0_PRESERVATION_RECEIPT","{}")),q,int(time.time())))
    probe("production_backup_checkpoint",verify_backup_checkpoint,q,get_only)
    probe("vercel_project_hold",vercel_project_hold,os.environ.get("VERCEL_TOKEN"))
    probe("accepted_staging_ci",lambda:review.verify_ci(review.read_runs(q["stage"],token),q["stage"]))
    try:
        project,_=restore(q,token,a.workspace)
        probe("frontend_dry_run",diagnostic_dry_run,a.cli,project)
    except Exception:failed.append("artifact_restore")
    probe("stage_worker_versions",stage_versions,q,get_only)
    probe("stage_frontend_proof",stage_web,q)
    probe("stage_api_health",stage_api,q)
    ok,value=probe("routing_inventory",routing,get_only,True)
    if ok:probe("routing_baseline",before_routing,q,*value)
    probe("production_frontend_absent",absent,get_only)
    probe("live_vercel_proof",require_live_web,q)
    probe("production_api_identity",require_prior_api,q,get_only)
    probe("production_api_bindings",verify_bindings,get_only)
    if failed:raise SystemExit("Read-only preflight identified failed checks; no production changes attempted.")
    print("PASS read-only prior package and provider preflight; no production approval or write.",flush=True)

def main():
    a=argparse.ArgumentParser();a.add_argument("mode",choices=("prepare","publish","diagnose"));a.add_argument("--workspace",required=True,type=Path);a.add_argument("--cli",required=True,type=Path);a=a.parse_args()
    if a.mode=="diagnose":return diagnose(a)
    require(os.environ.get("PKR_PREFLIGHT_DIAGNOSTIC_ONLY","0")=="0","Diagnostic cannot enter publish mode")
    q=phase("protected_release_context",context,os.environ);token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(bool(token) and a.cli.is_absolute() and a.cli.is_file(),"Reviewed CLI and scoped read token required")
    phase("vercel_project_hold",vercel_project_hold,os.environ.get("VERCEL_TOKEN"))
    phase("accepted_staging_ci",lambda:review.verify_ci(review.read_runs(q["stage"],token),q["stage"]))
    project,archive=restore(q,token,a.workspace)
    ep=a.workspace/"rollout-evidence.json"
    phase("frontend_dry_run",m.cli_command,[str(a.cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
    staged(q);phase("current_release_identity",current,q);domains,dns=phase("routing_inventory",routing);web=phase("routing_baseline",before_routing,q,domains,dns);phase("production_frontend_absent",absent)
    phase("live_vercel_proof",require_live_web,q)
    api=phase("production_api_identity",require_prior_api,q) if a.mode=="prepare" else m.active(m.cloud,API)
    phase("production_api_bindings",verify_bindings)
    if a.mode=="prepare":phase("production_backup_checkpoint",verify_backup_checkpoint,q)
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
    phase("live_vercel_proof",require_live_web,q)
    e["state"]="detached_frontend_verified";m.save(ep,e)
    if not q["allow_domain_cutover"]:
        print("PASS detached Cloudflare production frontend; live Vercel remains");return
    require(os.environ.get("PKR_PRODUCTION_DOMAIN_CUTOVER_APPROVED_SHA")==q["main"],"Separate exact apex cutover approval required")
    current(q);staged(q);require(routing()==(domains,dns) and active()==version and m.active(m.cloud,API)==api,"Cutover baseline changed")
    phase("vercel_project_hold",vercel_project_hold,os.environ.get("VERCEL_TOKEN"))
    phase("live_vercel_proof",require_live_web,q)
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
