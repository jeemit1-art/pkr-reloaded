#!/usr/bin/env python3
"""Pure local tests. No credentials, network or deployment."""
import importlib.util
import tomllib
from pathlib import Path
root=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("pilot",root/"deploy-offline-staging.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
raw=(root.parent/"wrangler.staging.toml").read_text()
sha="a"*40
config=tomllib.loads(m.validate_config(raw,sha))
assert all(config["vars"][k]=="1" for k in m.FLAGS)
assert config["vars"]["PKR_RELEASE_COMMIT"]==sha
assert config["previews"]==tomllib.loads(raw)["previews"]
for invalid in (raw.replace(m.DB,"e21a4823-ef28-496a-9f49-fa3e04dc73bf"),raw.replace(m.WORKER,"pkr-reloaded-worker"),raw.replace('PKR_ENV = "staging"','PKR_ENV = "production"'),raw.replace('[vars]','[vars]\nJWT_SECRET = "synthetic"')):
    try:m.validate_config(invalid,sha)
    except RuntimeError:pass
    else:raise AssertionError("Unsafe deployment config accepted")
try:m.validate_config(raw,"main")
except RuntimeError:pass
else:raise AssertionError("Non-exact revision accepted")
print("PASS: exact staging target, generated pilot flags, unchanged preview and rejection of production or secret configuration")

safe=[{"name":name,"type":"secret_text"} for name in ("GOOGLE_CLIENT_SECRET","JWT_SECRET","PKR_CONTACT_KEY")]
m.verify_secret_bindings(safe)
for unsafe in (safe[:-1], [*safe,{"name":"JWT_SECRET","type":"plain_text"}],
               [{"name":"JWT_SECRET","type":"plain_text"},*safe[::2]],
               [*safe,{"name":"STRIPE_SECRET_KEY","type":"secret_text"}]):
    try: m.verify_secret_bindings(unsafe)
    except RuntimeError: pass
    else: raise AssertionError("Unsafe staging bindings accepted")
print("PASS: staging requires protected authentication bindings and rejects unexpected billing credentials")

assert config["vars"]["FRONTEND_URL"]==m.FRONTEND
try: m.validate_config(raw.replace(m.FRONTEND,"https://pkr-reloaded-git-wrong.vercel.app"),sha)
except RuntimeError: pass
else: raise AssertionError("Wrong staging frontend accepted")
m.command=lambda *args:sha+"\t"+m.RELEASE_REF
m.require_current_head(sha)
m.command=lambda *args:"b"*40+"\t"+m.RELEASE_REF
try:m.require_current_head(sha)
except RuntimeError:pass
else:raise AssertionError("Stale staging checkout accepted")
print("PASS exact current staging branch and approved frontend origin")
