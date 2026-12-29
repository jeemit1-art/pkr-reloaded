#!/usr/bin/env python3
"""Exact-commit, staging-only offline pilot deployment. No database writes.
Requires an authorised Cloudflare staging token from the environment.
Run after automated tests and explicit review. Never use production config.
"""
import argparse
import json
import importlib.util
import os
import re
import subprocess
import tempfile
import tomllib
import urllib.request
import urllib.error
from pathlib import Path
from stage_diagnostics import phase,ReadFailure,read_public_json
from hosting_parity_guard import check_stage_schema

ROOT=Path(__file__).resolve().parents[1]
ACCOUNT="4b4794b983d6966f4207d2ff4fd8c991"
WORKER="pkr-reloaded-worker-staging"
DB="03577857-fc94-49ed-bd1b-5cd658aa0978"
KV="9e86adbcfb5d4817a32dfd4482d3dbf9"
URL="https://pkr-reloaded-worker-staging.jeemit1.workers.dev"
FRONTEND="https://pkr-reloaded-git-release-pkr-store-0293f1-jeemit1-arts-projects.vercel.app"
CLOUDFLARE_FRONTEND="https://pkr-reloaded-frontend-staging.jeemit1.workers.dev"
BRANDED_FRONTEND="https://staging.mypkr.app"
# Exact legacy live staging origin verified by read-only Cloudflare settings.
# It is a migration baseline only, never a new deployment target.
LEGACY_FRONTEND="https://pkr-reloaded-git-codex-pkr-unified-f830c3-jeemit1-arts-projects.vercel.app"
REPO="jeemit1-art/pkr-reloaded"
RELEASE_REF="refs/heads/release/pkr-store-beta-preflight-20261211"
FLAGS=("PKR_INTEGRITY_REVISIONS","PKR_INTEGRITY_STACKS","PKR_FINANCIAL_ACTOR_AUDIT","PKR_HISTORICAL_IMPORT_V1","PKR_SETTLEMENT_V2","PKR_HAND_TERMS_V1","PKR_HAND_ANTE_V1","PKR_HAND_STAGE_V1","PKR_OFFLINE_GUESTS_V1","PKR_TOURNAMENT_LATE_POLICY_V1")
OBJECTS={
 "game_player_revisions":"table","hand_stack_baselines":"table",
 "pkr_financial_actor_events":"table","pkr_financial_write_context":"table",
 "pkr_historical_imports":"table","settlement_transfers":"table","paid_carryover":"table",
 "tournament_state":"table","tournament_levels":"table","tournament_rebuys":"table","tournament_eliminations":"table",
 "hand_blind_terms":"table","hand_ante_terms":"table","hand_bb_ante_terms":"table","tournament_registration_policy":"table",
 "idx_hand_blind_terms_game":"index","trg_pkr_player_revision_insert":"trigger","trg_pkr_player_revision_update":"trigger",
 "trg_pkr_hand_blind_terms_insert":"trigger","trg_pkr_hand_blind_terms_immutable":"trigger",
 "trg_pkr_hand_ante_terms_insert":"trigger","trg_pkr_hand_ante_terms_immutable":"trigger",
 "trg_pkr_hand_bb_ante_terms_insert":"trigger","trg_pkr_hand_bb_ante_terms_immutable":"trigger",
 "trg_pkr_registration_policy_insert":"trigger","trg_pkr_registration_policy_update":"trigger"
}
def require(ok,reason):
    if not ok: raise RuntimeError(reason)
def command(*args,env=None):
    child=dict(os.environ if env is None else env)
    child.pop("PKR_STAGE_GITHUB_READ_TOKEN",None)
    p=subprocess.run(args,cwd=ROOT,text=True,capture_output=True,env=child)
    require(p.returncode==0,"Command failed: "+" ".join(args[:3])+" (exit "+str(p.returncode)+")")
    return p.stdout.strip()
