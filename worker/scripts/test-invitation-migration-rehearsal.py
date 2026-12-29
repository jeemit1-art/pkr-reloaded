#!/usr/bin/env python3
import sqlite3,unittest
from invitation_migration_rehearsal import ROOT,rehearse,inventory,REPLACED,TABLES,verify_integrity
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved
class Rehearsal(unittest.TestCase):
    def fixture(self,profile):
        db=sqlite3.connect(":memory:")
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript((ROOT/"tests/fixtures"/("hosting-parity-"+profile+"-schema.sql")).read_text())
        db.execute("INSERT INTO users(id,google_sub,email,name,plan) VALUES('u','fixture','fixture@example.invalid','Fixture','lifetime')")
        db.execute("INSERT INTO events(id,name,host_id,buy_in) VALUES('e','Fixture','u',2000)")
        db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('e','u','host')")
        db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES('g','e',1234567890)")
        db.execute("INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout) VALUES('g','u','Fixture',1,2000,1900)")
        db.commit()
        return db
    def test_both_observed_schema_copies_preserve_every_original_row(self):
        for profile in ("staging","production"):
            with self.subTest(profile=profile):
                db=self.fixture(profile)
                try:
                    cols=original_columns(db);snapshot=private_record_snapshot(db,cols)
                    expected=rehearse(db)
                    self.assertTrue(TABLES<=set(expected));self.assertIn(REPLACED,expected)
                    require_records_preserved(db,cols,snapshot);verify_integrity(db)
                    self.assertEqual(db.execute("SELECT enabled FROM pkr_invitation_policy").fetchone(),(0,))
                    with self.assertRaises(RuntimeError):rehearse(db)
                finally:db.close()
    def test_missing_original_guard_refuses(self):
        db=self.fixture("staging")
        try:
            db.execute("DROP TRIGGER "+REPLACED)
            with self.assertRaisesRegex(RuntimeError,"original RSVP"):rehearse(db)
            self.assertNotIn("pkr_invitation_policy",inventory(db))
        finally:db.close()
if __name__=="__main__":unittest.main()
