#!/usr/bin/env python3
"""Offline fictional release evidence. No provider calls or credentials."""
import importlib.util
from pathlib import Path
from copy import deepcopy
import json
s=importlib.util.spec_from_file_location("gate",Path(__file__).with_name("check-launch-readiness.py"))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
a,b,t="a"*40,"b"*40,"c"*40
now=1800000000
review={"schema":1,"candidate_sha":b,"source_tree":t,"scope":"coordinated_web_rollout_only","new_checkout_enabled":False,
        "native_distribution_approved":False,"approved_at":now-60,"expires_at":now+3600,
        "reviews":{k:{"status":"accepted","reference":"fictional-"+k} for k in m.REVIEW_ITEMS}}
rows=[{"id":i+1,"run_number":i+1,"run_attempt":1,"path":path,"head_sha":b,"head_branch":m.BRANCH,
       "event":"pull_request","head_repository":{"full_name":m.REPO},"status":"completed","conclusion":"success"}
      for i,path in enumerate(m.WORKFLOWS)]
def inventory(rows):return {"total_count":len(rows),"workflow_runs":rows}
def git(*args):
    if args[0]=="ls-remote":return a+" refs/heads/main"
    if args[0]=="status":return ""
    if args[1]=="HEAD":return a
    return t
env={"GITHUB_REPOSITORY":m.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_REF_PROTECTED":"true","GITHUB_SHA":a,
     "PKR_ACCEPTED_STAGE_SHA":b,"PKR_COMMERCIAL_RELEASE_EVIDENCE":json.dumps(review)}
assert len(m.check(env,git,lambda _:inventory(rows),now))==10
def reject(fn):
    try:fn()
    except RuntimeError:return
    raise AssertionError("Unsafe commercial readiness accepted")
for key,value in [("candidate_sha",a),("source_tree",a),("scope","native"),("new_checkout_enabled",True),
                  ("native_distribution_approved",True),("approved_at",now+1),("expires_at",now),("expires_at",now+8*86400)]:
    reject(lambda:m.validate_review({**review,key:value},b,t,now))
for key in m.REVIEW_ITEMS:
    bad=deepcopy(review);bad["reviews"][key]["status"]="pending"
    reject(lambda:m.validate_review(bad,b,t,now))
    bad=deepcopy(review);del bad["reviews"][key]
    reject(lambda:m.validate_review(bad,b,t,now))
for key,value in [("GITHUB_REF_PROTECTED","false"),("GITHUB_SHA",b),("PKR_ACCEPTED_STAGE_SHA","main"),("PKR_COMMERCIAL_RELEASE_EVIDENCE","{}")]:
    reject(lambda:m.check({**env,key:value},git,lambda _:inventory(rows),now))
reject(lambda:m.check(env,lambda *args:"d"*40 if args[-1]==b+"^{tree}" else git(*args),lambda _:inventory(rows),now))
reject(lambda:m.verify_ci(inventory(rows[:-1]),b))
reject(lambda:m.verify_ci({"total_count":1000,"workflow_runs":rows},b))
for key,value in [("head_sha",a),("head_branch","main"),("event","push"),("head_repository",{"full_name":"other/repo"}),
                  ("status","in_progress"),("conclusion","failure"),("conclusion","skipped")]:
    reject(lambda:m.verify_ci(inventory([{**rows[0],key:value},*rows[1:]]),b))
new={**rows[0],"id":100,"run_number":100,"status":"in_progress","conclusion":None}
reject(lambda:m.verify_ci(inventory([*rows,new]),b))
new.update(status="completed",conclusion="success")
assert m.verify_ci(inventory([*rows,new]),b)[rows[0]["path"]]==100
migration=deepcopy(review)
migration.update(scope=m.WEB_MIGRATION_SCOPE,post_cutover={"owner_authorised":True,"host_sign_in_confirmed":True,"checks":list(m.DEFERRED_CHECKS),"deadline":now+7200,"hold_on_failure":True,"reference":"fictional-owner-plan"})
for key,status in m.DEFERRED_REVIEWS.items():migration["reviews"][key]["status"]=status
assert m.validate_review(migration,b,t,now)
assert len(m.check({**env,"PKR_COMMERCIAL_RELEASE_EVIDENCE":json.dumps(migration)},git,lambda _:inventory(rows),now))==10
for key in m.REVIEW_ITEMS:
    bad=deepcopy(migration);bad["reviews"][key]["status"]="pending"
    reject(lambda:m.validate_review(bad,b,t,now))
    if key not in m.DEFERRED_REVIEWS:
        bad=deepcopy(migration);bad["reviews"][key]["status"]="deferred_until_after_cutover"
        reject(lambda:m.validate_review(bad,b,t,now))
for key,value in [("owner_authorised",False),("host_sign_in_confirmed",False),("hold_on_failure",False),("checks",[]),("checks",[*m.DEFERRED_CHECKS,"restore_and_financial_integrity"]),("deadline",now),("deadline",now+3*86400),("reference","")]:
    bad=deepcopy(migration);bad["post_cutover"][key]=value
    reject(lambda:m.validate_review(bad,b,t,now))
