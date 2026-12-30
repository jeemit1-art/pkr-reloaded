#!/usr/bin/env python3
"""Credential-free replay of the T01 acceptance cases and negative cases."""
import importlib.util
import hashlib
import base64
import io
import zipfile
from pathlib import Path
import unittest
import tempfile
import json
import subprocess
import os
import sys

PATH = Path(__file__).with_name("pkr-release-summary.py")
spec = importlib.util.spec_from_file_location("release_summary", PATH)
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)
SHA = "95fcb9abfd8450fa384065883b2aec72c806c28b"
OLD = "87cc2a3eff0ab9eb7a098a6401bd2d59592adb41"
API = {"deploymentId": "11111111-1111-4111-8111-111111111111", "versionId": "33333333-3333-4333-8333-333333333333"}
WEB = {"deploymentId": "22222222-2222-4222-8222-222222222222", "versionId": "44444444-4444-4444-8444-444444444444"}


def proof(target="production", state="public_pair_verified", **changes):
    return {"source": SHA, "environment": target, "state": state, "publishedApi": API,
            "publishedFrontend": WEB, "routingPreserved": True, "databaseMigration": False,
            "dnsChanged": False, "billingChanged": False, "originalRecordsPreserved": True,
            "authenticatedAcceptance": False, **changes}


def render(p, job="success", kind="code-only", target="production", build="success",
           test="success", gate="success", entered=True):
    return s.render_summary(kind, target, SHA, build, test, gate, job,
                            p["publication"], p["verification"], entered)


