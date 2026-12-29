#!/usr/bin/env python3
"""CL10: read-only, fail-closed coordinated web rollout gate.
No secret or private evidence value is printed; does not activate payments,
sign native builds, publish a store app, modify provider state or certify law.
"""
import json
import os
import re
import subprocess
import time
import urllib.parse
import urllib.request

REPO="jeemit1-art/pkr-reloaded"
BRANCH="release/pkr-store-beta-preflight-20261211"
WORKFLOWS=tuple(".github/workflows/"+p for p in ["production-route-probe.yml","pkr-d1-private-restore.yml","responsive-browser.yml","native-android-pilot.yml","staging-isolation.yml","native-check.yml","pkr-launch-gallery.yml","deploy-cloudflare-production.yml","frontend-security-audit.yml","whatsapp-sharing-checks.yml"])
REVIEW_ITEMS=tuple(["protected_release_environment","staging_identity_and_secrets","staging_signed_in_acceptance","physical_device_acceptance","restore_and_financial_integrity","existing_subscription_reconciliation","pkr_merchant_and_sandbox","financial_tax_and_consumer_review","legal_scope_age_geography","privacy_and_actual_deletion","operator_support_and_incident_response","eligible_frontend_hosting","rollback_and_maintenance_window","owner_web_rollout_approval"])
MAX_AGE=7*86400
WEB_MIGRATION_SCOPE="existing_account_web_migration"
DEFERRED_REVIEWS={"staging_signed_in_acceptance":"accepted_except_player_invitation","physical_device_acceptance":"deferred_until_after_cutover"}
DEFERRED_CHECKS=("player_invitation_and_member_join","physical_device_acceptance")

# One-time, separately authorised hosting cutover. The accepted runtime is
# pinned, not restaged: only these reviewed release-control files may differ.
HOSTING_STAGE="b665df874870d0f9f5b41094d0addd0e8d8f0156"
HOSTING_STAGE_TREE="cc386147ce24f6ac0870d52edcd9a683317a3cee"
HOSTING_CONTROL_DIFF={"M\tworker/scripts/check-launch-readiness.py","M\tworker/scripts/test-launch-readiness.py","M\tworker/scripts/check-commercial-release.py","M\tworker/scripts/test-commercial-release.py","M\tfrontend/scripts/publish-cloudflare-production.py","M\tfrontend/scripts/test-cloudflare-production-cutover.py","M\t.github/workflows/deploy-cloudflare-production.yml","M\tdocs/PKR_FINAL_LAUNCH_RUNBOOK.md"}
HOSTING_SCOPE="existing_service_hosting_cutover"
HOSTING_REVIEWS=("protected_release_environment","staging_identity_and_secrets","owner_host_sign_in",
    "backup_restore_and_record_preservation","existing_billing_and_webhook_reconciliation",
    "kv_and_credential_recovery","rollback_and_maintenance_window","existing_service_support_and_privacy_request_continuity",
    "owner_hosting_cutover_approval")
HOSTING_OPEN=("formal_legal_scope_review","stripe_merchant_and_real_sandbox_acceptance",
    "tax_consumer_terms_and_commercial_approval","privacy_and_actual_deletion_acceptance",
    "native_distribution_and_store_approval","historical_financial_record_review")
HOSTING_POST=("player_invitation_and_member_join","physical_device_acceptance",
    "live_signed_in_and_existing_billing_access","privacy_request_and_support_route_check")

def hosting_only(env):
    mode=env.get("PKR_HOSTING_MIGRATION_ONLY","0")
    require(mode in ("0","1"),"Unknown release scope")
    return mode=="1"

def verify_release_source(env,git_fn,main,stage):
    require(sha(main) and sha(stage),"Exact source identities required")
    tree=git_fn("rev-parse",main+"^{tree}")
    accepted=git_fn("rev-parse",stage+"^{tree}")
    if not hosting_only(env):
        require(tree==accepted,"Accepted staging and main trees differ")
    else:
        require(stage==HOSTING_STAGE and accepted==HOSTING_STAGE_TREE and sha(tree) and tree!=accepted,
                "Hosting cutover must use the pinned accepted staging runtime")
        require(git_fn("ls-remote","origin","refs/heads/"+BRANCH).split()==[stage,"refs/heads/"+BRANCH],
                "Accepted staging moved")
        changes=git_fn("diff","--name-status","--no-renames",stage,main,"--").splitlines()
        require(len(changes)==len(HOSTING_CONTROL_DIFF) and set(changes)==HOSTING_CONTROL_DIFF,
                "Hosting cutover source has an unreviewed runtime, schema or control change")
    return tree

