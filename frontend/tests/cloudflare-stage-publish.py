#!/usr/bin/env python3
import copy
import contextlib
import io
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

    def test_protected_diagnostics_never_relay_raw_error_or_token(self):
        diag=mod.diag
        stream=io.StringIO()
        def reject():
            raise diag.ReadFailure(403)
        with contextlib.redirect_stdout(stream):
            with self.assertRaises(diag.ReadFailure):diag.phase("database_schema",reject)
            self.assertEqual(diag.phase("worker_settings",lambda:123),123)
            with self.assertRaises(RuntimeError):diag.phase("backend_context",lambda:(_ for _ in ()).throw(RuntimeError("synthetic-private-token")))
        output=stream.getvalue()
        self.assertNotIn("synthetic-private-token",output)
        self.assertIn("PKR_STAGE_CHECK database_schema FAIL HTTP_403",output)
        self.assertIn("PKR_STAGE_CHECK worker_settings PASS",output)
        self.assertIn("PKR_STAGE_CHECK backend_context FAIL REJECTED",output)
        self.assertEqual(diag.safe_lines(output+"synthetic-private-token\nPKR_STAGE_CHECK secret_value PASS\nPKR_STAGE_CHECK worker_settings FAIL SECRET_TOKEN\nPKR_STAGE_CHECK database_schema FAIL HTTP_403 raw value\n"),output.splitlines())

    def test_prior_public_proof_matches_exact_baseline(self):
        sha="a"*40
        proof={"schema":1,"commit":sha,"environment":"staging","api_origin":"https://pkr-reloaded-worker-staging.jeemit1.workers.dev"}
        def read(kind):
            self.assertEqual(kind,"frontend-proof")
            return proof,{"Cache-Control":"no-store"}
        mod.verify_prior_frontend(sha,read)
        with self.assertRaises(ValueError):mod.verify_prior_frontend("b"*40,read)
        with self.assertRaises(ValueError):mod.verify_prior_frontend(sha,lambda kind:(proof,{"Cache-Control":"max-age=600"}))
        def forbidden(kind):raise mod.diag.ReadFailure(403)
        with self.assertRaises(mod.diag.ReadFailure):mod.verify_prior_frontend(sha,forbidden)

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

    def test_one_time_protected_request(self):
        parent="e"*40
        env={**self.env,"GITHUB_EVENT_NAME":"push",
             "GITHUB_WORKFLOW_REF":mod.REPO+"/"+mod.REQUEST_WORKFLOW+"@"+mod.REF,
             "GITHUB_EVENT_PATH":"synthetic-event"}
        event={"before":parent,"after":"a"*40,"ref":mod.REF,"forced":False,"deleted":False,"created":False,
               "repository":{"id":mod.REPO_ID,"full_name":mod.REPO}}
        request={"schema":1,"operation":"initial_cloudflare_frontend_staging_only","branch":mod.BRANCH,
                 "base_sha":parent,"target":mod.WORKER,"requires_environment_review":True,
                 "allow_production":False,"allow_api_handoff":False}
        def git(*args):
            if args==("rev-parse","HEAD^"):return parent
            if args[0]=="diff":return mod.REQUEST_FILE
            return self.git(*args)
        def read(path):return event if path=="synthetic-event" else request
        self.assertEqual(mod.context(env,git,read),self.identity)
        for patch in ({"GITHUB_REF_PROTECTED":"false"},{"GITHUB_WORKFLOW_REF":mod.REPO+"/"+mod.WORKFLOW+"@"+mod.REF},
                      {"GITHUB_REF":"refs/heads/main"},{"PKR_STAGE_FRONTEND_RELEASE_ENABLED":"0"}):
            with self.assertRaises(ValueError):mod.context({**env,**patch},git,read)
        for field,value in (("forced",True),("before","f"*40),("after","f"*40)):
            changed={**event,field:value}
            with self.assertRaises(ValueError):mod.context(env,git,lambda path:changed if path=="synthetic-event" else request)
        for field,value in (("allow_production",True),("allow_api_handoff",True),("base_sha","f"*40),
                            ("requires_environment_review",False)):
            changed={**request,field:value}
            with self.assertRaises(ValueError):mod.context(env,git,lambda path:event if path=="synthetic-event" else changed)
        def unchanged(*args):return "" if args[0]=="diff" else git(*args)
        with self.assertRaises(ValueError):mod.context(env,unchanged,read)

    def test_coordinated_handoff_requires_exact_prior_version(self):
        parent="e"*40
        env={**self.env,"GITHUB_EVENT_NAME":"push",
             "GITHUB_WORKFLOW_REF":mod.REPO+"/"+mod.REQUEST_WORKFLOW+"@"+mod.REF,
             "GITHUB_EVENT_PATH":"synthetic-event"}
        event={"before":parent,"after":"a"*40,"ref":mod.REF,"forced":False,"deleted":False,"created":False,
               "repository":{"id":mod.REPO_ID,"full_name":mod.REPO}}
        baseline={"sha":"e"*40,"deploymentId":"11111111-1111-1111-1111-111111111111",
                  "versionId":"22222222-2222-2222-2222-222222222222"}
        request={"schema":1,"operation":"coordinated_cloudflare_staging_handoff","branch":mod.BRANCH,
                 "base_sha":parent,"target":mod.WORKER,"requires_environment_review":True,
                 "allow_production":False,"allow_api_handoff":True,"previous_frontend":baseline}
        def git(*args):
            if args==("rev-parse","HEAD^"):return parent
            if args[0]=="diff":return mod.REQUEST_FILE
            return self.git(*args)
        def read(path):return event if path=="synthetic-event" else request
        self.assertEqual(mod.context(env,git,read),{**self.identity,"handoff":baseline})
        for patch in ({"allow_production":True},{"allow_api_handoff":False},
                      {"previous_frontend":{**baseline,"versionId":"invalid"}},
                      {"previous_frontend":{**baseline,"sha":"main"}}):
            with self.assertRaises(ValueError):mod.context(env,git,lambda path:event if path=="synthetic-event" else {**request,**patch})
        result={mod.WORKERS_PATH:[{"id":"pkr-reloaded-worker"},{"id":"pkr-reloaded-worker-staging"},{"id":mod.WORKER}],
                "/workers/subdomain":{"subdomain":"jeemit1"},"/workers/domains":[],
                mod.WORKERS_PATH+"/"+mod.WORKER+"/settings":{"bindings":[{"name":"ASSETS","type":"assets"}]},
                mod.WORKERS_PATH+"/"+mod.WORKER+"/deployments":{"deployments":[{"id":baseline["deploymentId"],
                "versions":[{"version_id":baseline["versionId"],"percentage":100}]}]}}
        proofs=[]
        self.assertEqual(mod.update_preflight(result.__getitem__,baseline,proofs.append),[])
        self.assertEqual(proofs,[baseline["sha"]])
        with self.assertRaises(ValueError):mod.update_preflight(result.__getitem__,{**baseline,"versionId":"33333333-3333-3333-3333-333333333333"},proofs.append)
        result["/workers/domains"]=[{"service":mod.WORKER}]
        with self.assertRaises(ValueError):mod.update_preflight(result.__getitem__,baseline,proofs.append)

    def test_automatic_preparation_waits_for_every_exact_check(self):
        spec2=importlib.util.spec_from_file_location("prepare",Path(__file__).resolve().parents[1]/"scripts/prepare-cloudflare-stage-request.py")
        prep=importlib.util.module_from_spec(spec2)
        spec2.loader.exec_module(prep)
        push={**self.run,"run_number":1,"run_attempt":1}
        rows=[{**self.run,"path":path,"event":"pull_request","id":i+500,"run_number":1,"run_attempt":1}
              for i,path in enumerate(mod.release.WORKFLOWS)]
        def doc(items):return {"total_count":len(items),"workflow_runs":items}
        self.assertEqual(prep.ready_run(doc([push]),doc(rows),"a"*40),"123")
        self.assertIsNone(prep.ready_run(doc([push]),doc(rows[:-1]),"a"*40))
        running={**rows[0],"status":"in_progress","conclusion":None}
        self.assertIsNone(prep.ready_run(doc([push]),doc([running,*rows[1:]]),"a"*40))
        failed={**rows[0],"conclusion":"failure"}
        with self.assertRaises(ValueError):prep.ready_run(doc([push]),doc([failed,*rows[1:]]),"a"*40)
        with self.assertRaises(ValueError):prep.ready_run(doc([{**push,"head_sha":"b"*40}]),doc(rows),"a"*40)

if __name__=="__main__":unittest.main()
