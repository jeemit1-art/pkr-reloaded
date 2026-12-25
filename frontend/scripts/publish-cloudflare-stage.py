#!/usr/bin/env python3
"""Isolated frontend publish from an already reviewed build package.

Only a protected manual GitHub staging job or an explicit one-time
release-branch request can call the publish phase. Environment review remains mandatory.
No production domain, data binding, credentials or trigger changes.
A separately scoped coordinated staging request can replace the exact reviewed
staging frontend version, after the backend preflight, before backend handoff.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import urllib.request
import urllib.error
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def load(name,file):
    spec=importlib.util.spec_from_file_location(name,file)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

diag=load("stage_diagnostics",ROOT/"worker/scripts/stage_diagnostics.py")
restore=load("restore_stage",HERE/"verify-cloudflare-stage-package.py")
pack=restore.pack
release=load("release_checks",ROOT/"worker/scripts/check-launch-readiness.py")
REPO=pack.REPOSITORY
REPO_ID=1172349094
BRANCH=release.BRANCH
REF="refs/heads/"+BRANCH
ACCOUNT="4b4794b983d6966f4207d2ff4fd8c991"
WORKER=pack.TARGET
WORKERS_PATH="/workers/scripts"
WORKFLOW=".github/workflows/staging-isolation.yml"
REQUEST_WORKFLOW=".github/workflows/cloudflare-stage-request.yml"
REQUEST_FILE=".github/pkr-stage-publish-request.json"
ARTIFACT="pkr-cloudflare-frontend-stage-package"
EXPECTED_ROOT={"producer":{"name":"@cloudflare/vite-plugin","version":"2.2.3"},
               "settings":{"accountId":ACCOUNT},"buildContext":{"isPreview":False,"mode":"production"}}
EXPECTED_WORKER={"name":WORKER,"compatibilityDate":"2026-11-02",
                 "assets":{"htmlHandling":"none","notFoundHandling":"none",
                           "runWorkerFirst":["/*","!/_next/static/*","!/*/_next/static/*"]},
                 "env":{"ASSETS":{"type":"assets"}},
                 "manifest":{"type":"partial","mainModule":"index.js","modules":{}}}
SHA=re.compile(r"[a-f0-9]{40}")
HASH=re.compile(r"[a-f0-9]{64}")
NUMBER=re.compile(r"[1-9][0-9]{0,19}")
require=pack.require

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def get_json(url,token,limit=4*1024*1024):
    require(bool(token),"Scoped read credential required")
    req=urllib.request.Request(url,headers={"Authorization":"Bearer "+token,"Accept":"application/json","Cache-Control":"no-cache"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=30) as response:
            require(response.status==200,"Unexpected provider response")
            data=response.read(limit+1)
            require(len(data)<=limit,"Provider response too large")
            return json.loads(data)
    except urllib.error.HTTPError as exc:
        raise diag.ReadFailure(exc.code) from None
    except Exception:
        raise ValueError("Provider read failed; no publish permitted") from None

def git(*args):
    return subprocess.check_output(["git",*args],cwd=ROOT,text=True,stderr=subprocess.DEVNULL,timeout=30).strip()

def read_request_json(path):
    return restore.checked_json(Path(path),1024*1024)

def request_context(env,git_fn=git,read_json=read_request_json):
    """An explicit newly committed request is the only allowed push trigger."""
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==REPO
            and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+REQUEST_WORKFLOW+"@"+REF
            and SHA.fullmatch(sha) and git_fn("rev-parse","HEAD")==sha,
            "Protected exact PKR request workflow required")
    require(not git_fn("status","--porcelain","--untracked-files=no"),"Tracked checkout changed")
    parent=git_fn("rev-parse","HEAD^")
    require(SHA.fullmatch(parent),"Single request commit parent required")
    payload=read_json(env.get("GITHUB_EVENT_PATH",""))
    require(isinstance(payload,dict) and payload.get("before")==parent and payload.get("after")==sha
            and payload.get("ref")==REF and payload.get("forced") is False
            and payload.get("deleted") is False and payload.get("created") is False
            and (payload.get("repository") or {}).get("id")==REPO_ID
            and (payload.get("repository") or {}).get("full_name")==REPO,
            "Unexpected or stale push event")
    require(git_fn("diff","--name-only",parent,sha,"--",REQUEST_FILE)==REQUEST_FILE,
            "A new one-time staging request must be committed")
    expected={"schema":1,"operation":"initial_cloudflare_frontend_staging_only",
              "branch":BRANCH,"base_sha":parent,"target":WORKER,
              "requires_environment_review":True,"allow_production":False,"allow_api_handoff":False}
    request=read_json(ROOT/REQUEST_FILE)
    require(isinstance(request,dict),"Invalid staging request")
    handoff=None
    if request.get("operation")=="coordinated_cloudflare_staging_handoff":
        handoff=request.get("previous_frontend")
        require(isinstance(handoff,dict) and set(handoff)=={"sha","deploymentId","versionId"}
                and isinstance(handoff["sha"],str) and SHA.fullmatch(handoff["sha"])
                and all(isinstance(handoff[k],str) and re.fullmatch(r"[0-9a-f-]{36}",handoff[k])
                        for k in ("deploymentId","versionId")),"Exact prior hosted frontend baseline required")
        expected={**expected,"operation":"coordinated_cloudflare_staging_handoff",
                  "allow_api_handoff":True,"previous_frontend":handoff}
    require(request==expected,"Unapproved request contents or previous source")
    tree=git_fn("rev-parse","HEAD^{tree}")
    require(SHA.fullmatch(tree),"Exact request tree required")
    return {"sha":sha,"tree":tree,**({"handoff":handoff} if handoff else {})}

def context(env,git_fn=git,read_json=read_request_json):
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REF")==REF
            and env.get("GITHUB_REF_PROTECTED")=="true",
            "Protected PKR staging context required")
    request={}
    if env.get("GITHUB_EVENT_NAME")=="push":
        request=request_context(env,git_fn,read_json)
    else:
        require(env.get("GITHUB_EVENT_NAME")=="workflow_dispatch","Manual dispatch or explicit protected request required")
    require(env.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1","Administrator has not enabled the protected frontend staging publisher")
    sha=env.get("EXPECTED_COMMIT","")
    run=env.get("BUILD_RUN_ID","")
    artifact=env.get("BUILD_ARTIFACT_ID","")
    digest=env.get("BUILD_ARCHIVE_SHA256","")
    require(SHA.fullmatch(sha) and sha==env.get("GITHUB_SHA") and git_fn("rev-parse","HEAD")==sha,
            "Exact current staging checkout required")
    require(not git_fn("status","--porcelain","--untracked-files=no"),"Tracked checkout changed")
    tree=git_fn("rev-parse","HEAD^{tree}")
    require(SHA.fullmatch(tree) and NUMBER.fullmatch(run) and NUMBER.fullmatch(artifact) and HASH.fullmatch(digest),
            "Exact reviewed run, artifact and archive hash required")
    return {"sha":sha,"tree":tree,"run":run,"artifact":artifact,"digest":digest,
            **({"handoff":request["handoff"]} if request.get("handoff") else {})}

def github(path,token):
    require(path.startswith("/") and not path.startswith("//"),"Invalid GitHub read")
    return get_json("https://api.github.com/repos/"+REPO+path,token)

def verify_ref(doc,sha):
    require(doc.get("ref")==REF and (doc.get("object") or {}).get("type")=="commit" and doc["object"].get("sha")==sha,
            "Staging branch has moved; stop")

def verify_run(doc,identity):
    require(doc.get("id")==int(identity["run"]) and doc.get("path")==WORKFLOW and doc.get("event")=="push"
            and doc.get("head_sha")==identity["sha"] and doc.get("head_branch")==BRANCH
            and (doc.get("head_repository") or {}).get("full_name")==REPO
            and (doc.get("repository") or {}).get("full_name")==REPO
            and doc.get("status")=="completed" and doc.get("conclusion")=="success",
            "Use the successful exact release-branch PUSH build, not a PR merge build")

def verify_artifact(doc,identity):
    rows=doc.get("artifacts")
    require(isinstance(rows,list) and doc.get("total_count")==len(rows) and len(rows)<=100,"Incomplete artifact inventory")
    matches=[row for row in rows if row.get("name")==ARTIFACT]
    require(len(matches)==1,"Expected one retained frontend stage package")
    row=matches[0]
    run=row.get("workflow_run") or {}
    size=row.get("size_in_bytes")
    digest=row.get("digest","")
    require(row.get("id")==int(identity["artifact"]) and row.get("expired") is False
            and run.get("id")==int(identity["run"]) and run.get("repository_id")==REPO_ID
            and run.get("head_repository_id")==REPO_ID and run.get("head_sha")==identity["sha"]
            and run.get("head_branch")==BRANCH and type(size) is int and 0<size<=pack.MAX_BYTES
            and isinstance(digest,str) and re.fullmatch(r"sha256:[a-f0-9]{64}",digest),
            "Wrong, expired or unverified GitHub build artifact")
    return size,digest[7:]

def trusted_artifact(identity,token):
    verify_ref(github("/git/ref/heads/"+BRANCH,token),identity["sha"])
    verify_run(github("/actions/runs/"+identity["run"],token),identity)
    # Existing exact-candidate required PR gates, in addition to the push
    # package build. This does not replace private commercial acceptance.
    release.verify_ci(release.read_runs(identity["sha"],token),identity["sha"])
    return verify_artifact(github("/actions/runs/"+identity["run"]+"/artifacts?per_page=100",token),identity)

def validate_config(root):
    root_config=restore.checked_json(root/"config.json",1024*1024)
    worker_config=restore.checked_json(root/"workers/default/worker.config.json",1024*1024)
    require(root_config==EXPECTED_ROOT,"Unexpected account, producer, mode or extra Build Output settings")
    require(worker_config==EXPECTED_WORKER,"Unexpected Worker, binding, trigger, compatibility or manifest configuration")
    require({x.name for x in (root/"workers").iterdir()}=={"default"},"Unexpected additional Worker")
    require((root/"workers/default/bundle/index.js").is_file(),"Worker entry module missing")
    # The exact observed artifact has only these top-level configuration items.
    require({x.name for x in root.iterdir()}=={"config.json","workers"},"Unexpected Build Output root entries")
    return True

def download(identity,token,archive,size,digest):
    require(not archive.exists(),"Refuse to replace a reviewed downloaded artifact")
    child={k:v for k,v in os.environ.items() if k not in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY","PKR_STAGE_GITHUB_READ_TOKEN")}
    child["GH_TOKEN"]=token
    with archive.open("xb") as stream:
        result=subprocess.run(["gh","api","--method","GET","repos/"+REPO+"/actions/artifacts/"+identity["artifact"]+"/zip"],
                              env=child,stdout=stream,stderr=subprocess.DEVNULL,timeout=120)
    require(result.returncode==0 and archive.stat().st_size==size and pack.sha256_file(archive)==digest,
            "Downloaded GitHub archive differs from provider evidence")

def extract_verified_zip(archive,package,size,digest):
    require(archive.is_file() and not archive.is_symlink() and archive.stat().st_size==size
            and pack.sha256_file(archive)==digest,"GitHub artifact archive hash mismatch")
    require(not package.exists(),"Package target already exists")
    limits={"manifest.json":8*1024*1024,"candidate-evidence.json":32768,
            "cloudflare-build-output-v1.tar.gz":pack.MAX_BYTES}
    with zipfile.ZipFile(archive) as source:
        rows=source.infolist()
        require(len(rows)==len(limits) and {row.filename for row in rows}==set(limits),"Unexpected artifact ZIP entries")
        for row in rows:
            mode=(row.external_attr>>16)&0xffff
            require(not row.is_dir() and stat.S_IFMT(mode) in (0,stat.S_IFREG) and 0<row.file_size<=limits[row.filename],
                    "Unsafe artifact ZIP member")
        package.mkdir()
        for row in rows:
            with source.open(row) as inp,(package/row.filename).open("xb") as out:
                shutil.copyfileobj(inp,out,1024*1024)
            require((package/row.filename).stat().st_size==row.file_size,"Artifact ZIP size mismatch")

def restore_project(archive,workspace,identity,size,digest):
    workspace.mkdir()
    package=workspace/"package"
    extract_verified_zip(archive,package,size,digest)
    output=workspace/"project/.cloudflare/output/v1"
    restore.verify(package,output,identity["sha"],identity["sha"],identity["tree"],identity["run"],identity["digest"])
    validate_config(output)
    return workspace/"project",output

def cf_read(path,token):
    require(path in (WORKERS_PATH,"/workers/subdomain","/workers/domains",
                     WORKERS_PATH+"/"+WORKER+"/settings",WORKERS_PATH+"/"+WORKER+"/deployments"),
            "Unapproved provider endpoint")
    value=get_json("https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT+path,token)
    require(value.get("success") is True,"Cloudflare read not confirmed")
    return value.get("result")

def initial_preflight(read):
    workers=read(WORKERS_PATH)
    require(isinstance(workers,list) and len(workers)<100 and all(isinstance(x,dict) for x in workers),
            "Complete Cloudflare script list required")
    names=[x.get("id") for x in workers]
    require("pkr-reloaded-worker" in names and "pkr-reloaded-worker-staging" in names
            and WORKER not in names,"Initial publisher refuses to replace an existing frontend or target the wrong account")
    require(read("/workers/subdomain").get("subdomain")=="jeemit1","Unexpected Workers subdomain")
    domains=read("/workers/domains")
    require(isinstance(domains,list) and not any(x.get("service")==WORKER for x in domains),"Unexpected existing frontend custom domain")
    return domains

def verify_remote(read,before):
    settings=read(WORKERS_PATH+"/"+WORKER+"/settings")
    bindings=settings.get("bindings")
    require(isinstance(bindings,list) and len(bindings)==1 and all(x.get("name")=="ASSETS" and x.get("type")=="assets" for x in bindings),
            "Published frontend must have exactly its public ASSETS binding")
    require(read("/workers/domains")==before,"Custom domain inventory changed during publish; inspect immediately")
    deployed=read(WORKERS_PATH+"/"+WORKER+"/deployments").get("deployments",[])
    require(bool(deployed),"Missing hosted frontend deployment")
    current=deployed[0]
    versions=current.get("versions",[])
    require(len(versions)==1 and versions[0].get("percentage")==100,"Unexpected frontend traffic split")
    for value in (current.get("id"),versions[0].get("version_id")):
        require(isinstance(value,str) and re.fullmatch(r"[0-9a-f-]{36}",value),"Unexpected deployed version identity")
    return {"deploymentId":current["id"],"versionId":versions[0]["version_id"]}

def verify_prior_frontend(sha):
    request=urllib.request.Request("https://pkr-reloaded-frontend-staging.jeemit1.workers.dev/release-proof.json",
                                  headers={"Cache-Control":"no-cache","Accept":"application/json"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=25) as response:
            require(response.status==200 and "no-store" in response.headers.get("Cache-Control","").lower(),
                    "Prior hosted proof unavailable or cached")
            data=response.read(4097)
        require(len(data)<=4096 and json.loads(data)=={"schema":1,"commit":sha,"environment":"staging",
                    "api_origin":"https://pkr-reloaded-worker-staging.jeemit1.workers.dev"},
                "Prior hosted source does not match reviewed baseline")
    except Exception:
        raise ValueError("Prior hosted frontend proof does not match; stop before replacing it") from None

def update_preflight(read,baseline,proof=verify_prior_frontend):
    workers=read(WORKERS_PATH)
    require(isinstance(workers,list) and len(workers)<100 and all(isinstance(x,dict) for x in workers),
            "Complete Cloudflare script list required")
    names=[x.get("id") for x in workers]
    require(all(names.count(n)==1 for n in ("pkr-reloaded-worker","pkr-reloaded-worker-staging",WORKER)),
            "Existing isolated frontend and API identities required")
    require(read("/workers/subdomain").get("subdomain")=="jeemit1","Unexpected Workers subdomain")
    domains=read("/workers/domains")
    require(isinstance(domains,list) and not any(x.get("service")==WORKER for x in domains),
            "Frontend staging must not have custom domains")
    previous=verify_remote(read,domains)
    require(previous=={"deploymentId":baseline["deploymentId"],"versionId":baseline["versionId"]},
            "Staging frontend deployment changed; review before replacing")
    proof(baseline["sha"])
    return domains

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"))
    p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path)
    a=p.parse_args()
    identity=diag.phase("request_context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    size,digest=diag.phase("trusted_artifact",trusted_artifact,identity,token)
    work=a.workspace
    archive=work/"reviewed.zip"
    if a.mode=="prepare":
        require(not any(os.environ.get(x) for x in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free package preparation required")
        work.mkdir()
        download(identity,token,archive,size,digest)
        restore_project(archive,work/"prepared",identity,size,digest)
        print("Exact successful release push, ten PR gates, GitHub archive and staging-only Build Output verified.")
        return
    require(a.cli is not None and a.cli.is_absolute() and a.cli.is_file(),"Reviewed pinned cf executable required")
    cf_token=os.environ.get("CLOUDFLARE_API_TOKEN","")
    require(bool(cf_token) and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==ACCOUNT,"Scoped staging Cloudflare credential and exact account required")
    project,output=diag.phase("restore_package",restore_project,archive,work/"publish",identity,size,digest)
    read=lambda path:cf_read(path,cf_token)
    handoff=identity.get("handoff")
    if handoff:
        # The existing protected workflow has checked the exact isolated backend,
        # its schema, secret binding types and old frontend proof before this step.
        # Re-run the read-only backend preflight here so direct invocation cannot
        # bypass that requirement. Only the already approved environment has tokens.
        def backend_check():
            preflight=subprocess.run(["python3",str(ROOT/"worker/scripts/deploy-offline-staging.py"),
                 "--expected-commit",identity["sha"],"--frontend","cloudflare","--preflight-only",
                 "--existing-frontend-commit",handoff["sha"]],cwd=ROOT,capture_output=True,text=True,timeout=300)
            for line in diag.safe_lines(preflight.stdout):print(line,flush=True)
            require(preflight.returncode==0,"Protected backend preflight failed; no frontend replacement")
        diag.phase("backend_preflight",backend_check)
        before=diag.phase("frontend_baseline",update_preflight,read,handoff)
        print("Verified previous isolated frontend version and backend readiness.",flush=True)
    else:
        before=diag.phase("frontend_baseline",initial_preflight,read)
    # Recheck current protected release head immediately before provider mutation.
    diag.phase("current_head",lambda:verify_ref(github("/git/ref/heads/"+BRANCH,token),identity["sha"]))
    child=dict(os.environ)
    child.pop("PKR_STAGE_GITHUB_READ_TOKEN",None)
    child.pop("GH_TOKEN",None)
    child.pop("GITHUB_TOKEN",None)
    command=[str(a.cli),"deploy","--prebuilt","--no-provision","--message","PKR isolated staging "+identity["sha"],"--tag",identity["sha"]]
    def publish():
        result=subprocess.run(command,cwd=project,env=child,capture_output=True,timeout=600)
        require(result.returncode==0,"Frontend publish not confirmed; inspect Cloudflare before any retry")
    diag.phase("frontend_publish",publish)
    remote=diag.phase("frontend_readback",verify_remote,read,before)
    if handoff:
        require(remote["versionId"]!=handoff["versionId"] and remote["deploymentId"]!=handoff["deploymentId"],
                "Replacement frontend version not confirmed")
    evidence={"schema":1,"target":WORKER,**identity,**remote,"remoteFrontendPublished":True,
              "hostedRuntimeAccepted":False,"backendHandoffAccepted":False,"commercialApproval":False}
    (work/"publish-evidence.json").write_text(json.dumps(evidence,indent=2)+"\n")
    print("Isolated Cloudflare frontend published; hosted verification still required.")

if __name__=="__main__":
    try:main()
    except (ValueError,RuntimeError,OSError,KeyError,TypeError,AttributeError,subprocess.SubprocessError,zipfile.BadZipFile):
        raise SystemExit("Protected frontend stage publisher stopped. Inspect current reviewed source, package, permissions and provider state; do not force or retry an uncertain publish.") from None
