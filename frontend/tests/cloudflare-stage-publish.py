#!/usr/bin/env python3
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
spec=importlib.util.spec_from_file_location("publish",Path(__file__).resolve().parents[1]/"scripts/publish-cloudflare-stage.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class PublishTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.identity={"sha":"a"*40,"tree":"b"*40,"run":"123","artifact":"456","digest":"c"*64}
        self.env={"CI":"true","GITHUB_REPOSITORY":mod.REPO,"GITHUB_REF":mod.REF,"GITHUB_REF_PROTECTED":"true",
                  "GITHUB_EVENT_NAME":"workflow_dispatch","PKR_STAGE_FRONTEND_RELEASE_ENABLED":"1",
                  "EXPECTED_COMMIT":"a"*40,"GITHUB_SHA":"a"*40,"BUILD_RUN_ID":"123",
                  "BUILD_ARTIFACT_ID":"456","BUILD_ARCHIVE_SHA256":"c"*64}
        self.run={"id":123,"path":mod.WORKFLOW,"event":"push","head_sha":"a"*40,"head_branch":mod.BRANCH,
                  "head_repository":{"full_name":mod.REPO},"repository":{"full_name":mod.REPO},
                  "status":"completed","conclusion":"success"}
        self.row={"id":456,"name":mod.ARTIFACT,"expired":False,"size_in_bytes":123,"digest":"sha256:"+"d"*64,
                  "workflow_run":{"id":123,"repository_id":mod.REPO_ID,"head_repository_id":mod.REPO_ID,
                                  "head_sha":"a"*40,"head_branch":mod.BRANCH}}

    def git(self,*args):
        return "" if args[0]=="status" else "b"*40 if args[-1]=="HEAD^{tree}" else "a"*40

    def write_config(self,root=None,worker=None):
        (self.root/"workers/default/bundle").mkdir(parents=True,exist_ok=True)
        (self.root/"config.json").write_text(json.dumps(mod.EXPECTED_ROOT if root is None else root))
        (self.root/"workers/default/worker.config.json").write_text(json.dumps(mod.EXPECTED_WORKER if worker is None else worker))
        (self.root/"workers/default/bundle/index.js").write_text("export default {};")

    def test_exact_manual_context(self):
        self.assertEqual(mod.context(self.env,self.git),self.identity)
        for patch in ({"GITHUB_REF_PROTECTED":"false"},{"GITHUB_EVENT_NAME":"push"},{"GITHUB_REF":"refs/heads/main"},
                      {"EXPECTED_COMMIT":"b"*40},{"PKR_STAGE_FRONTEND_RELEASE_ENABLED":"0"},{"BUILD_ARTIFACT_ID":"../123"}):
            with self.assertRaises(ValueError):mod.context({**self.env,**patch},self.git)

    def test_push_and_artifact_only(self):
        mod.verify_run(self.run,self.identity)
        for patch in ({"event":"pull_request"},{"head_sha":"b"*40},{"conclusion":"failure"},{"head_branch":"main"}):
            with self.assertRaises(ValueError):mod.verify_run({**self.run,**patch},self.identity)
        self.assertEqual(mod.verify_artifact({"artifacts":[self.row],"total_count":1},self.identity),(123,"d"*64))
        for patch in ({"expired":True},{"id":999},{"digest":"wrong"},{"workflow_run":{"id":123,"head_sha":"b"*40}}):
            with self.assertRaises(ValueError):mod.verify_artifact({"artifacts":[{**self.row,**patch}],"total_count":1},self.identity)

    def test_observed_output_schema_only(self):
        self.write_config()
        self.assertTrue(mod.validate_config(self.root))
        for patch in ({"name":"pkr-reloaded-worker"},{"env":{"DB":{"type":"d1"}}},{"triggers":{"routes":["mypkr.app/*"]}},
                      {"compatibilityDate":"2027-01-01"},{"env":{"SECRET":{"type":"secret"}}}):
            self.write_config(worker={**mod.EXPECTED_WORKER,**patch})
            with self.assertRaises(ValueError):mod.validate_config(self.root)
        self.write_config(root={**mod.EXPECTED_ROOT,"settings":{"accountId":"other"}})
        with self.assertRaises(ValueError):mod.validate_config(self.root)

    def test_initial_publish_only(self):
        result={mod.WORKERS_PATH:[{"id":"pkr-reloaded-worker"},{"id":"pkr-reloaded-worker-staging"}],
                "/workers/subdomain":{"subdomain":"jeemit1"},"/workers/domains":[]}
        self.assertEqual(mod.initial_preflight(result.__getitem__),[])
        result[mod.WORKERS_PATH].append({"id":mod.WORKER})
        with self.assertRaises(ValueError):mod.initial_preflight(result.__getitem__)

if __name__=="__main__":unittest.main()