class ReleaseSummary(unittest.TestCase):
    def no_live(self, result):
        self.assertNotIn("**LIVE VERIFIED**", result)

    def test_observed_legacy_skipped_publish(self):
        # Observed run 52749632286: release-safety succeeded; publication skipped.
        p = s.classify_proof("legacy", "production", SHA, "skipped", None)
        report = render(p, job="skipped", kind="legacy", build="skipped", entered=False)
        self.assertIn("Skipped / not attempted", report)
        self.assertIn("Offline release-safety tests | Passed", report)
        self.no_live(report)

    def test_observed_protected_readiness_failure(self):
        # Observed run 52749632337: controls passed, readiness failed, publish skipped.
        p = s.classify_proof("code-only", "production", SHA, "skipped", None)
        report = render(p, job="skipped", build="failure", gate="failure", entered=False)
        self.assertIn("Exact-source candidate readiness | Failed", report)
        self.assertIn("Release control tests | Passed", report)
        self.assertIn("Skipped / not attempted", report)
        self.no_live(report)

    def test_failed_publish_after_partial_write(self):
        p = s.classify_proof("code-only", "production", SHA, "failure", proof(state="frontend_published"))
        report = render(p, job="failure")
        self.assertIn("Failed; partial publication recorded", report)
        self.no_live(report)

    def test_success_exact_verified_proof(self):
        p = s.classify_proof("code-only", "production", SHA, "success", proof())
        report = render(p)
        self.assertIn("**LIVE VERIFIED**", report)
        self.assertIn("signed-in acceptance separate", report)

    def test_staging_is_not_production(self):
        p = s.classify_proof("code-only", "staging", SHA, "success", proof(target="staging"))
        report = render(p, target="staging")
        self.assertIn("Staging public pair verified", report)
        self.no_live(report)

    def test_wrong_source_and_wrong_environment(self):
        for e in (proof(source=OLD), proof(target="staging")):
            p = s.classify_proof("code-only", "production", SHA, "success", e)
            self.no_live(render(p))

    def test_proof_missing_or_malformed(self):
        for e in (None, [], {}, proof(publishedApi="not-a-version"), proof(routingPreserved=False),
                  proof(originalRecordsPreserved=False), proof(databaseMigration=True)):
            p = s.classify_proof("code-only", "production", SHA, "success", e)
            self.no_live(render(p))

    def test_success_proof_but_job_failed_or_cancelled(self):
        p = s.classify_proof("code-only", "production", SHA, "success", proof())
        for job in ("failure", "cancelled", "skipped", ""):
            self.no_live(render(p, job=job))
        for k in ("build", "test", "gate"):
            self.no_live(render(p, **{k: "failure"}))
        self.no_live(render(p, entered=False))

    def test_failed_step_cannot_verify(self):
        p = s.classify_proof("code-only", "production", SHA, "failure", proof())
        self.assertEqual(p["verification"], "unverified")
        self.no_live(render(p))

    def test_rollback(self):
        p = s.classify_proof("code-only", "production", SHA, "failure", proof(state="code_rollback_verified"))
        report = render(p, job="failure")
        self.assertIn("rollback verified by release script", report)
        self.no_live(report)

    def test_legacy_detached_only(self):
        e = {"main": SHA, "state": "detached_frontend_verified", "publishedApi": API,
             "publishedFrontend": WEB, "domainChanged": False, "billingChanged": False}
        p = s.classify_proof("legacy", "production", SHA, "success", e)
        report = render(p, kind="legacy")
        self.assertIn("Detached frontend only", report)
        self.no_live(report)
        e.update(state="public_production_verified", domainChanged=True)
        p = s.classify_proof("legacy", "production", SHA, "success", e)
        self.assertIn("**LIVE VERIFIED**", render(p, kind="legacy"))

    def test_candidate_only(self):
        report = s.render_summary("candidate", "none", SHA, "success", "success", "", "skipped")
        self.assertIn("Independent artefact restore | Passed", report)
        self.assertIn("no publication in this run", report)
        self.no_live(report)


    def test_exact_source_run_replay_and_artifact(self):
        # Fictional successful publication with exact observed source schema.
        run_id = 52749632337
        run = {"id": run_id, "path": ".github/workflows/pkr-existing-cloudflare-results-release.yml",
               "repository": {"id": s.REPO_ID}, "head_repository": {"id": s.REPO_ID},
               "head_sha": SHA, "head_branch": "main", "event": "push", "status": "completed",
               "conclusion": "success", "run_attempt": 1}
        def job(name, conclusion, steps=()):
            return {"name": name, "conclusion": conclusion, "status": "completed", "run_id": run_id,
                    "head_sha": SHA, "run_attempt": run["run_attempt"],
                    "steps": [{"name": n, "conclusion": c} for n, c in steps]}
        rows = [job("verify-controls", "success"), job("verified-build-ready", "success"),
                job("publish-staging", "skipped"), job("publish-production", "success", (
                    ("Set up job", "success"), ("Publish existing production pair after protected staging acceptance", "success")))]
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as z:
            z.writestr("pkr-code-only-evidence.json", json.dumps(proof()))
        blob = stream.getvalue()
        art = {"id": 123, "name": "pkr-existing-production-release-evidence", "expired": False,
               "size_in_bytes": len(blob), "digest": "sha256:"+hashlib.sha256(blob).hexdigest(),
               "workflow_run": {"id": run_id, "head_sha": SHA, "head_branch": "main",
                                "repository_id": s.REPO_ID, "head_repository_id": s.REPO_ID}}
        def read(path, binary=False):
            if binary:
                return blob
            if "/jobs?" in path:
                return {"total_count": len(rows), "jobs": rows}
            if "/artifacts?" in path:
                return {"total_count": 1, "artifacts": [art]}
            return run
        report = s.report_run(run_id, read)
        self.assertIn("**LIVE VERIFIED**", report)
        art["digest"] = "sha256:"+"0"*64
        self.no_live(s.report_run(run_id, read))
        art["digest"] = "sha256:"+hashlib.sha256(blob).hexdigest()
        rows[-1]["conclusion"] = "failure"
        self.no_live(s.report_run(run_id, read))
        rows[-1]["conclusion"] = "success"
        run["run_attempt"] = 2
        for row in rows:
            row["run_attempt"] = 2
        self.no_live(s.report_run(run_id, read))
        run["run_attempt"] = 1
        for row in rows:
            row["run_attempt"] = 1
        run["event"] = "pull_request"
        self.no_live(s.report_run(run_id, read))
        run["event"] = "push"
        run["head_repository"]["id"] = 99
        with self.assertRaises(s.EvidenceError):
            s.report_run(run_id, read)

    def test_recovery_pinned_application_source(self):
        # Mirrors the PR #304 contract: control-only descendant, exact prior
        # application source, independently restored proof artefact.
        head='b'*40;run_id=123;source=SHA
        run={'id':run_id,'head_sha':head,'head_branch':'main','event':'push','status':'completed','conclusion':'success','run_attempt':1,'path':'.github/workflows/pkr-existing-cloudflare-results-release.yml','repository':{'id':s.REPO_ID},'head_repository':{'id':s.REPO_ID}}
        code=f'PROD_PARENT="{source}"\nPROD_SOURCE=PROD_PARENT\n'.encode()
        path='frontend/scripts/publish-existing-cloudflare-results.py'
        blob=hashlib.sha1(b'blob '+str(len(code)).encode()+b'\x00'+code).hexdigest()
        files=[{'filename':name,'status':'modified','sha':blob if name==path else 'a'*40} for name in s.CONTROL_FILES]
        compare={'status':'ahead','behind_by':0,'ahead_by':1,'total_commits':1,'base_commit':{'sha':source},'merge_base_commit':{'sha':source},'commits':[{'sha':head}],'files':files}
        publisher={'path':path,'encoding':'base64','content':base64.b64encode(code).decode(),'size':len(code),'sha':blob}
        def job(name,conclusion,steps=()):return {'name':name,'conclusion':conclusion,'status':'completed','run_id':run_id,'head_sha':head,'run_attempt':1,'steps':[{'name':x,'conclusion':y} for x,y in steps]}
        rows=[job('verify-controls','success'),job('verified-build-ready','success'),job('publish-staging','skipped'),job('publish-production','success',[('Set up job','success'),('Publish existing production pair after protected staging acceptance','success')])]
        z=io.BytesIO()
        with zipfile.ZipFile(z,'w') as stream:stream.writestr('pkr-code-only-evidence.json',json.dumps(proof()))
        archive=z.getvalue();artifact={'id':456,'name':'pkr-existing-production-release-evidence','expired':False,'size_in_bytes':len(archive),'digest':'sha256:'+hashlib.sha256(archive).hexdigest(),'workflow_run':{'id':run_id,'head_sha':head,'head_branch':'main','repository_id':s.REPO_ID,'head_repository_id':s.REPO_ID}}
        def read(url,binary=False):
            if binary:return archive
            if '/jobs?' in url:return {'total_count':len(rows),'jobs':rows}
            if '/artifacts?' in url:return {'total_count':1,'artifacts':[artifact]}
            if '/compare/' in url:return compare
            if '/contents/' in url:return publisher
            return run
        report=s.report_run(run_id,read);self.assertIn('**LIVE VERIFIED**',report);self.assertIn(f'control run: `{head}`',report)
        compare['files']=files+[{'filename':'worker/src/routes/events.ts','status':'modified'}];self.no_live(s.report_run(run_id,read));compare['files']=files
        publisher['sha']='f'*40;self.no_live(s.report_run(run_id,read));publisher['sha']=blob
        compare['merge_base_commit']['sha']='f'*40;self.no_live(s.report_run(run_id,read))
    def test_waiting_release_is_unverified(self):
        run={'id':456,'head_sha':SHA,'head_branch':'main','event':'push','status':'waiting','conclusion':None,'run_attempt':1,'path':'.github/workflows/pkr-existing-cloudflare-results-release.yml','repository':{'id':s.REPO_ID},'head_repository':{'id':s.REPO_ID}}
        report=s.report_run(456,lambda url:run);self.assertIn('Waiting',report);self.assertIn('**UNVERIFIED**',report);self.no_live(report)

    def test_cli_writes_fixed_outputs_only(self):
        with tempfile.TemporaryDirectory() as d:
            evidence = Path(d)/"proof.json"
            output = Path(d)/"output"
            summary = Path(d)/"summary"
            evidence.write_text(json.dumps(proof(unrelated="secret\nverification=verified")))
            env = {**os.environ, "GITHUB_SHA": SHA, "GITHUB_OUTPUT": str(output), "PKR_PUBLISH_STEP": "success"}
            subprocess.run([sys.executable, str(PATH), "proof", "--kind", "code-only", "--target", "production", "--file", str(evidence)], env=env, check=True)
            self.assertEqual(output.read_text(), "publication=published\nverification=verified\nentered=true\n")
            env.update(GITHUB_STEP_SUMMARY=str(summary), PKR_TARGET="production", PKR_BUILD="success", PKR_TEST="success", PKR_GATE="success", PKR_PUBLISH_JOB="success", PKR_PUBLICATION="published", PKR_VERIFICATION="verified", PKR_ENTERED="true")
            subprocess.run([sys.executable, str(PATH), "summary", "--kind", "code-only"], env=env, check=True, capture_output=True)
            self.assertIn("**LIVE VERIFIED**", summary.read_text())
            self.assertNotIn("secret", summary.read_text())


if __name__ == "__main__":
    unittest.main(verbosity=2)
