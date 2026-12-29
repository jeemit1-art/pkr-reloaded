#!/usr/bin/env python3
import sqlite3,unittest
from production_host_feature_release import release_vars,verify_bindings,policy_snapshot,verify_policy_activation,FLAGS,APPROVAL
class Review(unittest.TestCase):
    def test_exact_approval(self):
        c="a"*40;self.assertEqual(release_vars(c,{"PKR_PRODUCTION_HOST_FEATURES_APPROVED_SHA":c}),{APPROVAL:c,**{f:"1" for f in FLAGS}})
        for bad in ({},{"PKR_PRODUCTION_HOST_FEATURES_APPROVED_SHA":"b"*40}):
            with self.assertRaises(RuntimeError):release_vars(c,bad)
    def test_preserve_secret_bindings(self):
        rows=[{"name":"PKR_CONTACT_KEY","type":"secret_text"},{"name":"PKR_RSVP_V2","type":"secret_text"}]
        verify_bindings(rows)
        for bad in (rows[:1],rows+[{"name":FLAGS[0],"type":"secret_text"}],rows+[rows[0]]):
            with self.assertRaises(RuntimeError):verify_bindings(bad)
    def test_policy_only(self):
        db=sqlite3.connect(":memory:");db.executescript("CREATE TABLE pkr_invitation_policy(id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL); INSERT INTO pkr_invitation_policy VALUES(1,0); CREATE TABLE synthetic(id INTEGER PRIMARY KEY,amount INTEGER); INSERT INTO synthetic VALUES(1,1234);")
        before=policy_snapshot(db)
        with self.assertRaises(RuntimeError):verify_policy_activation(db,before)
        db.execute("UPDATE pkr_invitation_policy SET enabled=1 WHERE id=1");verify_policy_activation(db,before)
        db.execute("UPDATE synthetic SET amount=9999")
        with self.assertRaises(RuntimeError):verify_policy_activation(db,before)
if __name__=="__main__":unittest.main()
