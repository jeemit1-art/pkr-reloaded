#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location("release",ROOT/"frontend/scripts/update-branded-stage-invitations.py")
r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
class Guard(unittest.TestCase):
    def request(self):
        q=json.loads((ROOT/".github/pkr-branded-frontend-update.json").read_text())
        q.update(operation=r.OPERATION,base_sha="a"*40,allow_api_publish=True,allow_database_migration=True,
                 activate_invitations=True,migration_sha256=r.migration_digest())
        return q
    def test_reviewed_exact_request(self):
        q=self.request();self.assertEqual(r.validate_request(q,"a"*40,r.migration_digest()),q)
    def test_refuses_unreviewed_operation(self):
        for key,value in (("allow_production",True),("allow_billing",True),("allow_domain_changes",True),
                          ("allow_api_publish",False),("allow_database_migration",False),("activate_invitations",False),
                          ("migration_sha256","0"*64),("base_sha","b"*40),("target","pkr-reloaded-worker"),
                          ("requires_environment_review",False)):
            with self.subTest(key=key):
                q=self.request();q[key]=value
                with self.assertRaises((RuntimeError,AssertionError)):r.validate_request(q,"a"*40,r.migration_digest())
    def test_disables_when_existing_rsvp_not_ready(self):
        for before in ({},{"PKR_RSVP_V2":"0"},{"PKR_RSVP_V2":"1","PKR_INVITATIONS_V1":"1"}):
            with self.assertRaises((RuntimeError,AssertionError)):r.worker_config("a"*40,before)
if __name__=="__main__":unittest.main()
