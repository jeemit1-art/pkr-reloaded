#!/usr/bin/env python3
"""Credential-free tests of exact release scope and actual publisher control flow."""
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from contextlib import ExitStack,redirect_stdout
from unittest.mock import patch
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("publisher",root/"frontend/scripts/publish-production-frontend-update.py")
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
def baseline(i,sha):
    return {"sha":sha,"deploymentId":f"{i:08x}-0000-4000-8000-000000000001",
            "versionId":f"{i:08x}-0000-4000-8000-000000000002"}
parent="a"*40;stage="b"*40;source="c"*40
def fixture():
    return {"schema":1,"operation":"existing_production_frontend_only","main_parent":parent,
            "stage":stage,"stage_run":123,"target":u.TARGET,"approval":"publish_reviewed_frontend_only",
            "allow_api_publish":False,"allow_database_changes":False,"allow_billing":False,"allow_domain_changes":False,
            "baseline":{u.TARGET:baseline(1,"d"*40),u.p.API:baseline(2,"e"*40),
                        u.m.TARGET:baseline(3,stage),u.m.API:baseline(4,"f"*40),
                        u.m.LEGACY:baseline(5,"1"*40)},"routing_digest":"9"*64,
            "acceptance":{"stage":stage,"checks":{k:True for k in u.CHECKS},
                          "reviewer":"Fictional reviewer","evidence":"Synthetic test evidence only"}}

def hotfix_fixture():
    q=fixture()
    q.update(schema=2,stage=u.HOTFIX_STAGE,stage_run=u.HOTFIX_STAGE_RUN,approval=u.HOTFIX_APPROVAL)
    q["baseline"][u.TARGET]=copy.deepcopy(u.HOTFIX_PRIOR_FRONTEND)
    q["baseline"][u.m.TARGET]["sha"]=u.HOTFIX_STAGE
    q["acceptance"]={"stage":u.HOTFIX_STAGE,"checks":{k:False for k in u.CHECKS},
        "reviewer":"Jimmy Shah (owner release instruction; testing pending)",
        "evidence":u.HOTFIX_EVIDENCE,"mode":"pending_owner_live_verification",
        "prior_release":u.HOTFIX_PRIOR_FRONTEND["sha"]}
    return q

def direct_fixture():
    q=fixture()
    q.update(schema=3,stage=u.DIRECT_STAGE,stage_run=u.DIRECT_STAGE_RUN,approval=u.DIRECT_APPROVAL)
    q["baseline"][u.TARGET]=copy.deepcopy(u.DIRECT_PRIOR_FRONTEND)
    q["baseline"][u.m.TARGET]["sha"]=u.DIRECT_STAGE
    q["acceptance"]={"stage":u.DIRECT_STAGE,"checks":{k:False for k in u.CHECKS},
        "reviewer":"Jimmy Shah (owner direct production instruction; live testing pending)",
        "evidence":u.DIRECT_EVIDENCE,"mode":"direct_production_hotfix_pending_live_acceptance",
        "prior_release":u.DIRECT_PRIOR_FRONTEND["sha"],"patch":u.DIRECT_PATCH}
    return q

def card_fixture():
    q=fixture()
    q.update(schema=4,stage=u.DIRECT_STAGE,stage_run=u.DIRECT_STAGE_RUN,approval=u.CARD_APPROVAL)
    q["baseline"][u.TARGET]=copy.deepcopy(u.CARD_PRIOR_FRONTEND)
    q["baseline"][u.m.TARGET]["sha"]=u.DIRECT_STAGE
    q["acceptance"]={"stage":u.DIRECT_STAGE,"checks":{k:False for k in u.CHECKS},
        "reviewer":"Jimmy Shah (owner direct production instruction; live testing pending)",
        "evidence":u.CARD_EVIDENCE,"mode":"direct_production_hotfix_pending_live_acceptance",
        "prior_release":u.CARD_PRIOR_FRONTEND["sha"],"patch":u.CARD_REVIEWED_HEAD,
        "runs":dict(zip(u.CARD_WORKFLOWS,(101,102,103))),"gate_patch":"5"*40,"gate_run":104}
    return q