def validate_config(raw,commit,frontend=FRONTEND,branded=False):
    require((branded is True and frontend==BRANDED_FRONTEND) or (branded is False and frontend in (FRONTEND,CLOUDFLARE_FRONTEND)),"Unapproved staging frontend")
    d=tomllib.loads(raw)
    require(re.fullmatch(r"[a-f0-9]{40}",commit),"Expected exact commit SHA")
    require(d.get("account_id")==ACCOUNT and d.get("name")==WORKER and d.get("main")=="src/staging.ts","Unexpected staging worker identity")
    require(d.get("keep_vars") is True and d.get("workers_dev") is True and not any(k in d for k in ("routes","route","triggers","zone_id","env")),"Unsafe staging routes or config")
    require(d.get("d1_databases")==[{"binding":"DB","database_name":"pkr-reloaded-db-staging","database_id":DB}],"Unexpected staging database")
    require(d.get("kv_namespaces")==[{"binding":"KV","id":KV}],"Unexpected staging KV")
    v=d.get("vars",{})
    require(v.get("PKR_ENV")=="staging" and v.get("FRONTEND_URL")==FRONTEND,"Unexpected staging environment")
    require(not any(k in v for k in ("JWT_SECRET","GOOGLE_CLIENT_SECRET","CLOUDFLARE_API_TOKEN","STRIPE_SECRET_KEY","PKR_CONTACT_KEY","PKR_STAGE_GOOGLE_CLIENT_SECRET","PKR_STAGE_JWT_SECRET","PKR_STAGE_CONTACT_KEY")),"Do not store secrets in config")
    start=raw.index("[vars]")+len("[vars]")
    end=raw.find("\n[",start)
    if end<0:end=len(raw)
    block=raw[start:end]
    for key in (*FLAGS,"PKR_RELEASE_COMMIT","FRONTEND_URL","PKR_STRIPE_NEW_CHECKOUT_V1","PKR_STAGE_BRANDED_ORIGINS"):
        block=re.sub(r"(?m)^\s*"+re.escape(key)+r"\s*=\s*[^\n]*\n?","",block)
    generated=raw[:start]+"\n"+ "\n".join(k+' = "1"' for k in FLAGS)+'\nPKR_RELEASE_COMMIT = "'+commit+'"\nFRONTEND_URL = "'+frontend+'"\nPKR_STRIPE_NEW_CHECKOUT_V1 = "0"\nPKR_STAGE_BRANDED_ORIGINS = "'+("1" if branded else "0")+'"\n'+block.lstrip("\n")+raw[end:]
    check=tomllib.loads(generated)
    require(check["name"]==WORKER and check["d1_databases"]==d["d1_databases"] and check["kv_namespaces"]==d["kv_namespaces"] and all(check["vars"].get(k)=="1" for k in FLAGS) and check["vars"]["PKR_RELEASE_COMMIT"]==commit,"Generated configuration failed validation")
    require(check["vars"].get("FRONTEND_URL")==frontend and check["vars"].get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0" and check["vars"].get("PKR_STAGE_BRANDED_ORIGINS")==("1" if branded else "0") and check.get("previews")==d.get("previews"),"Unsafe frontend handoff or preview configuration")
    return generated

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def get_json(request,limit=2*1024*1024):
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=30) as response:
            require(response.status==200,"Unexpected read status")
            body=response.read(limit+1)
            require(len(body)<=limit,"Read response exceeds limit")
            return json.loads(body),response.headers
    except urllib.error.HTTPError as exc:
        raise ReadFailure(exc.code) from None
    except Exception:
        raise RuntimeError("Could not verify protected staging read") from None

def verify_cloudflare_frontend(commit,read=read_public_json):
    require(re.fullmatch(r"[a-f0-9]{40}",commit),"Exact frontend SHA required")
    proof,headers=read("frontend-proof")
    require(proof=={"schema":1,"commit":commit,"environment":"staging","api_origin":URL},"Cloudflare frontend does not serve the reviewed staging source")
    require("no-store" in headers.get("Cache-Control","").lower(),"Frontend proof may be cached")
    print("Verified exact hosted Cloudflare staging frontend proof.",flush=True)

def validate_deployment_context(env,commit,frontend):
    require(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REF")==RELEASE_REF and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_SHA")==commit,"Protected exact PKR staging branch required")
    require(frontend in (FRONTEND,CLOUDFLARE_FRONTEND),"Unapproved frontend")
    if frontend==CLOUDFLARE_FRONTEND:
        require(env.get("PKR_STAGE_FRONTEND_TARGET")=="cloudflare","Explicit Cloudflare staging target required")
        if env.get("GITHUB_EVENT_NAME")=="push":
            module=ROOT.parent/"frontend/scripts/publish-cloudflare-stage.py"
            spec=importlib.util.spec_from_file_location("stage_publisher",module)
            publisher=importlib.util.module_from_spec(spec)
            spec.loader.exec_module(publisher)
            try:identity=publisher.request_context(env)
            except (ValueError,KeyError,TypeError,AttributeError,OSError,subprocess.SubprocessError):
                raise RuntimeError("Protected coordinated staging handoff request required") from None
            require(identity["sha"]==commit and identity.get("handoff") is not None,
                    "Protected coordinated staging handoff request required")
            return identity["handoff"]
        else:
            require(env.get("GITHUB_EVENT_NAME")=="workflow_dispatch","Explicit protected manual staging dispatch required")

def api(method,path,body=None):
    token=os.environ.get("CLOUDFLARE_API_TOKEN")
    require(token,"Dedicated staging deployment token is unavailable")
    url="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT+path
    req=urllib.request.Request(url,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},data=None if body is None else json.dumps(body).encode())
    data,_=get_json(req)
    require(data.get("success") is True,"Cloudflare rejected staging request")
    return data["result"]
