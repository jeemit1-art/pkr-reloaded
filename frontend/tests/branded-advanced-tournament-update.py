#!/usr/bin/env python3
"""Offline tests for the new exact staging release, without provider credentials."""
import copy
import importlib.util
import json
from pathlib import Path
import sqlite3
import tomllib
import unittest

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("advanced_tournament_publisher",ROOT/"frontend/scripts/update-branded-stage-advanced-tournament.py")
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
a,b,t="a"*40,"b"*40,"c"*40

def request():
    q=json.loads((ROOT/".github/pkr-branded-frontend-update.json").read_text())
    q.update(operation=p.OPERATION,base_sha=a,allow_api_publish=True,allow_database_migration=True,
             activate_advanced_tournament=True,migration_sha256=p.digest())
    return q

class AdvancedTournamentRelease(unittest.TestCase):
    def test_request_requires_exact_scope(self):
        q=request();self.assertEqual(p.validate_request(q,a,p.digest()),q)
        for key,value in (("allow_production",True),("allow_billing",True),("allow_domain_changes",True),
                          ("allow_api_publish",False),("allow_database_migration",False),("activate_advanced_tournament",False),
                          ("migration_sha256","0"*64),("base_sha",b),("requires_environment_review",False),("target","pkr-reloaded-worker")):
            with self.subTest(key=key),self.assertRaises((RuntimeError,ValueError,TypeError)):
                p.validate_request({**q,key:value},a,p.digest())
    def fake_context(self,changes=None,env_change=None,event_change=None,request_change=None):
        env={"CI":"true","GITHUB_REPOSITORY":p.pub.REPO,"GITHUB_REF":p.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":p.pub.REPO+"/"+p.WORKFLOW+"@"+p.pub.REF,
             "GITHUB_SHA":b,"GITHUB_EVENT_PATH":"fixture"}
        env.update(env_change or {})
        event={"before":a,"after":b,"ref":p.pub.REF,"repository":{"id":p.pub.REPO_ID,"full_name":p.pub.REPO},
               "forced":False,"created":False,"deleted":False}
        event.update(event_change or {})
        q={**request(),**(request_change or {})}
        def git(*args):
            if args==("rev-parse","HEAD"):return b
            if args==("rev-parse","HEAD^"):return a
            if args==("rev-parse","HEAD^{tree}"):return t
            if args[0]=="status":return ""
            if args==("diff","--name-only",a,b):return p.FILE
            if args[:2]==("diff","--name-only"):return "\n".join(sorted(p.API_PATHS if changes is None else changes))
            raise AssertionError(args)
        return p.context(env,git,lambda path:event if path=="fixture" else q)
    def test_protected_context_and_scope(self):
        self.assertEqual(self.fake_context()[0],{"sha":b,"tree":t})
        for changes in (p.API_PATHS|{"worker/src/routes/games.ts"},p.API_PATHS-{p.MIGRATION_PATH},p.API_PATHS|{"worker/wrangler.toml"}):
            with self.assertRaises((RuntimeError,ValueError)):self.fake_context(changes=changes)
        for e in ({"GITHUB_REF":"refs/heads/main"},{"GITHUB_REF_PROTECTED":"false"},{"GITHUB_EVENT_NAME":"workflow_dispatch"}):
            with self.assertRaises((RuntimeError,ValueError)):self.fake_context(env_change=e)
        with self.assertRaises((RuntimeError,ValueError)):self.fake_context(event_change={"forced":True})
    def test_disposable_restore_and_repeatable_migration(self):
        db=sqlite3.connect(":memory:");db.execute("PRAGMA foreign_keys=ON")
        db.executescript((ROOT/"worker/staging.schema.sql").read_text())
        db.execute("INSERT INTO users(id,google_sub,email,name) VALUES('u','u','u@example.invalid','Synthetic')")
        db.execute("INSERT INTO events(id,name,host_id) VALUES('e','Fixture','u')")
        db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('e','u','host')")
        db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES('g','e',2000000000)")
        db.executescript((ROOT/"worker/migrations/20261229_club_coordination.sql").read_text())
        db.execute("INSERT INTO pkr_club_announcements(id,event_id,title,message,created_by) VALUES('a','e','Synthetic notice','Preserve fixture','u')")
        expected,columns,records=p.rehearse(db)
        p.verify_post_migration(db,expected,columns,records)
        with self.assertRaisesRegex(ValueError,"Advanced tournament migration already present"):p.rehearse(db)
        db.execute("UPDATE events SET name='Changed' WHERE id='e'")
        with self.assertRaisesRegex(RuntimeError,"Private restore rehearsal changed original records: events"):p.verify_post_migration(db,expected,columns,records)
        db.close()
    def test_config_preserves_current_flags(self):
        raw=(ROOT/"worker/wrangler.staging.toml").read_text()
        existing=tomllib.loads(p.backend.validate_config(raw,a,p.backend.BRANDED_FRONTEND,branded=True))["vars"]
        existing.update(PKR_INVITATIONS_V1="1",PKR_RSVP_V2="1",PKR_CLUB_EXTRAS_V1="1",PKR_CLUB_COORDINATION_V1="1")
        generated,expected=p.worker_config(b,existing)
        parsed=tomllib.loads(generated)
        self.assertEqual(parsed["vars"][p.FLAG],"1")
        self.assertEqual(parsed["vars"]["PKR_CLUB_COORDINATION_V1"],"1")
        self.assertEqual(parsed["vars"]["PKR_INVITATIONS_V1"],"1")
        self.assertEqual(parsed["vars"]["PKR_RSVP_V2"],"1")
        self.assertEqual(expected,{**existing,"PKR_RELEASE_COMMIT":b,p.FLAG:"1"})
        for k,v in ((p.FLAG,"1"),("PKR_INVITATIONS_V1","0"),("PKR_RSVP_V2","0"),("PKR_CLUB_COORDINATION_V1","0"),("PKR_TOURNAMENT_LATE_POLICY_V1","0"),("PKR_FINANCIAL_ACTOR_AUDIT","0"),("PKR_ENV","production"),("PKR_STRIPE_NEW_CHECKOUT_V1","1")):
            with self.assertRaises((RuntimeError,ValueError)):p.worker_config(b,{**existing,k:v})

if __name__=="__main__":unittest.main()
