#!/usr/bin/env python3
"""PKR frontend deployment proof and explicitly gated production promotion.
Only public release metadata is read from deployments. Provider credentials stay
in the protected job. Never follow redirects carrying authorization headers.
"""
import argparse
import json
import os
import re
import subprocess
import time
import urllib.parse
import urllib.request

PROJECT="prj_yQnrbAQ3x4asrQOADk8xDA17MuGt"
TEAM="team_3bbE4TRzYZu61DcLZ8Y43fcz"
REPO="jeemit1-art/pkr-reloaded"
BRANCH="release/pkr-store-beta-preflight-20261211"
STAGE_ALIAS="pkr-reloaded-git-release-pkr-store-0293f1-jeemit1-arts-projects.vercel.app"
STAGING="https://pkr-reloaded-worker-staging.jeemit1.workers.dev"
PRODUCTION="https://pkr-reloaded-worker.jeemit1.workers.dev"
SHA=re.compile(r"[a-f0-9]{40}")
DEPLOYMENT=re.compile(r"dpl_[A-Za-z0-9]+")
HOST=re.compile(r"pkr-reloaded-[a-z0-9-]+-jeemit1-arts-projects\.vercel\.app")

def require(ok,message):
    if not ok: raise RuntimeError(message)

def exact_sha(value):
    require(isinstance(value,str) and SHA.fullmatch(value),"Exact reviewed source SHA required")
    return value

def deployment_id(value):
    require(isinstance(value,str) and DEPLOYMENT.fullmatch(value),"Exact Vercel deployment ID required")
    return value

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def get_json(url,headers=None,method="GET",body=None,allow_empty=False):
    request=urllib.request.Request(url,headers={"Accept":"application/json","Cache-Control":"no-cache",**(headers or {})},
                                   method=method,data=body)
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=25) as response:
            raw=response.read(1024*1024+1)
            require(len(raw)<=1024*1024,"Provider response too large")
            if not raw.strip() and allow_empty:return {}
            return json.loads(raw)
    except Exception as exc:
        # No response body, URL with auth parameters or credential is logged.
        raise RuntimeError("Release HTTP request failed: "+type(exc).__name__) from None

