#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import json
import unittest
from copy import deepcopy
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("update",root/"frontend/scripts/update-branded-stage-frontend.py")
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
q=json.loads((root/u.FILE).read_text())
class Tests(unittest.TestCase):
    def test_request(self):
        u.validate_request(q,q["base_sha"])
        for k in ("allow_production","allow_api_publish","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):u.validate_request({**q,k:True},q["base_sha"])
        with self.assertRaises(ValueError):u.validate_request({**q,"target":u.m.LEGACY},q["base_sha"])
    def test_inventory(self):
        m=u.m
        versions={m.TARGET:m.baseline_ids(q["previous_frontend"]),m.API:m.baseline_ids(q["previous_api"]),
                  m.LEGACY:m.baseline_ids(q["legacy_frontend"]),u.PROD:q["production"]}
        domains=[{"hostname":h,**v,"enabled":True} for h,v in q["domains"].items()]
        def read(method,path):
            self.assertEqual(method,"GET")
            if path==m.ZPATH:return {"result":{"id":m.ZONE,"name":"mypkr.app","status":"active","account":{"id":u.pub.ACCOUNT}}}
            if path==m.ZPATH+"/workers/routes":return {"result":[]}
            if path==m.DPATH:return {"result":domains}
            for name,row in versions.items():
                if path==m.SCRIPTS+"/"+name+"/deployments":return {"result":{"deployments":[{"id":row["deploymentId"],"versions":[{"version_id":row["versionId"],"percentage":100}]}]}}
                if path==m.SCRIPTS+"/"+name+"/settings":return {"result":{"bindings":[{"name":"ASSETS","type":"assets"}]}}
            raise AssertionError("Unexpected read")
        old=versions[m.TARGET].copy()
        self.assertEqual(u.inventory(q,old,read),q["domains"])
        prior=versions[m.API];versions[m.API]=q["production"]
        with self.assertRaises(ValueError):u.inventory(q,old,read)
        versions[m.API]=prior;domains[0]["service"]=m.LEGACY
        with self.assertRaises(ValueError):u.inventory(q,old,read)
    def test_proof(self):
        new="a"*40;old="b"*40;rows=[u.proof(old),u.proof(new)]
        u.verify_frontend(new,old,read=lambda kind:(rows.pop(0),{"Cache-Control":"no-store"}),sleep=lambda n:None,clock=lambda:0)
        for body in (u.proof("c"*40),{**u.proof(new),"environment":"production"}):
            with self.assertRaises(ValueError):u.verify_frontend(new,old,read=lambda kind:(body,{"Cache-Control":"no-store"}),sleep=lambda n:None,clock=lambda:0)
    def test_context_requires_frontend_only_diff(self):
        sha="a"*40;parent=q["base_sha"]
        env={"CI":"true","GITHUB_REPOSITORY":u.pub.REPO,"GITHUB_REF":u.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":u.pub.REPO+"/"+u.WORKFLOW+"@"+u.pub.REF,
             "GITHUB_SHA":sha,"GITHUB_EVENT_PATH":"event"}
        event={"before":parent,"after":sha,"ref":u.pub.REF,"forced":False,"deleted":False,"created":False,
               "repository":{"id":u.pub.REPO_ID,"full_name":u.pub.REPO}}
        def git(*args):
            if args==("rev-parse","HEAD"):return sha
            if args==("rev-parse","HEAD^"):return parent
            if args==("rev-parse","HEAD^{tree}"):return "b"*40
            if args[0]=="status":return ""
            if args==("diff","--name-only",parent,sha):return "\n".join(sorted(u.BOOTSTRAP))
            if args[0]=="diff" and "--" in args:return ""
            raise AssertionError(args)
        read=lambda p:event if p=="event" else q
        self.assertEqual(u.context(env,git,read)[0]["sha"],sha)
        def changed(*args):return "worker/src/index.ts" if "--" in args else git(*args)
        with self.assertRaises(ValueError):u.context(env,changed,read)
    def test_current_branded_api_health(self):
        sha=q["previous_api"]["sha"]
        good={"ok":True,"environment":"staging","staging_commit":sha,"release_commit":sha,
              "offline_pilot":{k:True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")},
              "features":{"new_paid_checkout_configured":False}}
        def read(kind):
            self.assertEqual(kind,"branded-api-health")
            return good,{}
        u.branded_health(sha,read)
        for patch in ({"release_commit":"f"*40},{"environment":"production"},{"offline_pilot":{}},{"features":{"new_paid_checkout_configured":True}}):
            with self.assertRaises(ValueError):u.branded_health(sha,lambda kind:({**good,**patch},{}))
    def test_branded_probe_checks_active_invitations_without_credentials(self):
        calls=[]
        u.verify_branded_api(q["previous_api"]["sha"],lambda command,cwd,**kw:calls.append((command,cwd,kw)))
        self.assertEqual(len(calls),1)
        command,cwd,kw=calls[0]
        self.assertEqual(command[:2],["node","-e"])
        self.assertEqual(command[-1],q["previous_api"]["sha"])
        self.assertIn("origin:'https://staging.mypkr.app',apiOrigin:'https://api-staging.mypkr.app'",command[2])
        self.assertIn("assert.equal(b.enabled,true)",command[2])
        self.assertIn("assert.equal(anon.status,401)",command[2])
        self.assertEqual(kw,{"timeout":180})
    def test_exact_pair_repair_scope(self):
        self.assertEqual(u.BRANDED_PAIR_REPAIR,{u.FILE,u.WORKFLOW,"frontend/scripts/update-branded-stage-frontend.py","frontend/tests/branded-frontend-update.py","docs/PKR_BRANDED_FRONTEND_UPDATE.md"})
        self.assertNotIn("worker/src/index.ts",u.BRANDED_PAIR_REPAIR)
if __name__=="__main__":unittest.main()
