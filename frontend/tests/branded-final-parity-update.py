#!/usr/bin/env python3
"""Offline tests of exact no-migration staging release, without credentials."""
import importlib.util
import json
from pathlib import Path
import tomllib
import unittest
ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("final_parity_publisher",ROOT/"frontend/scripts/update-branded-stage-final-parity.py")
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
a,b,t="a"*40,"b"*40,"c"*40

def request():
    q=json.loads((ROOT/".github/pkr-branded-frontend-update.json").read_text())
    q.update(operation=p.OPERATION,base_sha=a,allow_api_publish=True,allow_database_migration=False)
    q["previous_api"]["sha"]=q["previous_frontend"]["sha"]
    return q

class FinalParityRelease(unittest.TestCase):
    def test_request_scope(self):
        q=request();self.assertEqual(p.validate_request(q,a),q)
        for key,value in (("allow_production",True),("allow_billing",True),("allow_domain_changes",True),
                          ("allow_api_publish",False),("allow_database_migration",True),
                          ("base_sha",b),("requires_environment_review",False),("target","pkr-reloaded-worker")):
            with self.subTest(key=key),self.assertRaises((RuntimeError,ValueError,TypeError)):p.validate_request({**q,key:value},a)
    def fake_context(self,changes=None,env_change=None,event_change=None):
        env={"CI":"true","GITHUB_REPOSITORY":p.pub.REPO,"GITHUB_REF":p.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":p.pub.REPO+"/"+p.WORKFLOW+"@"+p.pub.REF,
             "GITHUB_SHA":b,"GITHUB_EVENT_PATH":"fixture"}
        env.update(env_change or {})
        event={"before":a,"after":b,"ref":p.pub.REF,"repository":{"id":p.pub.REPO_ID,"full_name":p.pub.REPO},
               "forced":False,"created":False,"deleted":False}
        event.update(event_change or {})
        def git(*args):
            if args==("rev-parse","HEAD"):return b
            if args==("rev-parse","HEAD^"):return a
            if args==("rev-parse","HEAD^{tree}"):return t
            if args[0]=="status":return ""
            if args==("diff","--name-only",a,b):return p.FILE
            if args[:2]==("diff","--name-only"):return "\n".join(sorted(p.API_PATHS if changes is None else changes))
            raise AssertionError(args)
        return p.context(env,git,lambda path:event if path=="fixture" else request())
    def test_protected_context(self):
        self.assertEqual(self.fake_context()[0],{"sha":b,"tree":t})
        for changes in (p.API_PATHS|{"worker/src/routes/hands.ts"},p.API_PATHS-{"worker/src/host-feature-release.ts"},p.API_PATHS|{"worker/migrations/extra.sql"}):
            with self.assertRaises((RuntimeError,ValueError)):self.fake_context(changes=changes)
        for e in ({"GITHUB_REF":"refs/heads/main"},{"GITHUB_REF_PROTECTED":"false"},{"GITHUB_EVENT_NAME":"workflow_dispatch"}):
            with self.assertRaises((RuntimeError,ValueError)):self.fake_context(env_change=e)
        with self.assertRaises((RuntimeError,ValueError)):self.fake_context(event_change={"forced":True})
    def test_review_controls_scope(self):
        q=request();q.update(operation=p.CONTROLS_OPERATION)
        for key in ("previous_api","previous_frontend"):q[key]["sha"]=p.CONTROLS_BASE
        self.assertEqual(p.validate_request(q,a),q)
        p.verify_source_scope(q,set(),p.CONTROLS_PATHS)
        for changes,all_changes in (({"worker/src/routes/hands.ts"},p.CONTROLS_PATHS),(set(),p.CONTROLS_PATHS|{"frontend-clean/app/workspace.tsx"}),(set(),p.CONTROLS_PATHS-{"worker/scripts/check-launch-readiness.py"})):
            with self.assertRaises((RuntimeError,ValueError)):p.verify_source_scope(q,changes,all_changes)
        q["previous_api"]["sha"]=q["previous_frontend"]["sha"]=b
        with self.assertRaises((RuntimeError,ValueError)):p.validate_request(q,a)
    def test_schema_read_only_and_required_objects(self):
        rows=[{"name":k,"type":v,"sql":"fixture"} for k,v in p.SCHEMA_OBJECTS.items()]
        calls=[]
        self.assertEqual(len(p.schema_inventory(lambda sql:calls.append(sql) or rows)),len(rows))
        self.assertEqual(calls,["SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name"])
        with self.assertRaises((RuntimeError,ValueError)):p.schema_inventory(lambda sql:rows[:-1])
    def test_host_capabilities_exact_and_hold(self):
        data={"ok":True,"environment":"staging","release_commit":b,"staging_commit":b,"features":{"new_paid_checkout_configured":False},"host_features":{"version":1,"custom_tournament":True,"coordination":True,"advanced_tournament":True,"invitations":True}}
        reads=[]
        p.verify_capabilities(b,lambda k:(reads.append(k) or data,{}))
        self.assertEqual(reads,["api-health","branded-api-health"])
        old=p.time.sleep;p.time.sleep=lambda _:None
        try:
            with self.assertRaises((RuntimeError,ValueError)):p.verify_capabilities(b,lambda k:({**data,"host_features":{}},{}))
            with self.assertRaises((RuntimeError,ValueError)):p.verify_capabilities(b,lambda k:({**data,"environment":"production"},{}))
        finally:p.time.sleep=old
    def test_preserves_all_staging_flags(self):
        raw=(ROOT/"worker/wrangler.staging.toml").read_text()
        existing=tomllib.loads(p.backend.validate_config(raw,a,p.backend.BRANDED_FRONTEND,branded=True))["vars"]
        existing.update(PKR_INVITATIONS_V1="1",PKR_RSVP_V2="1",PKR_CLUB_EXTRAS_V1="1",PKR_CLUB_COORDINATION_V1="1",PKR_TOURNAMENT_ADVANCED_V1="1")
        generated,expected=p.worker_config(b,existing)
        self.assertEqual(expected,{**existing,"PKR_RELEASE_COMMIT":b})
        self.assertEqual(tomllib.loads(generated)["vars"]["PKR_CLUB_COORDINATION_V1"],"1")
        self.assertEqual(tomllib.loads(generated)["vars"]["PKR_TOURNAMENT_ADVANCED_V1"],"1")
        with self.assertRaises((RuntimeError,ValueError)):p.worker_config(b,{**existing,"PKR_HOST_FEATURES_APPROVED_COMMIT":b})
        for k,v in [(k,"0") for k in p.REQUIRED_FLAGS]+[("PKR_ENV","production"),("PKR_STRIPE_NEW_CHECKOUT_V1","1")]:
            with self.assertRaises((RuntimeError,ValueError)):p.worker_config(b,{**existing,k:v})

if __name__=="__main__":unittest.main()
