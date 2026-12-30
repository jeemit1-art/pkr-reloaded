#!/usr/bin/env python3
"""Protected in-place code-only release of the tested Results/branding pair.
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
STAGE_SOURCE="08a191964dcc880cc0cea5768e6b2b4c3d28997d"
FAILED_STAGE_REQUEST=""
PROD_SOURCE="aae688fff8fb8fd85771b501b1843f8362be556f"
STAGE_TREE="046fb4091c8478808a4edf84ad6723673741a510"
PROD_TREE="84e665ab9c075f8d22f8bada16ed93cb2b50a44a"
STAGE_BUILD={"sha":STAGE_SOURCE,"tree":STAGE_TREE,"run":"52705988150","artifact":"18221568320"}
STAGE_ZIP="c7a7f3fe7e0ca600fec91359beb8d4a39338fb98f50d729d60b3207c1552810e"
PROD_BUILD={"main":PROD_SOURCE,"tree":PROD_TREE,"run":"52708663331","attempt":"1","artifact":"18222727565","digest":"6de362ce1d726f236140d10e246f86735bc7729b0a70ccb9683cb47e4e313d2b"}
OLD_STAGE="1afb87a831e5b15c5eda1f2b95dd78db5aea4def"
OLD_PROD="01f4b25bf007c8dbb7a67adc00a866f9c3a9c124"
NAMES={"staging":(m.API,m.TARGET),"production":(p.API,p.TARGET)}
BASELINES={
 m.API:{"deploymentId":"354e2c07-47d4-4ed6-82e5-fd14ec8d93ab","versionId":"ea213e09-6154-4691-8281-659a3424e813"},
 m.TARGET:{"deploymentId":"c23423ee-706f-4ac8-88f2-899f13af40b6","versionId":"3608d264-a72a-48f4-867d-de72a1b071ea"},
 p.API:{"deploymentId":"95252713-fea3-4f64-8ede-65f858dd6216","versionId":"b7410e9d-8aeb-4f1f-9cee-25ff4d1fc4cf"},
 p.TARGET:{"deploymentId":"21617d46-c59e-4efa-aa04-558fdf295fde","versionId":"a2a2b4d5-e6a9-443d-a016-68f927dd3958"},
}
DOMAINS={
 "api-staging.mypkr.app":{"id":"d29b73eb9b213b54d88909b7a525dff3e95d444d","service":m.API,"zone_id":m.ZONE},
 "staging.mypkr.app":{"id":"e0e929c4ee6270974c49dcfada6a71e1f81e2e6e","service":m.TARGET,"zone_id":m.ZONE},
 "mypkr.app":{"id":"13e38393350ed6943308902b28f882225db0649e","service":p.TARGET,"zone_id":m.ZONE},
}
DB={"staging":"03577857-fc94-49ed-bd1b-5cd658aa0978","production":"e21a4823-ef28-496a-9f49-fa3e04dc73bf"}
KV={"staging":"9e86adbcfb5d4817a32dfd4482d3dbf9","production":"35132989116243c6b9a79f7a8151e328"}
RUNTIME_DIFF={"worker/src/reporting-unused-seats.ts","worker/src/reporting-unused-seats.test.ts","worker/src/routes/events.ts","worker/src/routes/games.ts"}
def checked(label,fn,*args,**kwargs):
    print("PKR_CODE_ONLY "+label+" START",flush=True)
    try: result=fn(*args,**kwargs)
    except Exception as exc:
        print("PKR_CODE_ONLY "+label+" FAIL "+p.failure_code(exc),flush=True)
        raise
    print("PKR_CODE_ONLY "+label+" PASS",flush=True)
    return result
def mode_values(mode):
    require(mode in NAMES,"Unknown release environment")
    return ((STAGE_SOURCE,STAGE_TREE,OLD_STAGE,pub.REF) if mode=="staging" else (PROD_SOURCE,PROD_TREE,OLD_PROD,"refs/heads/main"))
def guard_scope(mode,paths,worker_paths,parent,tree):
    source,expected_tree,_,_=mode_values(mode)
    require(parent==source and tree==expected_tree,"Reviewed source or parent moved")
    require(set(paths)==FILES,"Release-control-only merge required")
    require(set(worker_paths)==RUNTIME_DIFF,"Unexpected Worker, migration, dependency or config change")
def context(mode,env):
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
    guard_scope(mode,pub.git("diff","--name-only",source,sha).splitlines(),
                pub.git("diff","--name-only",old,source,"--","worker/src","worker/migrations","worker/package.json","worker/package-lock.json","worker/wrangler.toml","worker/wrangler.staging.toml").splitlines(),
                parent,pub.git("rev-parse",source+"^{tree}"))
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
def settings(name):
    value=m.result(m.cloud,m.SCRIPTS+"/"+name+"/settings")
    rows=value["bindings"]
    require(isinstance(rows,list) and len({b["name"] for b in rows})==len(rows),"Duplicate bindings")
    return value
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
def verify_api(mode,source):
    if mode=="staging":
        f.verify_capabilities(source)
        backend.health(source)
    else:
        for i in range(24):
            try:
                h=p.public(p.p.API,"/health")
                p.health.verify_production(h,source);p.health.verify_host_features(h);break
            except Exception:
                if i==23:raise
                time.sleep(5)
    # Newly added owner-only route must exist and reject anonymous requests.
    origin="https://api-staging.mypkr.app" if mode=="staging" else p.p.API
    js="(async()=>{let r=await fetch(process.argv[1],{redirect:'manual',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});if(![401,403].includes(r.status))process.exitCode=1;await r.body?.cancel()})().catch(()=>process.exitCode=1)"
    m.cli_command(["node","-e",js,origin+"/events/pkr-release-probe-invalid-id/archive-status"],ROOT)
def verify_front(mode,source,old=None,output=None):
    if mode=="staging":
        if output is None:f.u.verify_frontend(source,old)
        else:f.r.public_pair(source,old,output)
    else:
        p.verify_public(p.LIVE,{"main":source})
        p.verify_public(p.HOSTED,{"main":source})
def stage_verified(token):
    head=pub.github("/git/ref/heads/"+pub.BRANCH,token)["object"]["sha"]
    require(pub.SHA.fullmatch(head) and head!=STAGE_SOURCE,"Staging release not completed")
    changes=pub.github("/compare/"+STAGE_SOURCE+"..."+head,token)
    require({x["filename"] for x in changes["files"]}==FILES,"Unexpected staging release-control changes")
    runs=pub.github("/actions/workflows/pkr-existing-cloudflare-results-release.yml/runs?head_sha="+head+"&event=push&per_page=20",token)
    matches=[w for w in runs["workflow_runs"] if w["head_sha"]==head and w["head_branch"]==pub.BRANCH and w["event"]=="push" and w["path"]==WORKFLOW]
    require(len(matches)==1 and matches[0]["status"]=="completed" and matches[0]["conclusion"]=="success","Protected staging release must pass before production")
    jobs=pub.github("/actions/runs/"+str(matches[0]["id"])+"/jobs?per_page=100",token)["jobs"]
    require(any(x["name"]=="publish-staging" and x["conclusion"]=="success" for x in jobs),"Staging publish job not verified")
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
def verify_source_ci(mode,token):
    # All original exact-source tests were already completed. Verify the
    # actual successful workflow records rather than relying on a label.
    for run,expected in ((52703200991,"87a1fee5c5b405864f346e6eaf8602197957a013"),(52705988244,STAGE_SOURCE),(52705988150,STAGE_SOURCE),(52705988099,STAGE_SOURCE),(52708663331,PROD_SOURCE)):
        d=pub.github("/actions/runs/"+str(run),token)
        require(d["head_sha"]==expected and d["status"]=="completed" and d["conclusion"]=="success"
                and d["repository"]["full_name"]==pub.REPO,"Approved application tests unavailable")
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
    if mode=="staging":
        checked("old_api",f.verify_capabilities,old);backend.schema()
        schema_before=f.schema_inventory()
    else:
        h=p.public(p.p.API,"/health");p.health.verify_production(h,old);p.health.verify_host_features(h)
    frontend_binding(front)
    before=settings(api)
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
        guard_scope(mode,FILES,RUNTIME_DIFF,source,tree)
        for bad in ({"worker/migrations/forbidden.sql"},set(RUNTIME_DIFF)|{"worker/wrangler.toml"}):
            try:guard_scope(mode,FILES,bad,source,tree)
            except Exception:pass
            else:raise AssertionError("Unexpected Worker scope accepted")
        try:guard_scope(mode,FILES|{"frontend-clean/app/game.tsx"},RUNTIME_DIFF,source,tree)
        except Exception:pass
        else:raise AssertionError("Unexpected application change accepted")
    require(DB["staging"]!=DB["production"] and KV["staging"]!=KV["production"],"Unsafe data isolation")
    print("PASS code-only scope, exact source and staging isolation guards")
def main():
    parser=argparse.ArgumentParser();parser.add_argument("mode",choices=("self-test","staging","production","prepare-staging","prepare-production"));parser.add_argument("--cli",type=Path);parser.add_argument("--install",action="store_true");a=parser.parse_args()
    if a.mode=="self-test":self_test();return
    if a.mode.startswith("prepare-"):prepare_tools(a.mode.removeprefix("prepare-"),a.install);return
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
