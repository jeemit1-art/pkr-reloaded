"""One-time owner-requested direct production QR release. No staging publication or D1 mutation."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import urllib.request

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location("existing", HERE/"publish-existing-cloudflare-results.py")
e=importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)
p,m,pub,require=e.p,e.m,e.pub,e.require
BASE="df1557386ec45d6f58b7b9f2d21e1b8754fa624e"
OLD_API="599487913811353ed6cf4190c0634ad905c77624"
OLD_FRONT={"02e9a32b85fde401b3f17a7fcf67d6e80e2accea","a6cd85dd261ed65e6e9b9b7993b3ce6c68fa7f31","4fe42cc9f603e8e3c94116df73a0c852240f6b27",BASE}
WORKFLOW=".github/workflows/pkr-quick-join-production.yml"
WORKER_FILES={"worker/src/quick-join.ts","worker/src/quick-join.test.ts","worker/src/routes/invitations.ts"}
FILES=set(["worker/src/quick-join.ts","worker/src/quick-join.test.ts","worker/src/routes/invitations.ts","frontend/src/lib/invitation-api.ts","native/src/invitation-api.ts","frontend-clean/app/quick-join.tsx","frontend-clean/app/invitations.tsx","frontend-clean/app/private-entry.tsx","frontend-clean/app/workspace.tsx","frontend-clean/tests/browser-invitations.cjs","frontend/src/components/QuickJoin.tsx","frontend/src/components/InvitationCentre.tsx","frontend/src/app/invitations/accept/[token]/page.tsx","native/src/NativeInvitations.tsx","docs/PKR_QUICK_JOIN_RELEASE.md",".github/workflows/pkr-quick-join-production.yml","frontend/scripts/publish-quick-join-production.py"])
API,FRONT=e.NAMES["production"]

def version_tag(name, active):
    v=m.result(m.cloud,m.SCRIPTS+"/"+name+"/versions/"+active["versionId"])
    require(v.get("id")==active["versionId"],"Version identity mismatch")
    return v.get("annotations",{}).get("workers/tag")

def context():
    sha=os.environ.get("GITHUB_SHA","")
    require(os.environ.get("CI")=="true" and os.environ.get("GITHUB_REPOSITORY")==pub.REPO
            and os.environ.get("GITHUB_EVENT_NAME")=="push" and os.environ.get("GITHUB_REF")=="refs/heads/main"
            and os.environ.get("GITHUB_REF_PROTECTED")=="true"
            and os.environ.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@refs/heads/main"
            and os.environ.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED")=="1"
            and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==pub.ACCOUNT
            and pub.SHA.fullmatch(sha) and pub.git("rev-parse","HEAD")==sha,
            "Protected production release not authorised")
    require(pub.git("rev-parse",sha+"^")==BASE,"Main parent changed; review exact release")
    paths=set(pub.git("diff","--name-only",BASE,sha).splitlines())
    require(paths==FILES,"Unexpected application scope: "+str(sorted(paths^FILES)))
    runtime=set(pub.git("diff","--name-only",OLD_API,sha,"--","worker/src","worker/migrations","worker/schema.sql","worker/wrangler.toml","worker/wrangler.staging.toml","worker/package.json","worker/package-lock.json").splitlines())
    require(runtime==WORKER_FILES,"Unexpected Worker or schema delta")
    return sha

def capabilities():
    req=urllib.request.Request(p.p.API.rstrip("/")+"/invitations/v1/capabilities",headers={"Cache-Control":"no-cache","User-Agent":"PKR-production-release"})
    with urllib.request.urlopen(req,timeout=20) as res:
        require(res.status==200,"Invitation capability unavailable")
        result=json.loads(res.read(32768))
    require(result.get("enabled") is True and result.get("quick_join") is True,"Quick Join not enabled on live API")

def schema():
    sql="SELECT enabled FROM pkr_invitation_policy WHERE id=1"
    data=m.cloud("POST",m.ACCOUNT+"/d1/database/"+e.DB["production"]+"/query",{"sql":sql})
    result=data.get("result",[])
    require(len(result)==1 and result[0].get("success") is True and result[0].get("results")==[{"enabled":1}],"Existing invitation policy is unavailable")

def release():
    sha=context()
    token=os.environ["PKR_RELEASE_READ_TOKEN"]
    cli=Path(os.environ["RUNNER_TEMP"])/"pkr-cloudflare-candidate.code-only-tools/node_modules/.bin/cf"
    require(cli.is_file(),"Verified frontend CLI missing")
    e.current("production",sha,token)
    run=e.exact_workflow_run(p.BUILD,sha,"main",token,True)
    attempt=str(run["run_attempt"])
    a=e.artifact_row(run["id"],"pkr-production-candidate-package-"+attempt,token)
    q={"main":sha,"tree":pub.git("rev-parse",sha+"^{tree}"),"run":str(run["id"]),"attempt":attempt,"artifact":str(a["id"]),"digest":a["digest"][7:]}
    with tempfile.TemporaryDirectory(prefix="pkr-quick-join-") as folder:
        work=Path(folder)
        project,_=p.restore(q,token,work/"restore")
        e.current("production",sha,token)
        routing=e.routes()
        baseline={API:e.active(API),FRONT:e.active(FRONT)}
        old_front=version_tag(FRONT,baseline[FRONT])
        require(old_front in OLD_FRONT,"Unexpected live frontend baseline")
        e.verify_api("production",OLD_API)
        e.verify_front("production",old_front)
        schema()
        e.frontend_binding(FRONT)
        before=e.settings(API)
        inherit=e.verify_inheritance("production",API,before)
        raw,wanted=e.config("production",sha,OLD_API,before)
        checkpoint=e.bookmark("production")
        evidence={"source":sha,"state":"preflight","previous":baseline,"previousFrontendSource":old_front,"previousApiSource":OLD_API,"databaseMigration":False,"dnsChanged":False,"billingChanged":False,"authenticatedAcceptance":False,"dataRestored":False}
        def save():m.save(Path(os.environ["RUNNER_TEMP"])/"pkr-quick-join-production-evidence.json",evidence)
        save()
        worker=ROOT/"worker"
        fd=tempfile.NamedTemporaryFile("w",dir=worker,prefix="pkr-quick-join-",suffix=".toml",delete=False)
        cfg=Path(fd.name)
        with fd:fd.write(raw)
        published={}
        def versions(expected):
            require(all(e.active(name)==value for name,value in expected.items()),"Concurrent deployment detected")
        def state(s):
            evidence["state"]=s
            evidence["published"]=published
            save()
        try:
            args=[str(worker/"node_modules/.bin/wrangler"),"deploy","--config",str(cfg),"--keep-vars","--var","PKR_RELEASE_COMMIT:"+sha,"--var","PKR_HOST_FEATURES_APPROVED_COMMIT:"+sha]
            m.cli_command(args+["--dry-run","--outdir",str(work/"worker-bundle")],worker)
            m.cli_command([str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
            e.current("production",sha,token)
            versions(baseline)
            require(e.routes()==routing and e.api_signature(e.settings(API))==e.api_signature(before),"Live configuration changed")
            require(e.verify_inheritance("production",API,before)==inherit,"Worker inheritance changed")
            schema()
            state("api_publish_requested")
            m.cli_command(args,worker,True)
            new=e.active(API)
            require(new!=baseline[API] and e.api_signature(e.settings(API))==wanted,"Exact API deployment not verified")
            published[API]=new
            state("api_published")
            e.verify_api("production",sha)
            e.safe_read_retry("quick_join_capability",capabilities)
            versions({**baseline,**published})
            require(e.routes()==routing,"Routing changed")
            e.current("production",sha,token)
            state("frontend_publish_requested")
            m.cli_command([str(cli),"deploy","--prebuilt","--no-provision","--message","PKR Quick Join "+sha,"--tag",sha],project,True)
            new=e.active(FRONT)
            require(new!=baseline[FRONT] and version_tag(FRONT,new)==sha,"Exact frontend deployment not verified")
            published[FRONT]=new
            state("frontend_published")
            e.verify_front("production",sha)
            e.verify_api("production",sha)
            capabilities()
            versions({**baseline,**published})
            require(e.routes()==routing and e.api_signature(e.settings(API))==wanted,"Unexpected production configuration")
            e.frontend_binding(FRONT)
            schema()
            state("published_and_verified")
        except Exception:
            # Only roll back versions proved to belong to this exact release.
            # If a request succeeded but its response was lost, halt for inspection.
            state("publication_failed")
            if published:
                versions({**baseline,**published})
                require(e.routes()==routing,"Routing changed; do not roll back")
                for name in (FRONT,API):
                    if name not in published:continue
                    require(e.active(name)==published[name],"Concurrent deployment; do not roll back")
                    prior=baseline[name]["versionId"]
                    m.cloud("POST",m.SCRIPTS+"/"+name+"/deployments",{"strategy":"percentage","versions":[{"version_id":prior,"percentage":100}],"annotations":{"workers/message":"PKR Quick Join code rollback"}})
                    require(e.active(name)["versionId"]==prior,"Previous code not restored")
                e.verify_api("production",OLD_API)
                e.verify_front("production",old_front)
                state("code_rollback_verified")
            raise
        finally:
            cfg.unlink(missing_ok=True)
    print("PASS direct production API and frontend release "+sha,flush=True)

if __name__=="__main__":
    release()
