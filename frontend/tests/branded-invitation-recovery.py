#!/usr/bin/env python3
import importlib.util,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location("recovery",ROOT/"frontend/scripts/resume-branded-stage-invitations.py")
r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
class Recovery(unittest.TestCase):
    def request(self):return json.loads((ROOT/r.REQUEST).read_text())
    def test_scope(self):
        q=self.request();self.assertEqual(r.validate(q),q)
        for k in ("allow_production","allow_api_publish","allow_database_migration","allow_billing","allow_domain_changes"):
            with self.subTest(k=k),self.assertRaises(ValueError):r.validate({**q,k:True})
    def test_preservation_evidence(self):
        q=self.request();old=r.original_request();i={"sha":r.SOURCE,"tree":q["tree"],"run":q["build_run"],"artifact":q["build_artifact"]}
        e={**i,"digest":q["build_digest"],"state":"api_publish_requested","target":r.m.TARGET,"productionUnchanged":True,"legacyFrontendUnchanged":True,"invitationPolicyEnabled":False,"hostedRuntimeAccepted":False,"paidCheckoutEnabled":False,"recoveryBookmark":"synthetic",**{k:old[k] for k in ("previous_frontend","previous_api","legacy_frontend","production","domains","migration_sha256")}}
        logs=["PKR_STAGE_CHECK "+k+" PASS" for k in ("invitation_private_restore","invitation_migration_rehearsal","invitation_migrate_disabled","invitation_post_migration_restore","invitation_api_publish")]
        r.validate_evidence(e,logs,q,old,i)
        for bad in (logs[:-1],logs+["PKR_STAGE_CHECK invitation_frontend_publish START"]):
            with self.assertRaises(ValueError):r.validate_evidence(e,bad,q,old,i)
    def test_protected_context(self):
        q=self.request();head="c"*40;files=set(r.FILES)
        env={"CI":"true","GITHUB_REPOSITORY":r.pub.REPO,"GITHUB_EVENT_NAME":"push","GITHUB_SHA":head,"GITHUB_REF":r.pub.REF,"GITHUB_REF_PROTECTED":"true","GITHUB_WORKFLOW_REF":r.pub.REPO+"/"+r.r.WORKFLOW+"@"+r.pub.REF,"GITHUB_EVENT_PATH":"event"}
        event={"before":r.SOURCE,"after":head,"ref":r.pub.REF,"repository":{"id":r.pub.REPO_ID,"full_name":r.pub.REPO},"forced":False,"created":False,"deleted":False}
        def git(*a):
            return {("rev-parse","HEAD"):head,("rev-parse","HEAD^"):r.SOURCE,("rev-parse",r.SOURCE+"^{tree}"):q["tree"],("status","--porcelain","--untracked-files=no"):"",("diff","--name-only",r.SOURCE,head):"\n".join(sorted(files))}[a]
        read=lambda path:event if path=="event" else q
        self.assertEqual(r.context(env,"publish",git,read)[0],head)
        files.add("worker/src/index.ts")
        with self.assertRaises(ValueError):r.context(env,"publish",git,read)
        files.remove("worker/src/index.ts")
        env["GITHUB_REF_PROTECTED"]="false"
        with self.assertRaises(ValueError):r.context(env,"publish",git,read)
if __name__=="__main__":unittest.main()