def admin_fixture():
    q=fixture()
    q.update(schema=5,stage=u.DIRECT_STAGE,stage_run=u.DIRECT_STAGE_RUN,approval=u.ADMIN_APPROVAL)
    q["baseline"][u.TARGET]=copy.deepcopy(u.ADMIN_PRIOR_FRONTEND)
    q["baseline"][u.m.TARGET]["sha"]=u.DIRECT_STAGE
    q["acceptance"]={"stage":u.DIRECT_STAGE,"checks":{k:False for k in u.CHECKS},
        "reviewer":"Jimmy Shah (owner direct production instruction; live testing pending)",
        "evidence":u.ADMIN_EVIDENCE,"mode":"direct_production_hotfix_pending_live_acceptance",
        "prior_release":u.ADMIN_PRIOR_FRONTEND["sha"],"patch":"6"*40,
        "runs":dict(zip(u.ADMIN_RUNS,(201,202,203,204)))}
    return q

def identity_fixture():
    q=admin_fixture()
    q.update(schema=6,approval=u.IDENTITY_APPROVAL)
    q["baseline"][u.TARGET]=copy.deepcopy(u.IDENTITY_PRIOR_FRONTEND)
    q["acceptance"].update(prior_release=u.IDENTITY_PRIOR_FRONTEND["sha"],evidence=u.IDENTITY_EVIDENCE)
    return q

