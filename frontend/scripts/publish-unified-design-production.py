"""Owner-approved unified presentation release. Frontend only; no API, database or gameplay mutations."""
import importlib.util
import os
from pathlib import Path
import tempfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location("existing", HERE/"publish-existing-cloudflare-results.py")
e=importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)
p,m,pub,require=e.p,e.m,e.pub,e.require
BASE="38cde486705358b7cfd14ec77072ab7462060b54"
WORKFLOW=".github/workflows/pkr-unified-design-production.yml"
FILES=set([".github/workflows/pkr-unified-design-production.yml","docs/PKR_UNIFIED_DESIGN_RELEASE_20270103.md","frontend-clean/app/club-experience.tsx","frontend-clean/app/club-overview-card.tsx","frontend-clean/app/dashboard-insights-panel.tsx","frontend-clean/app/quick-join.tsx","frontend-clean/app/workspace.tsx","frontend-clean/production/browser.cjs","frontend-clean/reference/runtime-adaptations.css","frontend-clean/tests/browser-batch2-exit.cjs","frontend-clean/tests/browser-club-experience.cjs","frontend-clean/tests/browser-home-attention.cjs","frontend/scripts/publish-unified-design-production.py","frontend/src/app/pkr-batch3-usability.css","frontend/src/components/ClubOverviewCard.tsx","frontend/src/components/DashboardInsightsPanel.tsx","native/src/NativeClubExperience.tsx","native/src/NativeClubOverviewCard.tsx","native/src/NativeDashboardInsights.tsx","native/src/NativeWorkspace.tsx","native/tests/reference-presentation.test.mjs"])
API,FRONT=e.NAMES["production"]

def version_tag(name,active):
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
    require(paths==FILES,"Unexpected presentation scope: "+str(sorted(paths^FILES)))
    require(not pub.git("diff","--name-only",BASE,sha,"--","worker").strip(),"No Worker changes permitted")
    return sha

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
    with tempfile.TemporaryDirectory(prefix="pkr-unified-design-") as folder:
        work=Path(folder)
        project,_=p.restore(q,token,work/"restore")
        e.current("production",sha,token)
        routing=e.routes()
        api=e.active(API)
        frontend=e.active(FRONT)
        require(version_tag(FRONT,frontend)==BASE,"Unexpected live frontend baseline")
        e.verify_api("production",BASE)
        e.verify_front("production",BASE)
        e.frontend_binding(FRONT)
        signature=e.api_signature(e.settings(API))
        evidence={"source":sha,"state":"preflight","previousFrontend":frontend,"unchangedApi":api,"apiPublished":False,"databaseMigration":False,"dnsChanged":False,"billingChanged":False,"authenticatedAcceptance":False}
        def state(s):
            evidence["state"]=s
            m.save(Path(os.environ["RUNNER_TEMP"])/"pkr-unified-design-production-evidence.json",evidence)
        def unchanged():
            require(e.active(API)==api and e.api_signature(e.settings(API))==signature and e.routes()==routing,"Unexpected API or routing change")
        state("preflight")
        m.cli_command([str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
        e.current("production",sha,token)
        unchanged()
        require(e.active(FRONT)==frontend,"Concurrent frontend deployment")
        deployed=None
        try:
            state("frontend_publish_requested")
            m.cli_command([str(cli),"deploy","--prebuilt","--no-provision","--message","PKR unified design "+sha,"--tag",sha],project,True)
            new=e.active(FRONT)
            require(new!=frontend and version_tag(FRONT,new)==sha,"Exact frontend deployment not verified")
            deployed=new
            evidence["publishedFrontend"]=new
            state("frontend_published")
            e.verify_front("production",sha)
            e.verify_api("production",BASE)
            unchanged()
            require(e.active(FRONT)==new,"Concurrent frontend deployment")
            e.frontend_binding(FRONT)
            state("published_and_verified")
        except Exception:
            state("publication_failed")
            if deployed is not None:
                unchanged()
                require(e.active(FRONT)==deployed,"Concurrent frontend deployment; no rollback")
                prior=frontend["versionId"]
                m.cloud("POST",m.SCRIPTS+"/"+FRONT+"/deployments",{"strategy":"percentage","versions":[{"version_id":prior,"percentage":100}],"annotations":{"workers/message":"PKR unified design code rollback"}})
                require(e.active(FRONT)["versionId"]==prior,"Previous frontend not restored")
                e.verify_front("production",BASE)
                e.verify_api("production",BASE)
                unchanged()
                state("frontend_rollback_verified")
            raise
    print("PASS direct production frontend-only presentation release "+sha,flush=True)

if __name__=="__main__":
    release()
