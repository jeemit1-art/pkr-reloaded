#!/usr/bin/env python3
"""Offline fictional metadata and diffs. No GitHub or provider calls."""
import json
import unittest
from copy import deepcopy
import pkr_native_ci as n

A,B,C,D = "a"*40,"b"*40,"c"*40,"d"*40
request={"schema":1,"operation":"update_existing_branded_frontend_only",
 "base_sha":B,"branch":n.BRANCH,"target":"pkr-reloaded-frontend-branded-staging",
 "requires_environment_review":True,"allow_production":False,"allow_api_publish":False,
 "allow_billing":False,"allow_domain_changes":False,"previous_frontend":{"sha":A},
 "previous_api":{"sha":D}}
run={"id":123,"run_attempt":1,"head_sha":A,"head_branch":n.BRANCH,
 "path":n.WORKFLOW,"event":"pull_request","status":"completed","conclusion":"success",
 "repository":{"full_name":n.REPO},"head_repository":{"full_name":n.REPO}}
job={"name":"staging-apk","run_id":123,"run_attempt":1,"head_sha":A,
 "status":"completed","conclusion":"success",
 "steps":[{"name":s,"status":"completed","conclusion":"success"} for s in n.REQUIRED_STEPS]}
artifact={"name":n.ARTIFACT,"id":456,"expired":False,"digest":"sha256:"+"a"*64,"size_in_bytes":100,
 "workflow_run":{"id":123,"repository_id":n.REPO_ID,"head_repository_id":n.REPO_ID,
 "head_branch":n.BRANCH,"head_sha":A}}
class Tests(unittest.TestCase):
 def setUp(self):
    self.q=deepcopy(request);self.run=deepcopy(run);self.job=deepcopy(job);self.art=deepcopy(artifact)
    self.files={n.REQUEST,"frontend/src/app/theme.css"};self.review=None
    self.input_changed=False;self.parent_changed=False;self.ancestor=True
 def git(self,*args):
    if args==("rev-parse",C+"^"):return B
    if args in (("rev-parse","HEAD^{tree}"),("rev-parse",C+"^{tree}")):return B
    if args==("show",C+":"+n.REQUEST):return json.dumps(self.q)
    if args==("show",C+":"+n.IMPACT):return json.dumps(self.review)
    if args[0]=="merge-base":
        if not self.ancestor:raise ValueError("not ancestor")
        return ""
    if args[:3]==("diff","--name-only",B):return "native/App.tsx" if self.parent_changed else n.REQUEST
    if args[:2]==("diff","--name-only"):
        if len(args)>5:return "native/App.tsx" if self.input_changed else ""
        return "\n".join(sorted(self.files))
    raise AssertionError(args)
 def read(self,path):
    if path.startswith("/branches/"):return {"protected":True,"commit":{"sha":C}}
    if path.startswith("/actions/workflows/"):return {"workflow_runs":[self.run]}
    if "/jobs?" in path:return {"total_count":1,"jobs":[self.job]}
    if "/artifacts?" in path:return {"total_count":1,"artifacts":[self.art]}
    if path=="/actions/runs/123":return self.run
    raise AssertionError(path)
 def test_web_css_and_exact_native_artifact(self):
    self.assertTrue(n.web_only_request(C,self.git))
    self.assertEqual(n.reusable_apk(C,self.read,self.git)["artifact"],456)
 def test_shared_native_api_and_unknown_fall_back(self):
    for p in ["native/App.tsx","worker/src/api.ts","frontend/src/lib/api.ts","frontend/package.json","unknown"]:
        self.files={n.REQUEST,p}
        self.assertFalse(n.web_only_request(C,self.git),p)
    self.files={n.REQUEST,"frontend/src/app/theme.css"};self.input_changed=True
    self.assertFalse(n.web_only_request(C,self.git))
 def test_only_exact_safe_request(self):
    self.q["allow_production"]=True
    self.assertFalse(n.web_only_request(C,self.git));self.q=deepcopy(request)
    self.parent_changed=True
    self.assertFalse(n.web_only_request(C,self.git));self.parent_changed=False
    self.ancestor=False
    self.assertFalse(n.web_only_request(C,self.git))
 def test_explicit_web_markup_review(self):
    path="frontend/src/app/games/[id]/page.tsx"
    self.files={n.REQUEST,n.IMPACT,path}
    self.assertFalse(n.web_only_request(C,self.git))
    self.review={"schema":1,"baseline_sha":A,"impact":"web_only","native_features_unchanged":True,
       "reviewed_paths":[path],"reason":"Correct web-only duplicate document ownership.",
       "native_parity_review":"Native does not use DOM and its host action is unchanged."}
    self.assertTrue(n.web_only_request(C,self.git))
    self.review["reviewed_paths"]=[]
    self.assertFalse(n.web_only_request(C,self.git))
 def test_never_reuse_skipped_or_expired_apk(self):
    self.job["steps"][3]["conclusion"]="skipped"
    self.assertIsNone(n.reusable_apk(C,self.read,self.git));self.job=deepcopy(job)
    self.art["expired"]=True
    self.assertIsNone(n.reusable_apk(C,self.read,self.git));self.art=deepcopy(artifact)
    self.art["workflow_run"]["head_sha"]=C
    self.assertIsNone(n.reusable_apk(C,self.read,self.git))
 def test_commercial_exact_actual_compilation(self):
    self.assertEqual(n.exact_commercial_apk(A,123,self.read)["sha"],A)
    with self.assertRaises(ValueError):n.exact_commercial_apk(C,123,self.read)
    self.job["steps"][3]["conclusion"]="skipped"
    with self.assertRaises(ValueError):n.exact_commercial_apk(A,123,self.read)
    self.run["event"]="workflow_dispatch";self.job=deepcopy(job)
    self.assertEqual(n.exact_commercial_apk(A,123,self.read)["sha"],A)
 def test_pr_scope_manual_or_fork_cannot_defer(self):
    env={"GITHUB_REPOSITORY":n.REPO,"GITHUB_EVENT_NAME":"pull_request"}
    event={"pull_request":{"head":{"sha":C,"ref":n.BRANCH,"repo":{"full_name":n.REPO}},
        "base":{"ref":"main","repo":{"full_name":n.REPO}}}}
    self.assertEqual(n.pr_scope(env,event,self.read,self.git)["artifact"],456)
    self.assertIsNone(n.pr_scope({**env,"GITHUB_EVENT_NAME":"workflow_dispatch"},event,self.read,self.git))
    event["pull_request"]["head"]["repo"]["full_name"]="fork/pkr"
    self.assertIsNone(n.pr_scope(env,event,self.read,self.git))
if __name__=="__main__":unittest.main()