def validate_hosting_review(q,main,tree,stage,now):
    fields={"schema","scope","main_sha","main_tree","candidate_sha","source_tree","approved_at","expires_at",
            "new_checkout_enabled","native_distribution_approved","commercial_launch_approved",
            "reviews","commercial_outstanding","post_cutover"}
    require(isinstance(q,dict) and set(q)==fields and q["schema"]==1 and q["scope"]==HOSTING_SCOPE,
            "Separate exact hosting migration evidence required")
    require(sha(main) and sha(tree) and stage==HOSTING_STAGE and q["main_sha"]==main and q["main_tree"]==tree
            and q["candidate_sha"]==stage and q["source_tree"]==HOSTING_STAGE_TREE,
            "Hosting review source identity mismatch")
    require(all(q[k] is False for k in ("new_checkout_enabled","native_distribution_approved","commercial_launch_approved")),
            "Hosting migration cannot approve commercial activation")
    approved=q["approved_at"];expires=q["expires_at"]
    require(positive(approved) and positive(expires) and approved<=now<expires<=approved+86400,
            "Hosting approval must be current and expire within 24 hours")
    rows=q["reviews"]
    require(isinstance(rows,dict) and set(rows)==set(HOSTING_REVIEWS),"Incomplete technical hosting review")
    for k in HOSTING_REVIEWS:
        row=rows[k]
        expected="owner_attested" if k in ("owner_host_sign_in","existing_billing_and_webhook_reconciliation",
            "kv_and_credential_recovery","rollback_and_maintenance_window","existing_service_support_and_privacy_request_continuity",
            "owner_hosting_cutover_approval","protected_release_environment") else "verified"
        require(isinstance(row,dict) and set(row)=={"status","reference"} and row.get("status")==expected
                and reference(row.get("reference")),"Missing hosting evidence: "+k)
    require(q["commercial_outstanding"]==dict.fromkeys(HOSTING_OPEN,"outstanding_not_approved"),
            "Outstanding commercial and historical reviews must remain explicitly unapproved")
    post=q["post_cutover"]
    require(isinstance(post,dict) and set(post)=={"checks","deadline","hold_on_failure","reference"}
            and post["checks"]==list(HOSTING_POST) and post["hold_on_failure"] is True and reference(post["reference"])
            and positive(post["deadline"]) and expires<=post["deadline"]<=approved+48*3600,
            "Explicit post-cutover acceptance and failure hold required")
    return True

def validate_selected_review(env,main,tree,stage,now):
    if hosting_only(env):
        raw=env.get("PKR_HOSTING_MIGRATION_EVIDENCE","")
        require(not env.get("PKR_COMMERCIAL_RELEASE_EVIDENCE"),"Do not combine hosting and commercial approvals")
        require(isinstance(raw,str) and 0<len(raw)<=16000,"Private protected hosting evidence required")
        return validate_hosting_review(json.loads(raw),main,tree,stage,now)
    require(not env.get("PKR_HOSTING_MIGRATION_EVIDENCE"),"Hosting evidence cannot authorise commercial rollout")
    raw=env.get("PKR_COMMERCIAL_RELEASE_EVIDENCE","")
    require(isinstance(raw,str) and 0<len(raw)<=16000,"Private protected-environment review evidence required")
    return validate_review(json.loads(raw),stage,tree,now)

def require(ok,message):
    if not ok: raise RuntimeError(message)

def sha(value):
    return isinstance(value,str) and re.fullmatch(r"[a-f0-9]{40}",value) is not None