def verify_secret_bindings(bindings):
    required={"PKR_STAGE_GOOGLE_CLIENT_SECRET","PKR_STAGE_JWT_SECRET","PKR_STAGE_CONTACT_KEY"}
    by_name={name:[x.get("type") for x in bindings if x.get("name")==name] for name in required}
    missing=sorted(name for name,types in by_name.items() if types!=["secret_text"])
    require(not missing,"Staging requires protected secret bindings: "+", ".join(missing))
    # No live billing credentials belong in the offline-only staging pilot.
    require(not any(x.get("name") in ("STRIPE_SECRET_KEY","STRIPE_WEBHOOK_SECRET") for x in bindings),
            "Unexpected billing credentials in offline staging; isolate subscription testing first")

def settings():
    data=phase("worker_settings",api,"GET","/workers/scripts/"+WORKER+"/settings")
    b=data.get("bindings",[])
    phase("worker_secret_types",verify_secret_bindings,b)
    phase("worker_d1_binding",require,[x.get("id",x.get("database_id")) for x in b if x.get("type")=="d1" and x.get("name")=="DB"]==[DB],"Deployed staging D1 does not match")
    phase("worker_kv_binding",require,[x.get("namespace_id",x.get("id")) for x in b if x.get("type")=="kv_namespace" and x.get("name")=="KV"]==[KV],"Deployed staging KV does not match")
    phase("worker_environment",require,any(x.get("name")=="PKR_ENV" and x.get("text")=="staging" for x in b),"Deployed staging environment does not match")
    return {x["name"]:x.get("text") for x in b if x.get("type")=="plain_text" and x.get("name") in (*FLAGS,"PKR_RELEASE_COMMIT","FRONTEND_URL","PKR_STRIPE_NEW_CHECKOUT_V1","PKR_STAGE_BRANDED_ORIGINS")}

def verify_origin_transition(current,target):
    require(current in (LEGACY_FRONTEND,FRONTEND,CLOUDFLARE_FRONTEND),"Unrecognised existing staging frontend; review first")
    require(target in (FRONTEND,CLOUDFLARE_FRONTEND),"Unapproved staging target")
    require(not(current==CLOUDFLARE_FRONTEND and target==FRONTEND),"Refuse implicit rollback of Cloudflare staging; separately review rollback")

def active_stage_version():
    data=api("GET","/workers/scripts/"+WORKER+"/deployments")
    deployments=data.get("deployments",[])
    require(bool(deployments),"Missing current staging deployment")
    current=deployments[0]
    versions=current.get("versions",[])
    require(len(versions)==1 and versions[0].get("percentage")==100,"Staging has active split; review before rollout")
    identity=(current.get("id"),versions[0].get("version_id"))
    require(all(isinstance(x,str) and re.fullmatch(r"[0-9a-f-]{36}",x) for x in identity),"Unexpected rollback identity")
    return identity
def schema():
    def identity():
        db=api("GET","/d1/database/"+DB)
        require(db.get("uuid")==DB and db.get("name")=="pkr-reloaded-db-staging","Staging database identity mismatch")
    def objects():
        names=",".join("'"+n+"'" for n in OBJECTS)
        result=api("POST","/d1/database/"+DB+"/query",{"sql":"SELECT name,type FROM sqlite_master WHERE name IN ("+names+")"})
        rows={x["name"]:x["type"] for item in result for x in item.get("results",[])}
        require(rows==OBJECTS,"Missing staging schema objects")
        # Real staging contract: not merely the offline pilot object list.
        check_stage_schema(lambda sql:api("POST","/d1/database/"+DB+"/query",{"sql":sql}))
    def revisions():
        result=api("POST","/d1/database/"+DB+"/query",{"sql":"SELECT COUNT(*) AS missing FROM game_players gp LEFT JOIN game_player_revisions r ON r.game_id=gp.game_id AND r.user_id=gp.user_id WHERE r.revision IS NULL"})
        require(result[0]["results"][0]["missing"]==0,"Missing player revision rows; review staging before activation")
    phase("database_identity",identity)
    phase("database_schema",objects)
    phase("database_revisions",revisions)
