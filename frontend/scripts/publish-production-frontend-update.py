#!/usr/bin/env python3
"""Protected existing production FRONTEND update. No API or database mutation."""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import uuid

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

b=load("existing_production_release",HERE/"publish-batches12-production.py")
u=load("existing_stage_frontend_update",HERE/"update-branded-stage-frontend.py")
e,m,p,pub,require=b.e,b.m,b.p,b.pub,b.require
FILE=".github/pkr-production-frontend-update.json"
WORKFLOW=".github/workflows/pkr-production-frontend-update.yml"
REF="refs/heads/main"
STAGE_REF="refs/heads/"+pub.BRANCH
TARGET=p.TARGET
WORKERS={TARGET,p.API,m.TARGET,m.API,m.LEGACY}
CHECKS={"host_cohost_member","payments_and_history","invitations_and_rsvp",
        "notifications_and_settings","iphone_android_tablet_pwa","visible_v5_review"}
RUNTIME=("worker/src","worker/migrations","worker/package.json","worker/package-lock.json",
         "worker/wrangler.toml","worker/wrangler.staging.toml")
# One reviewed release-control correction after the accepted stage was already
# merged. All other source, including app code, build, workflows and schema,
# must remain byte-identical. Future releases require exact tree equality.
PROOF_CORRECTION_STAGE="7c94085ebf02cee5b62521159f1aa2adef67a6b8"
PROOF_CORRECTION_FILES=frozenset((
    "frontend/scripts/publish-cloudflare-production.py",
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
))

# One-off, owner-authorised live acceptance for the exact already-tested
# Home performance correction. Never claim the owner's prospective tests
# are completed; the general schema-1 manual acceptance gate is unchanged.
HOTFIX_STAGE="7a6be3a96c150f462719e0e1d82691c13455828b"
HOTFIX_MAIN="c8b3252253d890f8976e037e1a3e391b0ff4a908"
HOTFIX_STAGE_RUN=53287427858
HOTFIX_PRIOR_FRONTEND={"sha":"97a7fba9b962e3abccc717c347d12c7cf976fb17",
    "deploymentId":"700e6246-bc2b-4067-9d67-72e7f8d087b0",
    "versionId":"e9c5118b-4a15-4914-bdbf-2a3497c4f57b"}
HOTFIX_CONTROL_FILES=frozenset((
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
))
HOTFIX_APPROVAL="owner_authorised_home_performance_live_check"
HOTFIX_EVIDENCE="Owner: can you push it to production so i can check if the issue is resolved. Prior V2 acceptance retained as historical evidence only. Current manual checks pending; exact automated checks passed. Rollback checkpoint #358."
# Owner-approved direct production follow-up for the single, proven legacy
# personal-net rejection. The previously published stage remains an immutable
# baseline, not a claim that this new patch was staged. Require exact source
# and independent browser/native CI plus the existing production candidate.
DIRECT_PATCH="dc1c2400c2d586d5ce6b54153123b9bca5171061"
DIRECT_BRANCH="development/pkr-dev-legacy-performance-reconcile-20270102"
DIRECT_STAGE="7a6be3a96c150f462719e0e1d82691c13455828b"
DIRECT_STAGE_RUN=53287427858
DIRECT_PRIOR_FRONTEND={"sha":"8311700d34707fc2797a7106d8a2594d8041514c",
    "deploymentId":"1bc3442d-db29-47a4-8127-22affb9def23",
    "versionId":"c5c76630-2b30-43ca-9580-469fe1c1032d"}
DIRECT_PATCH_FILES=frozenset((
    "frontend/src/lib/dashboard-insights.ts","native/src/dashboard-insights.ts",
    "frontend/tests/dashboard-insights.test.mjs","native/tests/dashboard-insights.test.mjs",
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
))
DIRECT_CONTROL_FILES=frozenset((
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
))
DIRECT_APPROVAL="owner_authorised_legacy_personal_net_production_hotfix"
DIRECT_EVIDENCE="Owner: Apply the fix directly to production with making note that it has been fixed in prodiction. Exact legacy personal-net correction only. Manual live acceptance pending; rollback #362."
DIRECT_RUNS=(
    (53293760394,".github/workflows/responsive-browser.yml"),
    (53293760343,".github/workflows/native-check.yml"),
)
# Owner-approved one-candidate performance layout / stable refresh follow-up.
# Preserve all prior schemas. The already-reviewed application anchor cannot
# be changed; only the old navigation test and control/evidence files may
# differ. The final PR head must be the exact second parent of protected main
# and independently pass every browser/native/control check.
CARD_ANCHOR="4ff1cdb6e98aef6882a6cef2d0debb0d44666836"
CARD_BRANCH="development/pkr-dev-performance-card-stable-refresh-20270102"
CARD_PRIOR_FRONTEND={"sha":"d91c8d9dbf74774108bd2688b2c9165a4dcc663f",
    "deploymentId":"3e78bbab-e50d-425e-a8ba-ea633ef89dbb",
    "versionId":"c072e8a4-bf6f-46fa-94b3-c2a562a756a0"}