class Release(unittest.TestCase):
    def test_clean_identity_schema_pins_new_live_rollback_and_scope(self):
        q=identity_fixture();self.assertEqual(u.validate(q,parent),q)
        prior=u.IDENTITY_PRIOR_FRONTEND["sha"];candidate=q["acceptance"]["patch"]
        for wrong in ({**q,"schema":5},{**q,"approval":u.ADMIN_APPROVAL},
                      {**q,"baseline":admin_fixture()["baseline"]},
                      {**q,"allow_database_changes":True}):
            with self.assertRaises(ValueError):u.validate(wrong,parent)
        files=set(u.IDENTITY_FILES)
        trees={parent+"^{tree}":"7"*40,candidate+"^{tree}":"7"*40,q["stage"]+"^{tree}":"8"*40,parent+"^1":prior,parent+"^2":candidate}
        def git(*args):
            if args[0]=="rev-parse":return trees[args[1]]
            if args[0]=="merge-base":return prior
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:]==(prior,candidate):return "\n".join(sorted(files))
                if args[2:]==(q["stage"],parent):return "\n".join(sorted(files))
                if args[2:]==(q["stage"],source):return "\n".join(sorted(files|{u.FILE}))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        files.add("worker/src/routes/events.ts")
        with self.assertRaises(ValueError):u.verify_source(source,q,git)
        files.remove("worker/src/routes/events.ts")
        with patch.object(u,"card_jobs",side_effect=[{}, {}, {"native-check":{"conclusion":"success"},"ios-simulator":{"conclusion":"skipped"}},{}]) as jobs,patch.object(u,"card_browser") as browser,patch.object(u,"card_control") as control:
            u.admin_ci(q,"test-token")
            self.assertEqual(jobs.call_count,4)
            self.assertTrue(all(call.args[3]==u.IDENTITY_BRANCH and call.args[2]==candidate for call in jobs.call_args_list))
            self.assertEqual(browser.call_count,2);control.assert_called_once()

    def test_admin_layout_request_source_scope(self):
        q=admin_fixture();self.assertEqual(u.validate(q,parent),q)
        for key in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate({**q,key:True},parent)
        for key,value in (("patch","bad"),("runs",{}),("mode","passed"),("checks",{k:True for k in u.CHECKS}),("prior_release","f"*40)):
            with self.assertRaises(ValueError):u.validate({**q,"acceptance":{**q["acceptance"],key:value}},parent)
        prior=u.ADMIN_PRIOR_FRONTEND["sha"];candidate=q["acceptance"]["patch"];files=set(u.ADMIN_FILES)
        trees={parent+"^{tree}":"7"*40,candidate+"^{tree}":"7"*40,q["stage"]+"^{tree}":"8"*40,parent+"^1":prior,parent+"^2":candidate}
        def git(*args):
            if args[0]=="rev-parse":return trees[args[1]]
            if args[0]=="merge-base":return prior
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:]==(prior,candidate):return "\n".join(sorted(files))
                if args[2:]==(q["stage"],parent):return "\n".join(sorted(files))
                if args[2:]==(q["stage"],source):return "\n".join(sorted(files|{u.FILE}))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        files.add("worker/src/index.ts")
        with self.assertRaises(ValueError):u.verify_source(source,q,git)
        files.remove("worker/src/index.ts");trees[parent+"^2"]="9"*40
        with self.assertRaises(ValueError):u.verify_source(source,q,git)

    def test_admin_ci_requires_both_browser_matrices_and_native_control(self):
        q=admin_fixture();a=q["acceptance"];candidate=a["patch"];runs=a["runs"]
        core={n:"success" for n in ("plan","clean-workspace-build","clean-workspace-rehearsal","shared-build","responsive-browser",
            "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
            "clean V5 regression (invitations-account-and-device)","clean V5 regression (batch-4-games-and-host-tools)",
            "clean V5 regression (batch-4-players-and-reporting)")}
        core.update(dict.fromkeys(u.CARD_CORE_SHARDS,"success"));full={**core,**dict.fromkeys(u.CARD_V5_SHARDS,"success")}
        by_id={runs["browser_pr"]:core,runs["browser_push"]:full,runs["native_pr"]:{"native-check":"success","ios-simulator":"skipped"},
               runs["control_pr"]:{"regression":"success","prepare":"skipped","publish":"skipped"}}
        meta={runs["browser_pr"]:(u.CARD_WORKFLOWS[0],"pull_request"),runs["browser_push"]:(u.CARD_WORKFLOWS[0],"push"),
              runs["native_pr"]:(u.CARD_WORKFLOWS[1],"pull_request"),runs["control_pr"]:(u.WORKFLOW,"pull_request")}
        def github(path,token):
            run_id=int(path.split("/")[3]);workflow,event=meta[run_id]
            if "/jobs?" not in path:return {"id":run_id,"head_sha":candidate,"head_branch":u.ADMIN_BRANCH,"event":event,
                "repository":{"full_name":u.pub.REPO},"head_repository":{"full_name":u.pub.REPO},
                "path":workflow,"status":"completed","conclusion":"success","run_attempt":1}
            rows=by_id[run_id]
            return {"total_count":len(rows),"jobs":[{"name":n,"head_sha":candidate,"status":"completed","conclusion":c} for n,c in rows.items()]}
        with patch.object(u.pub,"github",side_effect=github):
            u.admin_ci(q,"fictional")
            key=next(iter(u.CARD_V5_SHARDS));full.pop(key)
            with self.assertRaises(ValueError):u.admin_ci(q,"fictional")
            full[key]="success";by_id[runs["native_pr"]]["native-check"]="failure"
            with self.assertRaises(ValueError):u.admin_ci(q,"fictional")

    def test_card_request_preserves_scope_and_pending_acceptance(self):
        q=card_fixture();self.assertEqual(u.validate(q,parent),q)
        for key in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate({**q,key:True},parent)
        for key,value in (("patch","invalid"),("patch","9"*40),("gate_patch","invalid"),("gate_run",0),("gate_run",101),("runs",{}),("runs",dict.fromkeys(u.CARD_WORKFLOWS,1)),
                          ("mode","passed"),("checks",{k:True for k in u.CHECKS}),
                          ("prior_release","0"*40),("evidence","Different authorisation")):
            with self.assertRaises(ValueError):u.validate({**q,"acceptance":{**q["acceptance"],key:value}},parent)
        wrong=copy.deepcopy(q);wrong["baseline"][u.TARGET]["versionId"]=baseline(99,"f"*40)["versionId"]
        with self.assertRaises(ValueError):u.validate(wrong,parent)

    def test_card_requires_exact_merge_parents_and_reviewed_delta(self):
        q=card_fixture();prior=u.CARD_PRIOR_FRONTEND["sha"];candidate=q["acceptance"]["patch"];gate=q["acceptance"]["gate_patch"]
        app=set(u.CARD_ANCHOR_FILES);controls=set(u.CARD_CONTROL_FILES);gate_files=set(u.CARD_GATE_FILES)
        stage_delta=app|controls|gate_files|{u.FILE}
        parents={parent+"^1":u.CARD_REVIEWED_MAIN,parent+"^2":gate,gate+"^":u.CARD_REVIEWED_MAIN,
                 u.CARD_REVIEWED_MAIN+"^1":prior,u.CARD_REVIEWED_MAIN+"^2":candidate}
        trees={parent+"^{tree}":"6"*40,gate+"^{tree}":"6"*40,u.CARD_REVIEWED_MAIN+"^{tree}":"7"*40,
               candidate+"^{tree}":"7"*40,q["stage"]+"^{tree}":"8"*40}
        def git(*args):
            if args[0]=="rev-parse":return parents[args[1]] if args[1] in parents else trees[args[1]]
            if args[0]=="merge-base":return args[1]
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:]==(prior,u.CARD_ANCHOR):return "\n".join(sorted(app))
                if args[2:]==(u.CARD_ANCHOR,candidate):return "\n".join(sorted(controls))
                if args[2:]==(prior,candidate):return "\n".join(sorted(app|controls))
                if args[2:]==(u.CARD_REVIEWED_MAIN,gate):return "\n".join(sorted(gate_files))
                if args[2:] in ((q["stage"],parent),(q["stage"],source)):return "\n".join(sorted(stage_delta))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        for extra in ("worker/src/index.ts","native/App.tsx",".github/workflows/native-check.yml"):
            for files in (controls,gate_files):
                files.add(extra)
                with self.assertRaises(ValueError):u.verify_source(source,q,git)
                files.remove(extra)
        parents[parent+"^2"]="9"*40
        with self.assertRaises(ValueError):u.verify_source(source,q,git)
        parents[parent+"^2"]=gate;trees[gate+"^{tree}"]="9"*40
        with self.assertRaises(ValueError):u.verify_source(source,q,git)

    def test_card_ci_requires_exact_pr_and_full_push_checks(self):
        q=card_fixture();candidate=q["acceptance"]["patch"];runs=q["acceptance"]["runs"];gate=q["acceptance"]["gate_patch"]
        browser={n:"success" for n in ("plan","clean-workspace-build","clean-workspace-rehearsal","shared-build","responsive-browser",
            "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
            "clean V5 regression (invitations-account-and-device)","clean V5 regression (batch-4-games-and-host-tools)",
            "clean V5 regression (batch-4-players-and-reporting)")}
        browser.update(dict.fromkeys(u.CARD_CORE_SHARDS,"success"))
        full={**browser,**dict.fromkeys(u.CARD_V5_SHARDS,"success")}
        control={"regression":"success","prepare":"skipped","publish":"skipped"}
        by_id={runs[u.CARD_WORKFLOWS[0]]:browser,runs[u.CARD_WORKFLOWS[1]]:{"native-check":"success","ios-simulator":"skipped"},
               runs[u.WORKFLOW]:control,u.CARD_PUSH_RUN:full,q["acceptance"]["gate_run"]:dict(control)}
        details={v:(k,candidate,u.CARD_BRANCH,"pull_request") for k,v in runs.items()}
        details[u.CARD_PUSH_RUN]=(u.CARD_WORKFLOWS[0],candidate,u.CARD_BRANCH,"push")
        details[q["acceptance"]["gate_run"]]=(u.WORKFLOW,gate,u.CARD_GATE_BRANCH,"pull_request")
        def github(path,token):
            run_id=int(path.split("/")[3]);workflow,sha,branch,event=details[run_id]
            if "/jobs?" not in path:return {"id":run_id,"head_sha":sha,"head_branch":branch,"event":event,
                "repository":{"full_name":u.pub.REPO},"head_repository":{"full_name":u.pub.REPO},
                "path":workflow,"status":"completed","conclusion":"success","run_attempt":1}
            rows=by_id[run_id]
            return {"total_count":len(rows),"jobs":[{"name":n,"head_sha":sha,"status":"completed","conclusion":c} for n,c in rows.items()]}
        with patch.object(u.pub,"github",side_effect=github):
            u.card_ci(q,"fictional-token")
            browser["clean-workspace-rehearsal"]="failure"
            with self.assertRaises(ValueError):u.card_ci(q,"fictional-token")
            browser["clean-workspace-rehearsal"]="success"
            missing=next(iter(u.CARD_V5_SHARDS));full.pop(missing)
            with self.assertRaises(ValueError):u.card_ci(q,"fictional-token")
            full[missing]="success"
            details[u.CARD_PUSH_RUN]=(u.CARD_WORKFLOWS[0],"9"*40,u.CARD_BRANCH,"push")
            with self.assertRaises(ValueError):u.card_ci(q,"fictional-token")
            details[u.CARD_PUSH_RUN]=(u.CARD_WORKFLOWS[0],candidate,u.CARD_BRANCH,"push")
            by_id[q["acceptance"]["gate_run"]]["publish"]="success"
            with self.assertRaises(ValueError):u.card_ci(q,"fictional-token")

    def test_direct_hotfix_is_single_candidate_and_does_not_claim_manual_acceptance(self):
        q=direct_fixture()
        self.assertEqual(u.validate(q,parent),q)
        for key in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate({**q,key:True},parent)
        for changes in ({"stage":"f"*40},{"stage_run":123},{"schema":2},{"schema":1},{"approval":u.HOTFIX_APPROVAL}):
            with self.assertRaises(ValueError):u.validate({**q,**changes},parent)
        for key,value in (("patch","f"*40),("mode","passed"),("prior_release","f"*40),
                          ("evidence","Tests passed"),("checks",{k:True for k in u.CHECKS})):
            with self.assertRaises(ValueError):u.validate({**q,"acceptance":{**q["acceptance"],key:value}},parent)
        stale=copy.deepcopy(q);stale["baseline"][u.TARGET]["versionId"]=baseline(99,"f"*40)["versionId"]
        with self.assertRaises(ValueError):u.validate(stale,parent)

    def test_direct_source_only_exact_patch_and_control_delta(self):
        q=direct_fixture();patch=set(u.DIRECT_PATCH_FILES);control=set(u.DIRECT_CONTROL_FILES);prior=u.DIRECT_PRIOR_FRONTEND["sha"]
        base_delta=patch|control|{u.FILE}
        def git(*args):
            if args[0]=="rev-parse":
                if args[1]==u.DIRECT_PATCH+"^":return prior
                return "1"*40 if args[1].startswith(parent) else "2"*40
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:]==(prior,u.DIRECT_PATCH):return "\n".join(sorted(patch))
                if args[2:]==(u.DIRECT_PATCH,parent):return "\n".join(sorted(control))
                if args[2:]==(prior,parent):return "\n".join(sorted(patch|control))
                if args[2:] in ((q["stage"],parent),(q["stage"],source)):return "\n".join(sorted(base_delta))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        for extra in ("frontend-clean/app/workspace.tsx","worker/src/index.ts",".github/workflows/pkr-production-frontend-update.yml"):
            control.add(extra)
            with self.assertRaises(ValueError):u.verify_source(source,q,git)
            control.remove(extra)
            patch.add(extra)
            with self.assertRaises(ValueError):u.verify_source(source,q,git)
            patch.remove(extra)

    def test_direct_ci_rejects_failed_or_missing_exact_jobs(self):
        q=direct_fixture()
        native={"native-check":"success","ios-simulator":"skipped"}
        browser={n:"success" for n in ("plan","clean-workspace-build","clean-workspace-rehearsal","shared-build","responsive-browser",
                 "clean V5 regression (usability-and-payments)","clean V5 regression (batch-1-and-2-records)",
                 "clean V5 regression (invitations-account-and-device)","clean V5 regression (batch-4-games-and-host-tools)",
                 "clean V5 regression (batch-4-players-and-reporting)")}
        browser.update({f"browser-shard ({n})":"success" for n in range(12)})
        def exact(run,sha,branch,token,path):
            self.assertEqual((sha,branch,token),(u.DIRECT_PATCH,u.DIRECT_BRANCH,"test"))
            self.assertIn((run,path),u.DIRECT_RUNS);return {"run_attempt":1}
        def github(path,token):
            rows=browser if str(u.DIRECT_RUNS[0][0]) in path else native
            return {"total_count":len(rows),"jobs":[{"name":n,"head_sha":u.DIRECT_PATCH,"status":"completed","conclusion":c} for n,c in rows.items()]}
        with patch.object(u.e,"exact_run",side_effect=exact),patch.object(u.pub,"github",side_effect=github):
            u.direct_ci(q,"test")
            browser["clean-workspace-rehearsal"]="failure"
            with self.assertRaises(ValueError):u.direct_ci(q,"test")
            browser["clean-workspace-rehearsal"]="success";native.pop("native-check")
            with self.assertRaises(ValueError):u.direct_ci(q,"test")

    def test_one_off_live_acceptance_is_exact_and_never_claims_tests_passed(self):
        q=hotfix_fixture()
        self.assertEqual(u.validate(q,parent),q)
        for key in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate({**q,key:True},parent)
        for changes in ({"stage":"f"*40},{"stage_run":123},{"schema":1},
                        {"approval":"publish_reviewed_frontend_only"}):
            with self.assertRaises(ValueError):u.validate({**q,**changes},parent)
        for key,value in (("mode","passed"),("prior_release","f"*40),
                          ("evidence","Claimed completed acceptance"),("checks",{k:True for k in u.CHECKS})):
            with self.assertRaises(ValueError):u.validate({**q,"acceptance":{**q["acceptance"],key:value}},parent)
        stale=copy.deepcopy(q);stale["baseline"][u.TARGET]["versionId"]=baseline(99,"f"*40)["versionId"]
        with self.assertRaises(ValueError):u.validate(stale,parent)
        general=fixture();general["acceptance"]["checks"]={k:False for k in u.CHECKS}
        with self.assertRaises(ValueError):u.validate(general,parent)

    def test_hotfix_source_only_exact_control_delta(self):
        q=hotfix_fixture();delta=set(u.HOTFIX_CONTROL_FILES)
        trees={parent:"a"*40,u.HOTFIX_MAIN:"b"*40,u.HOTFIX_STAGE:"b"*40}
        def git(*args):
            if args[0]=="rev-parse":return trees[args[1].split("^")[0]]
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:] in ((q["stage"],parent),(u.HOTFIX_MAIN,parent)):return "\n".join(sorted(delta))
                if args[2:]==(q["stage"],source):return "\n".join(sorted(delta|{u.FILE}))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        for extra in ("frontend-clean/app/workspace.tsx","native/App.tsx","worker/src/index.ts",".github/workflows/pkr-production-frontend-update.yml"):
            delta.add(extra)
            with self.assertRaises(ValueError):u.verify_source(source,q,git)
            delta.remove(extra)
        trees[u.HOTFIX_MAIN]="c"*40
        with self.assertRaises(ValueError):u.verify_source(source,q,git)

    def test_request_scope(self):
        q=fixture();self.assertEqual(u.validate(q,parent),q)
        for key in ("allow_api_publish","allow_database_changes","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate({**q,key:True},parent)
        for bad in ({**q,"target":u.p.API},{**q,"main_parent":"f"*40},{**q,"stage_run":True},
                    {**q,"acceptance":{**q["acceptance"],"checks":{k:False for k in u.CHECKS}}},
                    {**q,"baseline":{u.TARGET:q["baseline"][u.TARGET]}}):
            with self.assertRaises(ValueError):u.validate(bad,parent)
    def test_exact_context(self):
        q=fixture()
        env={"CI":"true","GITHUB_REPOSITORY":u.pub.REPO,"GITHUB_REF":u.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":u.pub.REPO+"/"+u.WORKFLOW+"@"+u.REF,
             "GITHUB_SHA":source,"GITHUB_EVENT_PATH":"fictional-event"}
        event={"repository":{"id":u.pub.REPO_ID,"full_name":u.pub.REPO},"before":parent,"after":source,
               "ref":u.REF,"forced":False,"deleted":False,"created":False}
        def read(path):return event if path=="fictional-event" else q
        def git(*args):
            if args==("rev-parse","HEAD"):return source
            if args==("rev-parse","HEAD^"):return parent
            if args[0]=="status":return ""
            if args[0]=="rev-parse" and args[1].endswith("^{tree}"):return "8"*40
            if args[:2]==("diff","--name-only"):return "" if "--" in args or args[2:]==(stage,parent) else u.FILE
            raise AssertionError(args)
        self.assertEqual(u.context(env,git,read),(source,q))
        for key,value in (("GITHUB_REF_PROTECTED","false"),("GITHUB_REF","refs/heads/staging"),("GITHUB_EVENT_NAME","pull_request")):
            with self.assertRaises(ValueError):u.context({**env,key:value},git,read)
        def runtime(*args):return "worker/src/index.ts" if "--" in args else git(*args)
        with self.assertRaises(ValueError):u.context(env,runtime,read)
        def extra(*args):return u.FILE+"\nfrontend-clean/app/workspace.tsx" if args[:2]==("diff","--name-only") and "--" not in args else git(*args)
        with self.assertRaises(ValueError):u.context(env,extra,read)
    def test_only_accepted_stage_proof_correction(self):
        q=fixture();q["stage"]=u.PROOF_CORRECTION_STAGE
        q["baseline"][u.m.TARGET]["sha"]=q["stage"]
        delta=set(u.PROOF_CORRECTION_FILES)
        def git(*args):
            if args[0]=="rev-parse":return "1"*40 if args[1].startswith(parent) else "2"*40
            if args[:2]==("diff","--name-only"):
                if "--" in args:return ""
                if args[2:]==(parent,source):return u.FILE
                if args[2:]==(q["stage"],parent):return "\n".join(sorted(delta))
                if args[2:]==(q["stage"],source):return "\n".join(sorted(delta|{u.FILE}))
            raise AssertionError(args)
        u.verify_source(source,q,git)
        for extra in ("frontend-clean/app/workspace.tsx","native/App.tsx","worker/src/index.ts",".github/workflows/pkr-production-frontend-update.yml"):
            delta.add(extra)
            with self.assertRaises(ValueError):u.verify_source(source,q,git)
            delta.remove(extra)
        q["stage"]="f"*40
        with self.assertRaises(ValueError):u.verify_source(source,q,git)
    def test_real_public_proof_transport(self):
        # Exercise the real public-check composition, not a mocked public_checks.
        from types import SimpleNamespace
        q=fixture()
        proof={"commit":q["stage"],"environment":"staging","runtime":"actual-clean-workspace","defaultDashboard":True}
        def run(args,**kw):
            self.assertEqual(args[-1],"https://staging.mypkr.app/pkr-review/review-proof.json")
            self.assertIn("'https://staging.mypkr.app/pkr-review/review-proof.json'",args[2])
            self.assertEqual(set(kw["env"]),{"PATH"})
            return SimpleNamespace(returncode=0,stdout=json.dumps({"status":200,"cacheControl":"no-store","body":proof}))
        with patch.object(u.u,"verify_frontend") as stage_check,patch.object(u.p,"verify_public") as production_check,patch.object(u.e,"verify_api") as api_check:
            read=lambda origin,path:u.p.node_public(origin,path,run)
            # Real public dispatcher must allow exactly the fixed stage proof.
            original=u.p.public
            with patch.object(u.p,"public",side_effect=lambda origin,path:original(origin,path,node_read=read)):
                u.public_checks(q,source)
                stage_check.assert_called_once_with(q["stage"])
                self.assertEqual(production_check.call_count,2)
                self.assertEqual(api_check.call_count,2)
            for origin,path in (("https://staging.mypkr.app","/private.json"),("https://mypkr.app","/pkr-review/review-proof.json")):
                with self.assertRaises(ValueError):original(origin,path,node_read=read)
            proof["commit"]="0"*40
            with patch.object(u.p,"public",side_effect=lambda origin,path:original(origin,path,node_read=read)):
                with self.assertRaises(ValueError):u.public_checks(q,source)
    def test_current_exact_main_and_stage(self):
        q=fixture()
        def git(*args):
            if args==("rev-parse","HEAD"):return source
            if args==("status","--porcelain","--untracked-files=no"):return ""
            raise AssertionError(args)
        refs={"main":source,u.pub.BRANCH:q["stage"]}
        def github(path,token):
            self.assertEqual(token,"fictional-token")
            prefix="/git/ref/heads/"
            self.assertTrue(path.startswith(prefix))
            branch=path[len(prefix):]
            return {"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":refs[branch]}}
        with patch.object(u.pub,"git",side_effect=git),patch.object(u.pub,"github",side_effect=github),patch.object(u,"verify_source") as verify:
            u.current(source,q,"fictional-token")
            verify.assert_called_once_with(source,q)
            refs["main"]="f"*40
            with self.assertRaises(ValueError):u.current(source,q,"fictional-token")
            refs["main"]=source
            refs[u.pub.BRANCH]="f"*40
            with self.assertRaises(ValueError):u.current(source,q,"fictional-token")
        with patch.object(u.pub,"git",side_effect=git),patch.object(u.pub,"github",return_value={"ref":"refs/heads/main","object":{"type":"tag","sha":source}}):
            with self.assertRaises(ValueError):u.current(source,q,"fictional-token")

    def test_actual_inventory_and_schema(self):
        q=fixture();m=u.m;values=q["baseline"];domains=u.e.DOMAINS;dns=[]
        q["routing_digest"]=u.p.fingerprint(domains,dns)
        def bindings(name):
            if name not in (u.p.API,m.API):return [{"name":"ASSETS","type":"assets"}]
            staging=name==m.API
            plain={"PKR_ENV":"staging" if staging else "production","PKR_RELEASE_COMMIT":values[name]["sha"],
                   "FRONTEND_URL":m.backend.BRANDED_FRONTEND if staging else "https://mypkr.app",
                   "PKR_STRIPE_NEW_CHECKOUT_V1":"0",**{k:"1" for k in u.u.BATCH12_FLAGS}}
            if staging:plain.update({"PKR_STAGE_BRANDED_ORIGINS":"1",**{k:"1" for k in m.backend.FLAGS}})
            rows=[{"name":"DB","type":"d1","id":m.backend.DB if staging else u.u.PROD_DB},
                  {"name":"KV","type":"kv_namespace","namespace_id":m.backend.KV if staging else u.u.PROD_KV}]
            rows += [{"name":k,"type":"plain_text","text":v} for k,v in plain.items()]
            if staging:rows += [{"name":k,"type":"secret_text"} for k in ("PKR_STAGE_GOOGLE_CLIENT_SECRET","PKR_STAGE_JWT_SECRET","PKR_STAGE_CONTACT_KEY")]
            return rows
        def read(method,path,body=None):
            self.assertEqual(method,"GET")
            if path==m.ZPATH:return {"result":{"account":{"id":u.pub.ACCOUNT}}}
            for name,v in values.items():
                if path==m.SCRIPTS+"/"+name+"/deployments":
                    return {"result":{"deployments":[{"id":v["deploymentId"],"versions":[{"version_id":v["versionId"],"percentage":100}]}]}}
                if path==m.SCRIPTS+"/"+name+"/versions/"+v["versionId"]:
                    return {"result":{"id":v["versionId"],"resources":{"bindings":bindings(name)},"annotations":{"workers/tag":v["sha"]}}}
            raise AssertionError(path)
        with patch.object(u.p,"routing",return_value=(domains,dns)):
            u.inventory(q,values[u.TARGET],read)
            with self.assertRaises(ValueError):u.inventory(q,{**values[u.TARGET],"sha":"0"*40},read)
            with self.assertRaises(ValueError):u.inventory({**q,"routing_digest":"0"*64},values[u.TARGET],read)
        def schema(method,path,body):
            self.assertEqual(method,"POST");self.assertEqual(path,m.ACCOUNT+"/d1/database/"+u.u.PROD_DB+"/query")
            self.assertTrue(body["sql"].startswith("SELECT name,type FROM sqlite_master WHERE name IN ("))
            return {"result":[{"results":[{"name":n,"type":"table"} for n in u.u.BATCH12_TABLES]}]}
        u.schema(schema)
        with self.assertRaises(ValueError):u.schema(lambda *a:{"result":[{"results":[]}]})
    def test_full_publisher_success_and_failure_paths(self):
        for fault in (None,"preflight","public","lost_ack"):
            with self.subTest(fault=fault),tempfile.TemporaryDirectory() as temp,ExitStack() as stack:
                work=Path(temp);cli=work/"fictional-cli";cli.touch()
                q=hotfix_fixture();prior=q["baseline"][u.TARGET];new=baseline(9,source);active=[prior];calls=[];rollback=[]
                def read(method,path,body=None):
                    if method=="POST":
                        self.assertEqual(path,u.m.SCRIPTS+"/"+u.TARGET+"/deployments")
                        self.assertEqual(body["versions"],[{"version_id":prior["versionId"],"percentage":100}])
                        rollback.append(True);active[0]={**prior,"deploymentId":baseline(10,prior["sha"])["deploymentId"]}
                        return {"success":True}
                    raise AssertionError("Unexpected provider request")
                def inventory(request,expected,provider):
                    self.assertEqual(request,q);self.assertEqual(expected,active[0]);self.assertIs(provider,read)
                def schema(provider):
                    self.assertIs(provider,read)
                    if fault=="preflight":raise ValueError("missing table")
                def public(request,sha):
                    if fault=="public" and sha==source:raise ValueError("wrong public proof")
                    self.assertEqual(sha,active[0]["sha"])
                def command(args,cwd,credentialed=False):
                    self.assertEqual(cwd,work);self.assertEqual(args[:4],[str(cli),"deploy","--prebuilt","--no-provision"])
                    calls.append(credentialed)
                    if credentialed:
                        self.assertEqual(args[-2:],["--tag",source]);active[0]=new
                        if fault=="lost_ack":raise ValueError("interrupted acknowledgement")
                    else:self.assertIn("--dry-run",args)
                stack.enter_context(patch.dict(os.environ,{"PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED":"1",
                    "CLOUDFLARE_ACCOUNT_ID":u.pub.ACCOUNT,"CLOUDFLARE_API_TOKEN":"fictional"},clear=True))
                stack.enter_context(patch.object(u,"current"))
                stack.enter_context(patch.object(u,"inventory",side_effect=inventory))
                stack.enter_context(patch.object(u,"schema",side_effect=schema))
                stack.enter_context(patch.object(u,"public_checks",side_effect=public))
                stack.enter_context(patch.object(u.m,"active",side_effect=lambda r,name:u.m.baseline_ids(active[0])))
                stack.enter_context(patch.object(u.m,"cli_command",side_effect=command))
                stack.enter_context(redirect_stdout(io.StringIO()))
                if fault is None:
                    u.publish(source,q,work,work,cli,"fictional-token",read)
                    self.assertEqual(calls,[False,True]);self.assertEqual(rollback,[])
                    evidence=json.loads((work/"production-frontend-evidence.json").read_text())
                    self.assertEqual(evidence["state"],"public_production_frontend_verified")
                    self.assertFalse(evidence["manualAcceptanceComplete"])
                    self.assertEqual(evidence["acceptance"],q["acceptance"])
                else:
                    with self.assertRaises(ValueError):u.publish(source,q,work,work,cli,"fictional-token",read)
                    if fault=="preflight":
                        self.assertEqual(calls,[]);self.assertEqual(rollback,[])
                    else:
                        self.assertEqual(calls,[False,True]);self.assertEqual(rollback,[True])
                        self.assertEqual(active[0]["versionId"],prior["versionId"])
                        self.assertEqual(json.loads((work/"production-frontend-evidence.json").read_text())["state"],"frontend_rollback_verified")
if __name__=="__main__":unittest.main()
