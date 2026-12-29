#!/usr/bin/env python3
"""Fail-closed release proof. No credentials, customer data, or writes."""
import argparse
import importlib.util
from pathlib import Path
import json
import os
import re
import subprocess
import time

STAGING="https://pkr-reloaded-worker-staging.jeemit1.workers.dev/health"
PRODUCTION="https://pkr-reloaded-worker.jeemit1.workers.dev/health"
PILOT=("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")

def require(value,message):
    if not value:
        raise RuntimeError(message)

def exact_sha(value):
    require(isinstance(value,str) and re.fullmatch(r"[a-f0-9]{40}",value),"Exact commit SHA required")
    return value

def git(*args):
    return subprocess.check_output(["git",*args],text=True,stderr=subprocess.DEVNULL,timeout=30).strip()

def get_health(url):
    result=subprocess.run(["curl","-fsS","--max-time","20","-H","Cache-Control: no-cache",url],
                          capture_output=True,text=True,timeout=25,check=True)
    return json.loads(result.stdout)

def verify_staging(data,accepted):
    require(data.get("ok") is True and data.get("environment")=="staging" and
            data.get("service")=="pkr-reloaded-worker","Wrong staging service")
    require(data.get("staging_commit")==accepted and data.get("release_commit")==accepted,
            "Staging is not serving the accepted exact commit")
    require(all(data.get("offline_pilot",{}).get(k) is True for k in PILOT),
            "Staging pilot capability checks are incomplete")

def verify_production(data,expected):
    require(data.get("ok") is True and data.get("environment")=="production" and
            data.get("service")=="pkr-reloaded-worker","Wrong production service")
    require(data.get("release_commit")==expected,"Production is not serving the reviewed exact commit")
    require(data.get("features",{}).get("settlement_v2") is True,
            "Existing settlement capability not verified")
    require(data.get("features",{}).get("new_paid_checkout_configured") is False,
            "New paid checkout must remain held during coordinated rollout")

def verify_host_features(data):
    features=data.get("host_features",{})
    require(features.get("version")==1 and all(features.get(k) is True for k in ("custom_tournament","coordination","advanced_tournament","invitations")),"Approved private host feature capabilities are not verified")

def verify_candidate(env,git_fn,health_fn):
    require(env.get("GITHUB_REPOSITORY")=="jeemit1-art/pkr-reloaded" and
            env.get("GITHUB_REF")=="refs/heads/main" and
            env.get("GITHUB_REF_PROTECTED")=="true","Protected PKR main is required")
    expected=exact_sha(env.get("GITHUB_SHA"))
    accepted=exact_sha(env.get("PKR_ACCEPTED_STAGE_SHA"))
    require(git_fn("rev-parse","HEAD")==expected,"Checked-out production SHA differs")
    require(git_fn("ls-remote","origin","refs/heads/main").split()==[expected,"refs/heads/main"],"A newer main head exists; do not release an outdated queue")
    require(not git_fn("status","--porcelain","--untracked-files=no"),"Tracked checkout is dirty")
    verify_staging(health_fn(STAGING),accepted)
    # The commercial path still requires identical trees. Only an explicit
    # hosting-only dispatch may use the pinned and exact control-only delta.
    spec=importlib.util.spec_from_file_location("release_scope",Path(__file__).with_name("check-launch-readiness.py"))
    release=importlib.util.module_from_spec(spec);spec.loader.exec_module(release)
    release.verify_release_source(env,git_fn,expected,accepted)
    return expected

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--production-health",action="store_true")
    args=parser.parse_args()
    if args.production_health:
        expected=exact_sha(os.environ.get("PKR_EXPECTED_RELEASE_COMMIT"))
        for attempt in range(12):
            try:
                data=get_health(PRODUCTION)
                verify_production(data,expected)
                if os.environ.get('PKR_PRODUCTION_HOST_FEATURES_APPROVED_SHA')==expected:verify_host_features(data)
                print("Exact production commit and settlement flag verified.")
                return
            except (RuntimeError,ValueError,subprocess.SubprocessError):
                if attempt==11: raise RuntimeError("Production exact-commit health failed; inspect rollback before retry") from None
                time.sleep(5)
    else:
        verify_candidate(os.environ,git,get_health)
        print("Protected main and accepted staging runtime/control scope verified.")

if __name__=="__main__":
    try: main()
    except (RuntimeError,ValueError,subprocess.SubprocessError,OSError,AttributeError,TypeError) as exc:
        raise SystemExit("Commercial release gate stopped: "+(str(exc) if type(exc) is RuntimeError else type(exc).__name__)) from None