CARD_ANCHOR_FILES=frozenset((
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
    "frontend-clean/app/dashboard-insights-panel.tsx",
    "frontend-clean/app/use-dashboard-insights.ts",
    "frontend-clean/production/browser.cjs",
    "frontend-clean/reference/runtime-adaptations.css",
    "frontend-clean/tests/browser-batch2-exit.cjs",
    "frontend-clean/tests/browser-home-attention.cjs",
    "frontend/src/app/pkr-batch3-usability.css",
    "frontend/src/components/DashboardInsightsPanel.tsx",
    "frontend/src/lib/dashboard-insights.ts",
    "frontend/src/lib/use-dashboard-insights.ts",
    "frontend/tests/dashboard-insights.test.mjs",
    "native/src/NativeDashboardInsights.tsx",
    "native/src/dashboard-insights.ts",
    "native/src/use-dashboard-insights.ts",
    "native/tests/dashboard-insights.test.mjs",
))
CARD_CONTROL_FILES=frozenset((
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
    "frontend-clean/tests/browser-batch2-exit.cjs",
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
))
CARD_APPROVAL="owner_authorised_performance_card_direct_production"
CARD_EVIDENCE="Owner: Ok finish the checj and push to production. No staging required. Performance layout and quiet refresh only; live acceptance pending; rollback #364."
CARD_WORKFLOWS=(".github/workflows/responsive-browser.yml",".github/workflows/native-check.yml",WORKFLOW)
# The CI planner intentionally runs nine core shards on a main PR and all
# twelve (including V5-specific suites) on a development push. Verify both
# exact successful runs; no coverage is dropped.
CARD_REVIEWED_MAIN="7f0924f79f85128ddbe10478cc31a48d79310e8b"
CARD_REVIEWED_HEAD="e8716e0310b01d55c159a271a292717af4bda68a"
CARD_PUSH_RUN=53300590297
CARD_GATE_BRANCH="release-control/pkr-card-exact-browser-evidence-20270102"
CARD_GATE_FILES=frozenset((
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
    "docs/PKR_HOME_PERFORMANCE_HOTFIX_20270102.md",
))
CARD_CORE_SHARDS=frozenset("browser-shard ("+name+")" for name in (
    "gameplay","access-and-layout","appearance-and-updates","all-viewports",
    "dashboard-overflow","batch3-usability","design-primary","smart-host","design-secondary",
))
CARD_V5_SHARDS=frozenset("browser-shard ("+name+")" for name in ("v5-players","v5-account","v5-reference"))
# One-candidate direct production correction for the screenshot's admin grid.
# The exact current live release and allowed source paths are pinned. Normal
# acceptance and historical schema controls remain unchanged.
ADMIN_PRIOR_FRONTEND={"sha":"02e9a32b85fde401b3f17a7fcf67d6e80e2accea","deploymentId":"411b25cf-bcf5-4f6e-9c92-d9caa854aa6a","versionId":"5adec5fc-7b6a-4826-989f-87a3fdac0305"}
ADMIN_BRANCH="development/pkr-dev-player-admin-layout-20270103"
ADMIN_FILES=frozenset((
    "frontend-clean/reference/runtime-adaptations.css",
    "frontend-clean/tests/browser-player-admin.cjs",
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/tests/production-frontend-update.py",
    "docs/PKR_PLAYER_ADMIN_LAYOUT_20270103.md",
))
ADMIN_APPROVAL="owner_authorised_player_admin_layout_direct_production"
ADMIN_EVIDENCE="Owner: Look at this page. Fix it directly in production. Players administration layout only; live acceptance pending."
ADMIN_RUNS=("browser_pr","browser_push","native_pr","control_pr")
# Narrow follow-up to the verified administration layout release. Reuse the
# complete schema-5 CI contract, but pin this separate source and rollback.
IDENTITY_PRIOR_FRONTEND={"sha":"a6cd85dd261ed65e6e9b9b7993b3ce6c68fa7f31","deploymentId":"e851e1fc-330d-4147-83b5-eb091e4b18cd","versionId":"75848ff4-ce8f-488f-9ca5-06c69988f68e"}
IDENTITY_BRANCH="development/pkr-dev-clean-admin-identity-20270103"
IDENTITY_FILES=frozenset((
    "docs/PKR_PLAYER_ADMIN_DISPLAY_20270103.md",
    "frontend-clean/app/membership-lifecycle.tsx",
    "frontend-clean/app/player-admin.tsx",
    "frontend-clean/reference/runtime-adaptations.css",
    "frontend-clean/tests/browser-player-admin.cjs",
    "frontend-clean/tests/ownership.cjs",
    "frontend/scripts/publish-production-frontend-update.py",
    "frontend/src/lib/player-admin-display.ts",
    "frontend/tests/production-frontend-update.py",
    "native/src/NativeMembershipLifecycle.tsx",
    "native/src/NativePlayerAdmin.tsx",
    "native/src/player-admin-display.ts",
    "native/tests/native-player-admin.test.mjs",
))
IDENTITY_APPROVAL="owner_requested_clean_player_admin_identity_direct_production"
IDENTITY_EVIDENCE="Owner requests clean and informative player administration labels and dates, following direct production instructions for this page. Live acceptance pending."
def admin_release_scope(schema):
    require(schema in (5,6),"Unknown admin release scope")
    return (ADMIN_PRIOR_FRONTEND,ADMIN_BRANCH,ADMIN_FILES,ADMIN_EVIDENCE) if schema==5 else (IDENTITY_PRIOR_FRONTEND,IDENTITY_BRANCH,IDENTITY_FILES,IDENTITY_EVIDENCE)
