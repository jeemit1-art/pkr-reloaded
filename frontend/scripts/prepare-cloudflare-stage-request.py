#!/usr/bin/env python3
"""Credential-free orchestration for a single protected staging request.

This job does not publish. The existing publisher re-verifies everything
after GitHub environment approval and only replaces an explicitly reviewed staging baseline.
"""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
import urllib.parse

spec=importlib.util.spec_from_file_location("publisher",Path(__file__).with_name("publish-cloudflare-stage.py"))
pub=importlib.util.module_from_spec(spec)
spec.loader.exec_module(pub)
require=pub.require

def latest_runs(doc,paths,sha,event):
    rows=doc.get("workflow_runs")
    require(isinstance(rows,list) and type(doc.get("total_count")) is int
            and doc["total_count"]==len(rows) and len(rows)<=100,"Incomplete workflow inventory")
    chosen={}
    for row in rows:
        path=row.get("path")
        if path not in paths:continue
        require(row.get("head_sha")==sha and row.get("head_branch")==pub.BRANCH
                and row.get("event")==event and (row.get("head_repository") or {}).get("full_name")==pub.REPO
                and all(type(row.get(k)) is int and row[k]>0 for k in ("id","run_number","run_attempt")),
                "Unexpected workflow identity")
        key=(row["run_number"],row["run_attempt"],row["id"])
        if path not in chosen or key>chosen[path][0]:chosen[path]=(key,row)
    return {p:v[1] for p,v in chosen.items()}

def ready_run(push_doc,pr_doc,sha):
    pushes=latest_runs(push_doc,{pub.WORKFLOW},sha,"push")
    checks=latest_runs(pr_doc,set(pub.release.WORKFLOWS),sha,"pull_request")
    for row in [*pushes.values(),*checks.values()]:
        if row.get("status")=="completed":
            require(row.get("conclusion")=="success","Required exact candidate run failed; no staging deployment")
    if set(checks)!=set(pub.release.WORKFLOWS) or set(pushes)!={pub.WORKFLOW}:return None
    if any(row.get("status")!="completed" for row in [*pushes.values(),*checks.values()]):return None
    pub.release.verify_ci(pr_doc,sha)
    push=pushes[pub.WORKFLOW]
    pub.verify_run(push,{"sha":sha,"run":str(push["id"])})
    return str(push["id"])

def wait_for_build(sha,token):
    # Browser shards permit 25 minutes after a runner starts. Include runner
    # queue time and artifact finalisation without relaxing any acceptance gate.
    deadline=time.monotonic()+2400
    query=urllib.parse.urlencode({"head_sha":sha,"event":"push","per_page":100})
    while time.monotonic()<deadline:
        pub.verify_ref(pub.github("/git/ref/heads/"+pub.BRANCH,token),sha)
        run=ready_run(pub.github("/actions/runs?"+query,token),pub.release.read_runs(sha,token),sha)
        if run:return run
        print("Waiting for the exact push package and ten required PR workflows.",flush=True)
        time.sleep(20)
    raise ValueError("Required checks did not finish within the orchestration window")

def main():
    env=os.environ
    require(not any(env.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"No provider credential before environment review")
    identity=pub.request_context(env)
    if identity.get("handoff"):
        # Fail before asking for protected approval if the prior public
        # release cannot be verified. A denial remains a hard stop.
        pub.diag.phase("hosted_frontend_proof",pub.verify_prior_frontend,identity["handoff"]["sha"])
    token=env.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    identity["run"]=wait_for_build(identity["sha"],token)
    doc=pub.github("/actions/runs/"+identity["run"]+"/artifacts?per_page=100",token)
    rows=[row for row in doc.get("artifacts",[]) if row.get("name")==pub.ARTIFACT]
    require(len(rows)==1 and type(rows[0].get("id")) is int and rows[0]["id"]>0,"Exact stage artifact missing")
    identity["artifact"]=str(rows[0]["id"])
    size,outer=pub.verify_artifact(doc,identity)
    with tempfile.TemporaryDirectory(prefix="pkr-stage-request-",dir=env["RUNNER_TEMP"]) as temp:
        root=Path(temp)
        archive=root/"reviewed.zip"
        pub.download(identity,token,archive,size,outer)
        pub.extract_verified_zip(archive,root/"package",size,outer)
        manifest=pub.restore.checked_json(root/"package/manifest.json",8*1024*1024)
        identity["digest"]=manifest.get("archiveSha256","")
        require(pub.HASH.fullmatch(identity["digest"]),"Missing exact inner archive hash")
        pub.restore_project(archive,root/"verified",identity,size,outer)
    # Verify current source and required runs again before presenting the review.
    require(pub.trusted_artifact(identity,token)==(size,outer),"Package identity changed")
    with open(env["GITHUB_OUTPUT"],"a",encoding="utf-8") as out:
        for key in ("sha","run","artifact","digest"):out.write(key+"="+identity[key]+"\n")
        out.write("handoff="+("true" if identity.get("handoff") else "false")+"\n")
    with open(env["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as out:
        out.write("### PKR Cloudflare staging "+("frontend and API handoff" if identity.get("handoff") else "initial frontend")+" — review required\n\n")
        out.write("Exact commit: `"+identity["sha"]+"`\n\n")
        out.write("Successful build: "+identity["run"]+"; artifact: "+identity["artifact"]+"\n\n")
        out.write("Verified inner SHA-256: `"+identity["digest"]+"`\n\n")
        if identity.get("handoff"):
            out.write("Previous hosted frontend: `"+identity["handoff"]["sha"]+"`; deployment: `"+identity["handoff"]["deploymentId"]+"`.\n\n")
            out.write("After owner approval, require all three new secure stage bindings and verify the actual isolated API schema before changing the frontend. Deploy and verify both exact-source staging components. No production, DNS, secret values, billing or database changes.\n")
        else:
            out.write("All ten required PR workflows passed. This is frontend staging only. No API handoff, production, domain, payment or data changes. The protected environment still requires owner approval.\n")
    print("Exact package independently restored and verified; protected environment review is next.")

if __name__=="__main__":
    try:main()
    except (ValueError,RuntimeError,OSError,KeyError,TypeError,AttributeError) as exc:
        raise SystemExit("Stage request stopped: "+str(exc)) from None