def reference(value):
    return isinstance(value,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{5,159}",value) is not None

def positive(value):
    return type(value) is int and value>0

def validate_review(review,stage,tree,now):
    require(isinstance(review,dict) and review.get("schema")==1,"Missing structured private release evidence")
    require(sha(stage) and sha(tree) and review.get("candidate_sha")==stage and review.get("source_tree")==tree,
            "Private release evidence must match accepted staging source and tree")
    scope=review.get("scope")
    require(scope in ("coordinated_web_rollout_only",WEB_MIGRATION_SCOPE) and review.get("new_checkout_enabled") is False
            and review.get("native_distribution_approved") is False,"Review must authorise web rollout only, with new checkout and native distribution held")
    approved=review.get("approved_at");expires=review.get("expires_at")
    require(positive(approved) and positive(expires) and approved<=now<expires and expires-approved<=MAX_AGE,
            "Private approval is missing, future-dated or expired (maximum seven days)")
    items=review.get("reviews")
    require(isinstance(items,dict) and set(items)==set(REVIEW_ITEMS),"Incomplete private release review record")
    # No general waiver or synthetic device acceptance. The separately
    # reviewed, existing-account hosting migration permits precisely the two
    # owner-directed deferrals. All other existing reviews stay mandatory.
    if scope==WEB_MIGRATION_SCOPE:
        follow=review.get("post_cutover")
        require(isinstance(follow,dict) and set(follow)=={"owner_authorised","host_sign_in_confirmed","checks","deadline","hold_on_failure","reference"}
                and follow.get("owner_authorised") is True and follow.get("host_sign_in_confirmed") is True
                and follow.get("checks")==list(DEFERRED_CHECKS) and follow.get("hold_on_failure") is True
                and reference(follow.get("reference")),"Explicit narrow post-cutover acceptance plan required")
        deadline=follow.get("deadline")
        require(positive(deadline) and now<expires<=deadline<=approved+48*3600
                and expires-approved<=24*3600,"Migration approval or post-cutover checks expired")
    else:
        require("post_cutover" not in review,"Full coordinated rollout cannot defer acceptance")
    for key in REVIEW_ITEMS:
        item=items[key]
        expected=DEFERRED_REVIEWS.get(key,"accepted") if scope==WEB_MIGRATION_SCOPE else "accepted"
        require(isinstance(item,dict) and item.get("status")==expected and reference(item.get("reference")),
                "Missing required review evidence: "+key)
    return True

def verify_ci(doc,stage):
    require(isinstance(doc,dict) and isinstance(doc.get("workflow_runs"),list) and type(doc.get("total_count")) is int
            and doc["total_count"]==len(doc["workflow_runs"]) and doc["total_count"]<=100,
            "Incomplete exact-candidate GitHub workflow inventory")
    selected={}
    for row in doc["workflow_runs"]:
        require(isinstance(row,dict),"Invalid workflow metadata")
        path=row.get("path")
        if path not in WORKFLOWS: continue
        require(row.get("head_sha")==stage and row.get("head_branch")==BRANCH and row.get("event")=="pull_request"
                and (row.get("head_repository") or {}).get("full_name")==REPO,"Workflow does not match PKR candidate")
        require(positive(row.get("id")) and positive(row.get("run_number")) and positive(row.get("run_attempt")),"Invalid workflow run identity")
        previous=selected.get(path)
        key=(row["run_number"],row["run_attempt"],row["id"])
        if previous is None or key>(previous["run_number"],previous["run_attempt"],previous["id"]):selected[path]=row
    require(set(selected)==set(WORKFLOWS),"Required exact-candidate workflows are missing")
    for path,row in selected.items():
        require(row.get("status")=="completed" and row.get("conclusion")=="success","Latest required candidate workflow has not passed: "+path)
    return {p:selected[p]["id"] for p in WORKFLOWS}

def git(*args):
    return subprocess.check_output(["git",*args],text=True,stderr=subprocess.DEVNULL,timeout=30).strip()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def read_runs(stage,token):
    require(sha(stage) and bool(token),"Scoped GitHub Actions read access required")
    q=urllib.parse.urlencode({"head_sha":stage,"event":"pull_request","per_page":100})
    request=urllib.request.Request("https://api.github.com/repos/"+REPO+"/actions/runs?"+q,
        headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Cache-Control":"no-cache"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=25) as result:
            data=result.read(4*1024*1024+1)
        require(len(data)<=4*1024*1024,"Workflow inventory too large")
        return json.loads(data)
    except Exception:
        raise RuntimeError("Could not verify exact-candidate workflow results") from None

def check(env,git_fn,runs_fn,now):
    require(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REF")=="refs/heads/main"
            and env.get("GITHUB_REF_PROTECTED")=="true","Protected PKR main required")
    main=env.get("GITHUB_SHA");stage=env.get("PKR_ACCEPTED_STAGE_SHA")
    require(sha(main) and sha(stage) and git_fn("rev-parse","HEAD")==main,"Exact checked-out main required")
    require(git_fn("ls-remote","origin","refs/heads/main").split()==[main,"refs/heads/main"],"Main moved")
    require(not git_fn("status","--porcelain","--untracked-files=no"),"Tracked source changed")
    tree=verify_release_source(env,git_fn,main,stage)
    require(sha(tree),"Exact reviewed source tree required")
    try:validate_selected_review(env,main,tree,stage,now)
    except ValueError:raise RuntimeError("Invalid private release evidence") from None
    return verify_ci(runs_fn(stage),stage)

if __name__=="__main__":
    try:
        verified=check(os.environ,git,lambda stage:read_runs(stage,os.environ.get("PKR_RELEASE_READ_TOKEN")),int(time.time()))
        print("PASS exact candidate CI and selected release evidence; hosting migration does not approve commercial launch, legal eligibility, native distribution or deferred checks." if hosting_only(os.environ) else "PASS scoped rollout evidence format and exact candidate CI; external decisions remain operator-attested. Any explicitly deferred checks remain outstanding.")
        for path,run in verified.items():print(path+": "+str(run))
    except (RuntimeError,ValueError,TypeError,AttributeError,OSError,subprocess.SubprocessError) as exc:
        raise SystemExit("Commercial readiness gate stopped: "+(str(exc) if type(exc) is RuntimeError else type(exc).__name__)) from None