def require_current_head(commit,env=None,read=get_json):
    env=os.environ if env is None else env
    token=env.get("PKR_STAGE_GITHUB_READ_TOKEN")
    require(bool(token),"Scoped GitHub branch read token required")
    # Exact GitHub ref read, without persisting checkout credentials or sending
    # the GitHub token to Cloudflare/Wrangler or following redirects.
    endpoint="https://api.github.com/repos/"+REPO+"/git/ref/heads/release/pkr-store-beta-preflight-20261211"
    request=urllib.request.Request(endpoint,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Cache-Control":"no-cache"})
    data,_=read(request,32768)
    require(data.get("ref")==RELEASE_REF and (data.get("object") or {}).get("type")=="commit" and data["object"].get("sha")==commit,"A newer or different staging head exists; review before deployment")

def health(commit):
    data,_=read_public_json("api-health")
    require(data.get("ok") is True and data.get("environment")=="staging" and data.get("staging_commit")==commit and data.get("release_commit")==commit,"Staging exact-commit health mismatch")
    keys=("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")
    require(all(data.get("offline_pilot",{}).get(k) is True for k in keys),"Offline pilot features not confirmed by health")
    require(data.get("features",{}).get("new_paid_checkout_configured") is False,"New paid acquisition must be disabled in offline staging")
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expected-commit",required=True)
    parser.add_argument("--deploy",action="store_true",help="Explicitly deploy after exact-head validation")
    parser.add_argument("--frontend",choices=("vercel","cloudflare"),default="vercel")
    parser.add_argument("--preflight-only",action="store_true",help="Check actual schema, credentials and existing frontend without mutation")
    parser.add_argument("--existing-frontend-commit",help="Previously verified hosted frontend, for preflight only")
    a=parser.parse_args()
    require(not (a.deploy and a.preflight_only),"Preflight and deployment are mutually exclusive")
    require((a.existing_frontend_commit is None) or (a.preflight_only and a.frontend=="cloudflare"),"Previous frontend proof only allowed for read-only preflight")
    target=CLOUDFLARE_FRONTEND if a.frontend=="cloudflare" else FRONTEND
    handoff=phase("backend_context",validate_deployment_context,os.environ,a.expected_commit,target) if a.deploy or a.preflight_only else None
    if handoff and a.preflight_only:
        require(a.existing_frontend_commit==handoff["sha"],"Previous frontend proof must match the approved request")
    def checkout():
        require(command("git","rev-parse","HEAD")==a.expected_commit,"Checked-out commit differs from reviewed SHA")
        require(not command("git","status","--porcelain","--untracked-files=no"),"Tracked worktree has changes")
    def configuration():
        command("node","scripts/check-staging-config.mjs")
        return validate_config((ROOT/"wrangler.staging.toml").read_text(),a.expected_commit,target)
    phase("backend_checkout",checkout)
    cfg=phase("backend_config",configuration)
    schema()
    before=settings()
    phase("worker_origin",verify_origin_transition,before.get("FRONTEND_URL"),target)
    if target==CLOUDFLARE_FRONTEND:phase("hosted_frontend_proof",verify_cloudflare_frontend,a.existing_frontend_commit or a.expected_commit)
    baseline=phase("worker_active_version",active_stage_version) if a.deploy or a.preflight_only else None
    print("Verified isolated staging identity, required schema and player revisions.",flush=True)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-staging-release-",dir=ROOT,delete=False) as tmp:
        tmp.write(cfg);path=Path(tmp.name)
    try:
        with tempfile.TemporaryDirectory() as out:
            # Dry run and deploy use the same generated staging config.
            phase("worker_dry_run",command,"npx","--no-install","wrangler","deploy","--config",path.name,"--keep-vars","--dry-run","--outdir",out)
        print("Staging Worker packaging passed.",flush=True)
        if a.preflight_only:
            phase("backend_current_head",require_current_head,a.expected_commit)
            phase("worker_unchanged",lambda:require(settings()==before and active_stage_version()==baseline,"Staging changed during preflight"))
            print("PASS staging backend readiness; no provider mutation.",flush=True)
            return
        if not a.deploy:return
        phase("backend_current_head",require_current_head,a.expected_commit)
        if target==CLOUDFLARE_FRONTEND:phase("hosted_frontend_proof",verify_cloudflare_frontend,a.expected_commit)
        phase("worker_unchanged",lambda:require(settings()==before and active_stage_version()==baseline,"Staging changed during review; inspect before deployment"))
        print("Prior isolated staging deployment/version for controlled rollback: "+baseline[0]+" / "+baseline[1],flush=True)
        phase("backend_publish",command,"npx","--no-install","wrangler","deploy","--config",path.name,"--keep-vars")
        after=settings()
        require(all(after.get(k)=="1" for k in FLAGS) and after.get("PKR_RELEASE_COMMIT")==a.expected_commit and after.get("FRONTEND_URL")==target and after.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Staging bindings not confirmed after deployment; inspect before retry")
        phase("backend_health",health,a.expected_commit)
        print("Exact staging commit and offline pilot flags confirmed. No production deployment or database writes.",flush=True)
    finally:path.unlink(missing_ok=True)
if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Protected staging backend stopped; inspect the fixed diagnostic phase markers.") from None