def validate(q,parent):
    fields={"schema","operation","main_parent","stage","stage_run","target","approval",
            "allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes",
            "baseline","routing_digest","acceptance"}
    require(isinstance(q,dict) and set(q)==fields and type(q["schema"]) is int and q["schema"] in (1,2,3,4,5,6)
            and q["operation"]=="existing_production_frontend_only"
            and q["main_parent"]==parent and pub.SHA.fullmatch(parent)
            and isinstance(q["stage"],str) and pub.SHA.fullmatch(q["stage"])
            and type(q["stage_run"]) is int and q["stage_run"]>0
            and q["target"]==TARGET
            and q["approval"]=={1:"publish_reviewed_frontend_only",2:HOTFIX_APPROVAL,3:DIRECT_APPROVAL,4:CARD_APPROVAL,5:ADMIN_APPROVAL,6:IDENTITY_APPROVAL}[q["schema"]]
            and all(q[k] is False for k in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"))
            and isinstance(q["routing_digest"],str) and pub.HASH.fullmatch(q["routing_digest"]),
            "Unexpected production frontend-only request")
    require(isinstance(q["baseline"],dict) and set(q["baseline"])==WORKERS,
            "Complete five-Worker baseline required")
    for value in q["baseline"].values():
        m.exact_baseline(value)
        require(all(str(uuid.UUID(value[k]))==value[k] for k in ("deploymentId","versionId")),"Invalid version identity")
    require(q["baseline"][m.TARGET]["sha"]==q["stage"],"Reviewed hosted stage differs")
    a=q["acceptance"]
    require(isinstance(a,dict) and a.get("stage")==q["stage"] and isinstance(a.get("checks"),dict)
            and set(a["checks"])==CHECKS
            and all(isinstance(a.get(k),str) and 0<len(a[k].strip())<=500 for k in ("reviewer","evidence")),
            "Complete acceptance record required")
    if q["schema"]==1:
        require(set(a)=={"stage","checks","reviewer","evidence"}
                and all(v is True for v in a["checks"].values()),
                "Actual signed-in and physical-device acceptance must be recorded")
    elif q["schema"]==2:
        require(q["stage"]==HOTFIX_STAGE and q["stage_run"]==HOTFIX_STAGE_RUN
                and q["baseline"][TARGET]==HOTFIX_PRIOR_FRONTEND
                and set(a)=={"stage","checks","reviewer","evidence","mode","prior_release"}
                and a["mode"]=="pending_owner_live_verification"
                and a["prior_release"]==HOTFIX_PRIOR_FRONTEND["sha"]
                and a["reviewer"]=="Jimmy Shah (owner release instruction; testing pending)"
                and a["evidence"]==HOTFIX_EVIDENCE
                and all(v is False for v in a["checks"].values()),
                "Only the exact owner-authorised Home performance hotfix may defer manual acceptance")
    elif q["schema"]==3:
        require(q["stage"]==DIRECT_STAGE and q["stage_run"]==DIRECT_STAGE_RUN
                and q["baseline"][TARGET]==DIRECT_PRIOR_FRONTEND
                and set(a)=={"stage","checks","reviewer","evidence","mode","prior_release","patch"}
                and a["mode"]=="direct_production_hotfix_pending_live_acceptance"
                and a["prior_release"]==DIRECT_PRIOR_FRONTEND["sha"] and a["patch"]==DIRECT_PATCH
                and a["reviewer"]=="Jimmy Shah (owner direct production instruction; live testing pending)"
                and a["evidence"]==DIRECT_EVIDENCE
                and all(v is False for v in a["checks"].values()),
                "Only the exact legacy personal-net hotfix may use direct production acceptance")
    elif q["schema"]==4:
        require(q["stage"]==DIRECT_STAGE and q["stage_run"]==DIRECT_STAGE_RUN
                and q["baseline"][TARGET]==CARD_PRIOR_FRONTEND
                and set(a)=={"stage","checks","reviewer","evidence","mode","prior_release","patch","runs","gate_patch","gate_run"}
                and a["mode"]=="direct_production_hotfix_pending_live_acceptance"
                and a["prior_release"]==CARD_PRIOR_FRONTEND["sha"]
                and a["patch"]==CARD_REVIEWED_HEAD
                and isinstance(a["gate_patch"],str) and pub.SHA.fullmatch(a["gate_patch"])
                and type(a["gate_run"]) is int and a["gate_run"]>0
                and a["gate_run"] not in a["runs"].values()
                and a["reviewer"]=="Jimmy Shah (owner direct production instruction; live testing pending)"
                and a["evidence"]==CARD_EVIDENCE
                and all(v is False for v in a["checks"].values())
                and isinstance(a["runs"],dict) and set(a["runs"])==set(CARD_WORKFLOWS)
                and all(type(v) is int and v>0 for v in a["runs"].values())
                and len(set(a["runs"].values()))==len(CARD_WORKFLOWS),
                "Only the exact owner-approved performance card follow-up may use schema 4")
    else:
        prior_frontend,_,_,evidence=admin_release_scope(q["schema"])
        require(q["stage"]==DIRECT_STAGE and q["stage_run"]==DIRECT_STAGE_RUN
                and q["baseline"][TARGET]==prior_frontend
                and set(a)=={"stage","checks","reviewer","evidence","mode","prior_release","patch","runs"}
                and a["mode"]=="direct_production_hotfix_pending_live_acceptance"
                and a["prior_release"]==prior_frontend["sha"]
                and isinstance(a["patch"],str) and pub.SHA.fullmatch(a["patch"])
                and a["reviewer"]=="Jimmy Shah (owner direct production instruction; live testing pending)"
                and a["evidence"]==evidence
                and all(v is False for v in a["checks"].values())
                and isinstance(a["runs"],dict) and set(a["runs"])==set(ADMIN_RUNS)
                and all(type(v) is int and v>0 for v in a["runs"].values())
                and len(set(a["runs"].values()))==len(ADMIN_RUNS),
                "Only the exact owner-authorised admin presentation follow-up may use this schema")
    return q

def context(env=os.environ,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO
            and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_PROTECTED")=="true"
            and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),"Protected production request required")
    parent=git("rev-parse","HEAD^")
    event=read(env["GITHUB_EVENT_PATH"])
    require((event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO
            and event.get("before")==parent and event.get("after")==sha and event.get("ref")==REF
            and all(event.get(k) is False for k in ("forced","deleted","created"))
            and git("diff","--name-only",parent,sha)==FILE,"Separate protected request-only commit required")
    q=validate(read(ROOT/FILE),parent)
    verify_source(sha,q,git)
    return sha,q

def verify_source(sha,q,git=pub.git):
    # Require the exact accepted tree, except this explicitly scoped,
    # independently reviewed proof-transport correction for a single stage.
    # Never allow a changed application, build, workflow or data configuration.
    identical=git("rev-parse",q["main_parent"]+"^{tree}")==git("rev-parse",q["stage"]+"^{tree}")
    delta=frozenset(git("diff","--name-only",q["stage"],q["main_parent"]).splitlines())
    if q["schema"] in (5,6):
        prior_frontend,_,files,_=admin_release_scope(q["schema"])
        prior=prior_frontend["sha"]
        patch=q["acceptance"]["patch"]
        require(git("rev-parse",q["main_parent"]+"^1")==prior
                and git("rev-parse",q["main_parent"]+"^2")==patch
                and git("rev-parse",q["main_parent"]+"^{tree}")==git("rev-parse",patch+"^{tree}")
                and git("merge-base",prior,patch)==prior
                and frozenset(git("diff","--name-only",prior,patch).splitlines())==files,
                "Admin layout differs from exact reviewed source scope")
    elif q["schema"]==4:
        prior=CARD_PRIOR_FRONTEND["sha"]
        patch=q["acceptance"]["patch"]
        gate=q["acceptance"]["gate_patch"]
        require(patch==CARD_REVIEWED_HEAD
                and git("rev-parse",CARD_REVIEWED_MAIN+"^1")==prior
                and git("rev-parse",CARD_REVIEWED_MAIN+"^2")==patch
                and git("rev-parse",CARD_REVIEWED_MAIN+"^{tree}")==git("rev-parse",patch+"^{tree}")
                and git("rev-parse",q["main_parent"]+"^1")==CARD_REVIEWED_MAIN
                and git("rev-parse",q["main_parent"]+"^2")==gate
                and git("rev-parse",gate+"^")==CARD_REVIEWED_MAIN
                and git("rev-parse",q["main_parent"]+"^{tree}")==git("rev-parse",gate+"^{tree}")
                and frozenset(git("diff","--name-only",CARD_REVIEWED_MAIN,gate).splitlines())==CARD_GATE_FILES
                and git("merge-base",prior,CARD_ANCHOR)==prior
                and git("merge-base",CARD_ANCHOR,patch)==CARD_ANCHOR
                and frozenset(git("diff","--name-only",prior,CARD_ANCHOR).splitlines())==CARD_ANCHOR_FILES
                and frozenset(git("diff","--name-only",CARD_ANCHOR,patch).splitlines())==CARD_CONTROL_FILES
                and frozenset(git("diff","--name-only",prior,patch).splitlines())==CARD_ANCHOR_FILES|CARD_CONTROL_FILES,
                "Performance card release differs from the exact approved application and final control/test correction")
    elif q["schema"]==3:
        prior=DIRECT_PRIOR_FRONTEND["sha"]
        require(q["stage"]==DIRECT_STAGE and git("rev-parse",DIRECT_PATCH+"^")==prior
                and frozenset(git("diff","--name-only",prior,DIRECT_PATCH).splitlines())==DIRECT_PATCH_FILES
                and frozenset(git("diff","--name-only",DIRECT_PATCH,q["main_parent"]).splitlines())==DIRECT_CONTROL_FILES
                and frozenset(git("diff","--name-only",prior,q["main_parent"]).splitlines())==DIRECT_PATCH_FILES|DIRECT_CONTROL_FILES,
                "Direct production patch differs from the exact reviewed application and control files")
    elif q["schema"]==2:
        require(q["stage"]==HOTFIX_STAGE and delta==HOTFIX_CONTROL_FILES
                and git("rev-parse",HOTFIX_MAIN+"^{tree}")==git("rev-parse",HOTFIX_STAGE+"^{tree}")
                and frozenset(git("diff","--name-only",HOTFIX_MAIN,q["main_parent"]).splitlines())==HOTFIX_CONTROL_FILES,
                "Only the reviewed hotfix release-control changes may differ from hosted staging")
    else:
        require((identical and not delta) or
                (q["stage"]==PROOF_CORRECTION_STAGE and delta==PROOF_CORRECTION_FILES),
                "Unreviewed source differs from the accepted staging tree")
    require(git("diff","--name-only",q["main_parent"],sha)==FILE
            and frozenset(git("diff","--name-only",q["stage"],sha).splitlines())==delta|{FILE}
            and not git("diff","--name-only",q["baseline"][p.API]["sha"],sha,"--",*RUNTIME)
            and not git("diff","--name-only",q["baseline"][m.API]["sha"],q["stage"],"--",*RUNTIME),
            "Unreviewed source, Worker runtime, configuration or migrations differ")

def current(sha,q,token):
    require(pub.git("rev-parse","HEAD")==sha and not pub.git("status","--porcelain","--untracked-files=no"),
            "Exact protected source changed")
    for branch,expected in (("main",sha),(pub.BRANCH,q["stage"])):
        doc=pub.github("/git/ref/heads/"+branch,token)
        require(doc.get("ref")=="refs/heads/"+branch and (doc.get("object") or {}).get("type")=="commit"
                and doc["object"].get("sha")==expected,"Protected main or staging moved")
    verify_source(sha,q)

def stage_ci(q,token):
    stage=q["stage"]
    run=e.exact_run(q["stage_run"],stage,pub.BRANCH,token,path=u.WORKFLOW)
    jobs=pub.github("/actions/runs/"+str(run["id"])+"/attempts/"+str(run["run_attempt"])+"/jobs?per_page=100",token)
    by={j["name"]:j for j in jobs["jobs"]}
    require(jobs["total_count"]==len(by)==3 and set(by)=={"regression","prepare","publish"}
            and all(j["status"]=="completed" and j["conclusion"]=="success" and j["head_sha"]==stage for j in by.values()),
            "Actual staged frontend publication did not pass")
    checks=pub.release.verify_ci(pub.release.read_runs(stage,token),stage)
    run_id=checks[".github/workflows/responsive-browser.yml"]
    browser=pub.github("/actions/runs/"+str(run_id)+"/jobs?per_page=100",token)
    rows={j["name"]:j for j in browser["jobs"]}
    expected={"responsive-browser","clean-workspace-rehearsal",
              "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
              "clean V5 regression (invitations-account-and-device)"}
    require(browser["total_count"]==len(rows)<=100 and expected<=set(rows)
            and all(rows[name]["status"]=="completed" and rows[name]["conclusion"]=="success" for name in expected),
            "The actual V5 runtime, earlier batches and compiled production rehearsal must pass")

def direct_ci(q,token):
    if q["schema"]!=3:return
    for run_id,path in DIRECT_RUNS:
        run=e.exact_run(run_id,DIRECT_PATCH,DIRECT_BRANCH,token,path=path)
        jobs=pub.github("/actions/runs/"+str(run_id)+"/attempts/"+str(run["run_attempt"])+"/jobs?per_page=100",token)
        by={j["name"]:j for j in jobs["jobs"]}
        require(jobs["total_count"]==len(by)<=100 and all(j["head_sha"]==DIRECT_PATCH and j["status"]=="completed" for j in by.values()),"Incomplete exact direct hotfix CI")
        if path.endswith("native-check.yml"):
            require(set(by)=={"native-check","ios-simulator"} and by["native-check"]["conclusion"]=="success" and by["ios-simulator"]["conclusion"] in ("success","skipped"),"Direct hotfix native verification failed")
        else:
            expected={"plan","clean-workspace-build","clean-workspace-rehearsal","shared-build","responsive-browser",
                      "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
                      "clean V5 regression (invitations-account-and-device)","clean V5 regression (batch-4-games-and-host-tools)",
                      "clean V5 regression (batch-4-players-and-reporting)"}
            require(expected<=set(by) and len([n for n in by if n.startswith("browser-shard (")])==12
                    and all(j["conclusion"]=="success" for j in by.values()),"Direct hotfix full browser verification failed")

def card_jobs(run_id,path,sha,branch,event,token):
    run=pub.github("/actions/runs/"+str(run_id),token)
    require(run.get("id")==run_id and run.get("head_sha")==sha
            and run.get("head_branch")==branch and run.get("event")==event
            and run.get("repository",{}).get("full_name")==pub.REPO
            and run.get("head_repository",{}).get("full_name")==pub.REPO
            and run.get("path")==path and run.get("status")=="completed"
            and run.get("conclusion")=="success"
            and type(run.get("run_attempt")) is int and run["run_attempt"]>0,
            "Exact performance card verification missing or failed")
    jobs=pub.github("/actions/runs/"+str(run_id)+"/attempts/"+str(run["run_attempt"])+"/jobs?per_page=100",token)
    by={j["name"]:j for j in jobs["jobs"]}
    require(jobs["total_count"]==len(by)<=100 and all(j["head_sha"]==sha and j["status"]=="completed" for j in by.values()),
            "Incomplete exact performance card CI")
    return by

def card_browser(by,shards):
    expected={"plan","clean-workspace-build","clean-workspace-rehearsal","shared-build","responsive-browser",
              "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
              "clean V5 regression (invitations-account-and-device)","clean V5 regression (batch-4-games-and-host-tools)",
              "clean V5 regression (batch-4-players-and-reporting)"}
    require(set(by)==expected|shards and all(j["conclusion"]=="success" for j in by.values()),
            "Performance card exact browser matrix failed or incomplete")

def card_control(by):
    require(set(by)=={"regression","prepare","publish"} and by["regression"]["conclusion"]=="success"
            and by["prepare"]["conclusion"]==by["publish"]["conclusion"]=="skipped",
            "Performance card release control regression failed or attempted publication from a PR")

def card_ci(q,token):
    if q["schema"]!=4:return
    a=q["acceptance"];patch=a["patch"]
    for path in CARD_WORKFLOWS:
        by=card_jobs(a["runs"][path],path,patch,CARD_BRANCH,"pull_request",token)
        if path.endswith("native-check.yml"):
            require(set(by)=={"native-check","ios-simulator"} and by["native-check"]["conclusion"]=="success"
                    and by["ios-simulator"]["conclusion"] in ("success","skipped"),"Performance card native verification failed")
        elif path==WORKFLOW:card_control(by)
        else:card_browser(by,CARD_CORE_SHARDS)
    # Supplement the exact PR run with the exact full development push run.
    card_browser(card_jobs(CARD_PUSH_RUN,CARD_WORKFLOWS[0],patch,CARD_BRANCH,"push",token),
                 CARD_CORE_SHARDS|CARD_V5_SHARDS)
    # Independent regression for this control-only evidence correction.
    card_control(card_jobs(a["gate_run"],WORKFLOW,a["gate_patch"],CARD_GATE_BRANCH,"pull_request",token))

def admin_ci(q,token):
    if q["schema"] not in (5,6):return
    _,branch,_,_=admin_release_scope(q["schema"])
    a=q["acceptance"];patch=a["patch"];runs=a["runs"]
    browser_path=CARD_WORKFLOWS[0]
    card_browser(card_jobs(runs["browser_pr"],browser_path,patch,branch,"pull_request",token),CARD_CORE_SHARDS)
    card_browser(card_jobs(runs["browser_push"],browser_path,patch,branch,"push",token),CARD_CORE_SHARDS|CARD_V5_SHARDS)
    native=card_jobs(runs["native_pr"],CARD_WORKFLOWS[1],patch,branch,"pull_request",token)
    require(set(native)=={"native-check","ios-simulator"} and native["native-check"]["conclusion"]=="success"
            and native["ios-simulator"]["conclusion"] in ("success","skipped"),"Admin layout native verification failed")
    card_control(card_jobs(runs["control_pr"],WORKFLOW,patch,branch,"pull_request",token))

def inventory(q,front,read=m.cloud):
    domains,dns=p.routing(read)
    require(domains==e.DOMAINS and p.fingerprint(domains,dns)==q["routing_digest"],
            "Existing DNS or domains changed")
    zone=m.result(read,m.ZPATH)
    require(zone.get("account",{}).get("id")==pub.ACCOUNT,"Unexpected zone account")
    expected={**q["baseline"],TARGET:front}
    for name,record in expected.items():
        ids=m.baseline_ids(record)
        require(m.active(read,name)==ids,"Active deployment changed")
        rows=u.active_bindings(read,name,ids)
        if name in (p.API,m.API):
            u.verify_api_bindings(rows,"production" if name==p.API else "staging",record["sha"])
            plain={x["name"]:x.get("text") for x in rows if x["type"]=="plain_text"}
            require(all(plain.get(flag)=="1" for flag in u.BATCH12_FLAGS)
                    and plain.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Existing capability or checkout hold changed")
        else:
            require(len(rows)==1 and rows[0].get("name")=="ASSETS" and rows[0].get("type")=="assets",
                    "Unexpected frontend binding")
            version=m.result(read,m.SCRIPTS+"/"+name+"/versions/"+ids["versionId"])
            require(version.get("id")==ids["versionId"]
                    and version.get("annotations",{}).get("workers/tag")==record["sha"],
                    "Active frontend source identity differs")
    require(all(m.active(read,name)==m.baseline_ids(value) for name,value in expected.items()),
            "Deployment moved during review")

def schema(read=m.cloud):
    # Fixed read-only schema inventory. No D1 records, backup restore or SQL writes.
    names=",".join("'"+n+"'" for n in u.BATCH12_TABLES)
    sql="SELECT name,type FROM sqlite_master WHERE name IN ("+names+")"
    rows=read("POST",m.ACCOUNT+"/d1/database/"+u.PROD_DB+"/query",{"sql":sql})["result"]
    found=[(r["name"],r["type"]) for item in rows for r in item.get("results",[])]
    require(sorted(found)==sorted((name,"table") for name in u.BATCH12_TABLES),"Existing production tables missing")

def public_checks(q,front_sha):
    u.verify_frontend(q["stage"])
    stage=p.public("https://staging.mypkr.app","/pkr-review/review-proof.json")
    require(stage.get("commit")==q["stage"] and stage.get("environment")=="staging"
            and stage.get("runtime")=="actual-clean-workspace" and stage.get("defaultDashboard") is True,
            "Actual staged V5 proof differs")
    p.verify_public(p.LIVE,{"main":front_sha})
    p.verify_public(p.HOSTED,{"main":front_sha})
    e.verify_api("production",q["baseline"][p.API]["sha"])
    e.verify_api("staging",q["baseline"][m.API]["sha"])

def phase(name,operation,*args):
    # Only fixed labels supplied by this file. Do not emit exception payloads.
    print("PKR_FRONTEND_ONLY "+name+" START",flush=True)
    try:
        value=operation(*args)
    except Exception:
        print("PKR_FRONTEND_ONLY "+name+" FAIL",flush=True)
        raise
    print("PKR_FRONTEND_ONLY "+name+" PASS",flush=True)
    return value

def rollback(q,new,read=m.cloud):
    # Never touch the API, D1, DNS, or a newer/unknown deployment.
    inventory(q,new,read)
    prior=q["baseline"][TARGET]
    require(m.active(read,TARGET)==m.baseline_ids(new),"Deployment changed before rollback")
    read("POST",m.SCRIPTS+"/"+TARGET+"/deployments",
         {"strategy":"percentage","versions":[{"version_id":prior["versionId"],"percentage":100}],
          "annotations":{"workers/message":"PKR frontend-only rollback after failed verification"}})
    restored=m.active(read,TARGET)
    require(restored["versionId"]==prior["versionId"],"Previous frontend version not restored")
    inventory(q,{**restored,"sha":prior["sha"]},read)
    public_checks(q,prior["sha"])
    schema(read)

def publish(sha,q,project,work,cli,token,read=m.cloud):
    require(os.environ.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED")=="1"
            and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==pub.ACCOUNT
            and bool(os.environ.get("CLOUDFLARE_API_TOKEN"))
            and cli.is_absolute() and cli.is_file(),"Protected production environment required")
    prior=q["baseline"][TARGET]
    evidence={"schema":1,"source":sha,"stage":q["stage"],"baseline":q["baseline"],
              "apiPublished":False,"databaseChanged":False,"routingChanged":False,"billingChanged":False,
              "acceptance":q["acceptance"],"manualAcceptanceComplete":q["schema"]==1}
    ep=work/"production-frontend-evidence.json"
    def save(state):
        evidence["state"]=state
        m.save(ep,evidence)
    current(sha,q,token)
    phase("baseline_inventory",inventory,q,prior,read)
    phase("public_baseline",public_checks,q,prior["sha"])
    phase("existing_schema",schema,read)
    args=[str(cli),"deploy","--prebuilt","--no-provision"]
    phase("frontend_dry_run",m.cli_command,args+["--dry-run"],project)
    current(sha,q,token)
    phase("prepublish_inventory",inventory,q,prior,read)
    save("frontend_publish_requested")
    new=None
    try:
        phase("frontend_publish",m.cli_command,args+["--message","PKR reviewed frontend "+sha,"--tag",sha],project,True)
        ids=m.active(read,TARGET)
        require(ids!=m.baseline_ids(prior),"New frontend version not observed")
        new={**ids,"sha":sha}
        # Verify exact tag and unrelated deployments before assuming ownership.
        phase("published_inventory",inventory,q,new,read)
        evidence["productionFrontend"]=new
        save("frontend_published")
        phase("public_frontend_and_unchanged_apis",public_checks,q,sha)
        phase("unchanged_schema",schema,read)
        phase("final_inventory",inventory,q,new,read)
    except Exception:
        # A lost acknowledgement is not proof the deployment failed. Do not
        # blindly repeat publication. Roll back only a proven version of this job.
        ids=m.active(read,TARGET)
        if ids!=m.baseline_ids(prior):
            candidate={**ids,"sha":sha}
            if new is not None:require(candidate==new,"Concurrent deployment; manual review required")
            phase("safe_rollback",rollback,q,candidate,read)
            save("frontend_rollback_verified")
        else:save("no_frontend_change_verified")
        raise
    save("public_production_frontend_verified")
    print("PASS exact frontend-only production release; API and databases unchanged.",flush=True)
    if q["schema"]==2:print("OWNER LIVE ACCEPTANCE PENDING — see rollback checkpoint #358.",flush=True)
    if q["schema"]==3:print("DIRECT LEGACY PERSONAL-NET HOTFIX PUBLISHED — owner live acceptance pending; rollback #362.",flush=True)
    if q["schema"]==4:print("DIRECT PERFORMANCE CARD UPDATE PUBLISHED — owner live acceptance pending; rollback #364.",flush=True)
    if q["schema"]==5:print("DIRECT PLAYER ADMIN LAYOUT PUBLISHED — owner live acceptance pending.",flush=True)
    if q["schema"]==6:print("DIRECT PLAYER ADMIN IDENTITY DISPLAY PUBLISHED — owner live acceptance pending.",flush=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=("prepare","publish"))
    parser.add_argument("--workspace",type=Path,required=True)
    parser.add_argument("--cli",type=Path)
    a=parser.parse_args()
    sha,q=context()
    token=os.environ.get("PKR_RELEASE_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    if a.mode=="prepare":require(not any(os.environ.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
    current(sha,q,token)
    phase("existing_staging_baseline" if q["schema"] in (3,4,5,6) else "staged_acceptance",stage_ci,q,token)
    if q["schema"]==3:phase("exact_direct_hotfix_ci",direct_ci,q,token)
    if q["schema"]==4:phase("exact_performance_card_ci",card_ci,q,token)
    if q["schema"] in (5,6):phase("exact_admin_presentation_ci",admin_ci,q,token)
    identity=phase("exact_main_build",b.build,sha,token,a.mode=="prepare")
    if a.mode=="publish":
        require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in
            (("main","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID"),("digest","BUILD_ARCHIVE_SHA256"))),
            "Independently reviewed artifact changed")
    project,_=phase("artifact_restore",p.restore,identity,token,a.workspace)
    if a.mode=="prepare":
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as out:
            for k in ("main","run","artifact","digest"):out.write(k+"="+identity[k]+"\n")
        return
    publish(sha,q,project,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:raise SystemExit("Protected production frontend update stopped. Inspect exact checkpoints and provider state; never blindly retry.") from None