for change in ({"scope":"coordinated_web_rollout_only"},{"new_checkout_enabled":True},{"native_distribution_approved":True},{"expires_at":now+25*3600}):
    reject(lambda:m.validate_review({**migration,**change},b,t,now))
reject(lambda:m.validate_review({**review,"post_cutover":migration["post_cutover"]},b,t,now))
reject(lambda:m.validate_review({k:v for k,v in migration.items() if k!="post_cutover"},b,t,now))
print("PASS CL10 exact tree, narrow owner-directed post-cutover checks, non-deferred reviews, expiring private acceptance, latest ten required CI results and disabled commercial activation")

# Dedicated one-time migration: stage runtime unchanged, exact main control
# delta only. No commercial, legal, merchant, privacy-deletion or historical
# financial accuracy attestation is silently invented.
hs=m.HOSTING_STAGE;ht=m.HOSTING_STAGE_TREE;mt="d"*40
hosting={"schema":1,"scope":m.HOSTING_SCOPE,"main_sha":a,"main_tree":mt,"candidate_sha":hs,"source_tree":ht,
    "approved_at":now-60,"expires_at":now+3600,"new_checkout_enabled":False,"native_distribution_approved":False,
    "commercial_launch_approved":False,
    "reviews":{k:{"status":("verified" if k in ("staging_identity_and_secrets","backup_restore_and_record_preservation") else "owner_attested"),"reference":"fictional-"+k} for k in m.HOSTING_REVIEWS},
    "commercial_outstanding":dict.fromkeys(m.HOSTING_OPEN,"outstanding_not_approved"),
    "post_cutover":{"checks":list(m.HOSTING_POST),"deadline":now+7200,"hold_on_failure":True,"reference":"fictional-operator-plan"}}
def hg(*args):
    if args[0]=="ls-remote":return (hs+" refs/heads/"+m.BRANCH) if args[-1]=="refs/heads/"+m.BRANCH else a+" refs/heads/main"
    if args[0]=="diff":return "\n".join(sorted(m.HOSTING_CONTROL_DIFF))
    if args[0]=="status":return ""
    if args[1]=="HEAD":return a
    return ht if args[1]==hs+"^{tree}" else mt
he={**env,"PKR_ACCEPTED_STAGE_SHA":hs,"PKR_HOSTING_MIGRATION_ONLY":"1","PKR_COMMERCIAL_RELEASE_EVIDENCE":"","PKR_HOSTING_MIGRATION_EVIDENCE":json.dumps(hosting)}
hr=[{**r,"head_sha":hs} for r in rows]
assert len(m.check(he,hg,lambda _:inventory(hr),now))==10
assert m.validate_hosting_review(hosting,a,mt,hs,now)
for changes in ({"scope":m.WEB_MIGRATION_SCOPE},{"commercial_launch_approved":True},{"new_checkout_enabled":True},
    {"native_distribution_approved":True},{"main_sha":b},{"main_tree":t},{"candidate_sha":b},{"source_tree":t},
    {"expires_at":now+90000},{"commercial_outstanding":{}},{"commercial_outstanding":dict.fromkeys(m.HOSTING_OPEN,"accepted")}):
    reject(lambda:m.validate_hosting_review({**hosting,**changes},a,mt,hs,now))
for key in m.HOSTING_REVIEWS:
    bad=deepcopy(hosting);bad["reviews"][key]["status"]="pending"
    reject(lambda:m.validate_hosting_review(bad,a,mt,hs,now))
for key,value in (("checks",[]),("deadline",now),("hold_on_failure",False),("reference","")):
    bad=deepcopy(hosting);bad["post_cutover"][key]=value
    reject(lambda:m.validate_hosting_review(bad,a,mt,hs,now))
for changes in ({"PKR_HOSTING_MIGRATION_ONLY":"0"},{"PKR_HOSTING_MIGRATION_ONLY":"yes"},{"PKR_HOSTING_MIGRATION_EVIDENCE":""},
    {"PKR_COMMERCIAL_RELEASE_EVIDENCE":json.dumps(review)},{"PKR_ACCEPTED_STAGE_SHA":b}):
    reject(lambda:m.check({**he,**changes},hg,lambda _:inventory(hr),now))
for invalid in ("",hg("diff")+"\nM\tworker/src/routes/games.ts",hg("diff").replace("M\t","A\t",1)):
    reject(lambda:m.verify_release_source(he,lambda *x:invalid if x[0]=="diff" else hg(*x),a,hs))
reject(lambda:m.verify_release_source(he,lambda *x:b+" refs/heads/"+m.BRANCH if x[0]=="ls-remote" else hg(*x),a,hs))
reject(lambda:m.verify_release_source(he,lambda *x:t if x[-1]==hs+"^{tree}" else hg(*x),a,hs))
reject(lambda:m.verify_release_source(env,hg,a,hs))
print("PASS separate hosting receipt, exact staged runtime/control-only diff, commercial holds, technical attestations, post-cutover tests and no scope fallback")
