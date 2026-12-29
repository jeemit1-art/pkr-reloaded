#!/usr/bin/env python3
"""Pure local tests. No credentials, network or deployment."""
import importlib.util
import sys
import json
from types import SimpleNamespace
import tomllib
from pathlib import Path
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
spec=importlib.util.spec_from_file_location("pilot",root/"deploy-offline-staging.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
raw=(root.parent/"wrangler.staging.toml").read_text()
sha="a"*40
config=tomllib.loads(m.validate_config(raw,sha))
assert all(config["vars"][k]=="1" for k in m.FLAGS)
assert config["vars"]["PKR_RELEASE_COMMIT"]==sha
assert config["previews"]==tomllib.loads(raw)["previews"]
for invalid in (raw.replace(m.DB,"e21a4823-ef28-496a-9f49-fa3e04dc73bf"),raw.replace(m.WORKER,"pkr-reloaded-worker"),raw.replace('PKR_ENV = "staging"','PKR_ENV = "production"'),raw.replace('[vars]','[vars]\nJWT_SECRET = "synthetic"'),raw.replace('[vars]','[vars]\nPKR_STAGE_JWT_SECRET = "synthetic"'),raw.replace('main = "src/staging.ts"','main = "src/index.ts"')):
    try:m.validate_config(invalid,sha)
    except RuntimeError:pass
    else:raise AssertionError("Unsafe deployment config accepted")
try:m.validate_config(raw,"main")
except RuntimeError:pass
else:raise AssertionError("Non-exact revision accepted")
print("PASS: exact staging target, generated pilot flags, unchanged preview and rejection of production or secret configuration")

safe=[{"name":name,"type":"secret_text"} for name in ("PKR_STAGE_GOOGLE_CLIENT_SECRET","PKR_STAGE_JWT_SECRET","PKR_STAGE_CONTACT_KEY")]
m.verify_secret_bindings(safe)
# Existing legacy plaintext may coexist until the migrated Worker is accepted.
m.verify_secret_bindings([*safe,*({"name":name,"type":"plain_text"} for name in ("GOOGLE_CLIENT_SECRET","JWT_SECRET","PKR_CONTACT_KEY"))])
for unsafe in (safe[:-1], [*safe,{"name":"PKR_STAGE_JWT_SECRET","type":"plain_text"}],
               [{"name":"PKR_STAGE_JWT_SECRET","type":"plain_text"},*safe[::2]],
               [*safe,{"name":"STRIPE_SECRET_KEY","type":"secret_text"}]):
    try: m.verify_secret_bindings(unsafe)
    except RuntimeError: pass
    else: raise AssertionError("Unsafe staging bindings accepted")
print("PASS: staging requires protected authentication bindings and rejects unexpected billing credentials")

assert config["vars"]["FRONTEND_URL"]==m.FRONTEND
try: m.validate_config(raw.replace(m.FRONTEND,"https://pkr-reloaded-git-wrong.vercel.app"),sha)
except RuntimeError: pass
else: raise AssertionError("Wrong staging frontend accepted")
env={"PKR_STAGE_GITHUB_READ_TOKEN":"synthetic-read-only-token"}
def branch_read(request,limit):
    assert request.full_url=="https://api.github.com/repos/"+m.REPO+"/git/ref/heads/release/pkr-store-beta-preflight-20261211"
    assert request.get_header("Authorization")=="Bearer synthetic-read-only-token"
    return {"ref":m.RELEASE_REF,"object":{"type":"commit","sha":sha}},{}
m.require_current_head(sha,env,branch_read)
try:m.require_current_head("b"*40,env,branch_read)
except RuntimeError:pass
else:raise AssertionError("Stale staging checkout accepted")
print("PASS exact current staging branch and approved frontend origin")

def denied(fn,*args):
    try:fn(*args)
    except RuntimeError:return
    raise AssertionError("Unsafe staging handoff accepted")

cloud=tomllib.loads(m.validate_config(raw,sha,m.CLOUDFLARE_FRONTEND))
assert cloud["vars"]["FRONTEND_URL"]==m.CLOUDFLARE_FRONTEND
assert cloud["vars"]["PKR_STRIPE_NEW_CHECKOUT_V1"]=="0"
assert cloud["vars"]["PKR_STAGE_BRANDED_ORIGINS"]=="0"
branded=tomllib.loads(m.validate_config(raw,sha,m.BRANDED_FRONTEND,branded=True))
assert branded["vars"]["PKR_STAGE_BRANDED_ORIGINS"]=="1"
assert branded["vars"]["FRONTEND_URL"]==m.BRANDED_FRONTEND
assert branded["vars"]["PKR_STRIPE_NEW_CHECKOUT_V1"]=="0"
assert branded["previews"]==config["previews"]
assert branded["d1_databases"]==config["d1_databases"] and branded["kv_namespaces"]==config["kv_namespaces"]
denied(m.validate_config,raw,sha,m.BRANDED_FRONTEND)
denied(m.validate_config,raw,sha,m.CLOUDFLARE_FRONTEND,True)
denied(m.validate_deployment_context,{},sha,m.BRANDED_FRONTEND)
assert cloud["previews"]==config["previews"]
assert cloud["d1_databases"]==config["d1_databases"] and cloud["kv_namespaces"]==config["kv_namespaces"]
for bad in ("https://mypkr.app",m.CLOUDFLARE_FRONTEND+".evil.invalid","http://pkr-reloaded-frontend-staging.jeemit1.workers.dev"):
    denied(m.validate_config,raw,sha,bad)
m.verify_origin_transition(m.FRONTEND,m.CLOUDFLARE_FRONTEND)
m.verify_origin_transition(m.LEGACY_FRONTEND,m.CLOUDFLARE_FRONTEND)
m.verify_origin_transition(m.LEGACY_FRONTEND,m.FRONTEND)
denied(m.validate_config,raw,sha,m.LEGACY_FRONTEND)
denied(m.verify_origin_transition,m.FRONTEND,m.LEGACY_FRONTEND)
denied(m.verify_origin_transition,m.LEGACY_FRONTEND+".evil.invalid",m.CLOUDFLARE_FRONTEND)
m.verify_origin_transition(m.CLOUDFLARE_FRONTEND,m.CLOUDFLARE_FRONTEND)
denied(m.verify_origin_transition,m.CLOUDFLARE_FRONTEND,m.FRONTEND)
denied(m.verify_origin_transition,"https://mypkr.app",m.CLOUDFLARE_FRONTEND)

def proof_read(kind):
    assert kind=="frontend-proof"
    return {"schema":1,"commit":sha,"environment":"staging","api_origin":m.URL},{"Cache-Control":"no-store"}
m.verify_cloudflare_frontend(sha,proof_read)
denied(m.verify_cloudflare_frontend,"b"*40,proof_read)
denied(m.verify_cloudflare_frontend,sha,lambda kind:(proof_read(kind)[0],{"Cache-Control":"max-age=600"}))
denied(m.verify_cloudflare_frontend,sha,lambda kind:({**proof_read(kind)[0],"environment":"production"},{"Cache-Control":"no-store"}))
context={"GITHUB_REPOSITORY":m.REPO,"GITHUB_REF":m.RELEASE_REF,"GITHUB_REF_PROTECTED":"true","GITHUB_SHA":sha,
         "GITHUB_EVENT_NAME":"workflow_dispatch","PKR_STAGE_FRONTEND_TARGET":"cloudflare"}
m.validate_deployment_context(context,sha,m.CLOUDFLARE_FRONTEND)
for patch in ({"GITHUB_REF_PROTECTED":"false"},{"GITHUB_REF":"refs/heads/main"},{"GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":"unapproved"},{"GITHUB_SHA":"b"*40},{"PKR_STAGE_FRONTEND_TARGET":"vercel"}):
    denied(m.validate_deployment_context,{**context,**patch},sha,m.CLOUDFLARE_FRONTEND)
print("PASS explicit protected Cloudflare handoff, exact hosted proof, isolated bindings, disabled acquisition and no implicit rollback")

from stage_diagnostics import read_public_json,ReadFailure
calls=[]
def node_probe(args,**kwargs):
    assert args[0]=="node" and args[1].endswith("/stage-public-probe.cjs") and args[2]=="frontend-proof"
    assert set(kwargs["env"])=={"PATH"} and kwargs["capture_output"] is True
    calls.append(args)
    proof,_=proof_read("frontend-proof")
    return SimpleNamespace(returncode=0,stdout=json.dumps({"status":200,"cacheControl":"no-store","body":proof}))
assert read_public_json("frontend-proof",node_probe)==proof_read("frontend-proof")
assert len(calls)==1
def forbidden(args,**kwargs):
    calls.append(args)
    return SimpleNamespace(returncode=0,stdout='{"status":403}')
try:read_public_json("frontend-proof",forbidden)
except ReadFailure as exc:assert exc.status==403
else:raise AssertionError("403 did not stop the public probe")
assert len(calls)==2
try:read_public_json("https://mypkr.app",node_probe)
except ValueError:pass
else:raise AssertionError("Public probe accepted arbitrary endpoint")
assert len(calls)==2
print("PASS isolated Node public probe bridge; no credential forwarding, 403 fails closed")