def api(path,token,method="GET",query=None):
    require(bool(token),"Scoped Vercel release token is required in the protected environment")
    require(path.startswith("/") and "://" not in path and "?" not in path,"Invalid provider endpoint")
    q=urllib.parse.urlencode({"teamId":TEAM,**(query or {})})
    return get_json("https://api.vercel.com"+path+"?"+q,{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
                    method,b"{}" if method=="POST" else None,allow_empty=method=="POST")

def metadata(lookup,token):
    require(isinstance(lookup,str) and (DEPLOYMENT.fullmatch(lookup) or lookup==STAGE_ALIAS),"Unapproved deployment lookup")
    return api("/v13/deployments/"+lookup,token,query={"withGitRepoInfo":"true"})

def verify_deployment(data,commit,environment,expected_id=None):
    exact_sha(commit)
    project=data.get("projectId") or (data.get("project") or {}).get("id")
    require(project==PROJECT and data.get("name")=="pkr-reloaded","Wrong Vercel project")
    uid=deployment_id(data.get("id") or data.get("uid"))
    if expected_id is not None: require(uid==deployment_id(expected_id),"Vercel deployment identity mismatch")
    require((data.get("readyState") or data.get("state"))=="READY","Vercel deployment is not ready")
    target="production" if environment=="production" else None
    require(environment in ("production","staging") and data.get("target")==target,"Wrong Vercel deployment target")
    meta=data.get("meta") or {}
    expected_branch="main" if environment=="production" else BRANCH
    require(meta.get("githubOrg")=="jeemit1-art" and meta.get("githubRepo")=="pkr-reloaded" and
            meta.get("githubCommitSha")==commit and meta.get("githubCommitRef")==expected_branch,
            "Wrong Vercel repository, branch or commit")
    source=data.get("gitSource") or {}
    if source.get("sha"): require(source.get("sha")==commit,"Vercel Git source differs from commit")
    host=data.get("url")
    require(isinstance(host,str) and HOST.fullmatch(host),"Unexpected immutable Vercel hostname")
    return uid,host

def verify_proof(proof,commit,environment):
    expected={"schema":1,"commit":exact_sha(commit),"environment":environment,
              "api_origin":PRODUCTION if environment=="production" else STAGING}
    require(environment in ("staging","production") and proof==expected,
            "Frontend runtime proof differs from the reviewed commit or exact API environment")

def read_proof(host,bypass=None):
    require(HOST.fullmatch(host) or host==STAGE_ALIAS or host=="mypkr.app","Unapproved proof hostname")
    # Use existing authorised automation credentials only if already configured.
    # The public live domain never receives the bypass header.
    headers={"x-vercel-protection-bypass":bypass} if bypass and host!="mypkr.app" else {}
    return get_json("https://"+host+"/release-proof.json",headers)

def verify_stage(commit,uid,token,bypass):
    exact_sha(commit);deployment_id(uid)
    _,host=verify_deployment(metadata(uid,token),commit,"staging",uid)
    alias_id,_=verify_deployment(metadata(STAGE_ALIAS,token),commit,"staging",uid)
    require(alias_id==uid,"Staging branch alias does not serve the accepted deployment")
    verify_proof(read_proof(host,bypass),commit,"staging")
    verify_proof(read_proof(STAGE_ALIAS,bypass),commit,"staging")
    print("Accepted immutable staging preview and branch-alias proof verified.")

def require_project_hold(token):
    project=api("/v9/projects/"+PROJECT,token)
    require(project.get("id")==PROJECT and project.get("autoAssignCustomDomains") is False,
            "Vercel production auto-assignment must be disabled before release")

def require_commercial_hosting(token):
    team=api("/v2/teams/"+TEAM,token)
    require(team.get("id")==TEAM and (team.get("billing") or {}).get("plan") in ("pro","enterprise"),
            "Commercial Vercel hosting eligibility is not verified; no production changes")

def current_main(commit):
    try:
        value=subprocess.check_output(["git","ls-remote","origin","refs/heads/main"],
                                      text=True,stderr=subprocess.DEVNULL,timeout=30).split()
    except Exception: raise RuntimeError("Cannot verify current main source") from None
    require(value==[commit,"refs/heads/main"],"Main moved; stop the outdated release")

def verify_production_context(env):
    require(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REF")=="refs/heads/main" and
            env.get("GITHUB_REF_PROTECTED")=="true","Protected PKR main is required")
    expected=exact_sha(env.get("GITHUB_SHA"))
    try: head=subprocess.check_output(["git","rev-parse","HEAD"],text=True,stderr=subprocess.DEVNULL,timeout=20).strip()
    except Exception: raise RuntimeError("Cannot verify checkout") from None
    require(head==expected,"Production checkout differs from selected source")
    current_main(expected)
    return expected

def select_production(commit,token,uid=None):
    if uid:
        data=metadata(deployment_id(uid),token)
        return verify_deployment(data,commit,"production",uid)
    for attempt in range(24):
        result=api("/v6/deployments",token,query={"projectId":PROJECT,"sha":commit,"target":"production","limit":20})
        candidates=[d for d in result.get("deployments",[]) if
                    (d.get("meta") or {}).get("githubCommitSha")==commit and
                    (d.get("readyState") or d.get("state"))=="READY" and d.get("target")=="production"]
        require(len(candidates)<=1,"Multiple production candidates; select the exact reviewed deployment ID")
        if candidates:
            uid=deployment_id(candidates[0].get("uid") or candidates[0].get("id"))
            return verify_deployment(metadata(uid,token),commit,"production",uid)
        if attempt<23: time.sleep(10)
    raise RuntimeError("No ready exact-source production build; no promotion")

def worker_ready(commit):
    value=get_json(PRODUCTION+"/health")
    require(value.get("ok") is True and value.get("service")=="pkr-reloaded-worker" and
            value.get("environment")=="production" and value.get("release_commit")==commit and
            value.get("features",{}).get("settlement_v2") is True,"Production Worker is not serving the reviewed release")

def promote(commit,token,bypass,uid):
    require_project_hold(token)
    require_commercial_hosting(token)
    uid,host=select_production(commit,token,uid)
    verify_proof(read_proof(host,bypass),commit,"production")
    worker_ready(commit)
    current_main(commit)
    # Capture rollback identity without changing the existing deployment.
    current=api("/v13/deployments/mypkr.app",token)
    prior=deployment_id(current.get("id") or current.get("uid"))
    require((current.get("projectId") or (current.get("project") or {}).get("id"))==PROJECT and
            current.get("target")=="production","Cannot verify current production rollback candidate")
    print("Previous production frontend deployment: "+prior,flush=True)
    if prior!=uid:
        api("/v10/projects/"+PROJECT+"/promote/"+uid,token,method="POST")
    for attempt in range(24):
        try:
            verify_proof(read_proof("mypkr.app"),commit,"production")
            worker_ready(commit)
            print("Production frontend and Worker exact-source proof verified: "+uid)
            return
        except RuntimeError:
            if attempt<23: time.sleep(5)
    raise RuntimeError("Production promotion verification failed; inspect recorded rollback ID before retry")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--staging",action="store_true")
    group.add_argument("--promote",action="store_true")
    args=parser.parse_args()
    env=os.environ
    expected=verify_production_context(env)
    token=env.get("VERCEL_TOKEN")
    bypass=env.get("VERCEL_AUTOMATION_BYPASS_SECRET")
    require_project_hold(token)
    if args.staging:
        # Run this before Worker/D1 mutations, not merely before frontend promotion.
        require_commercial_hosting(token)
        verify_stage(exact_sha(env.get("PKR_ACCEPTED_STAGE_SHA")),
                     deployment_id(env.get("PKR_ACCEPTED_STAGE_FRONTEND_ID")),token,bypass)
    else:
        require(env.get("PKR_AUTO_FRONTEND_PROMOTION")=="1","Explicit frontend promotion opt-in required")
        promote(expected,token,bypass,env.get("PKR_PRODUCTION_FRONTEND_ID"))

if __name__=="__main__":
    try:main()
    except (RuntimeError,ValueError,KeyError,TypeError,AttributeError,OSError,subprocess.SubprocessError) as exc:
        raise SystemExit("Frontend release stopped: "+(str(exc) if type(exc) is RuntimeError else type(exc).__name__)) from None
