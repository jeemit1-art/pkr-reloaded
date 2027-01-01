#!/usr/bin/env python3
"""Offline tests: fictional rows and reviewed production metadata only."""
import sqlite3, unittest
from production_extension_schema import contract,rehearse,verify_restored,MIGRATIONS,FIXTURE,sql
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved
class ExtensionTests(unittest.TestCase):
    def setup_db(self):
        db=sqlite3.connect(":memory:");db.execute("PRAGMA foreign_keys=ON");db.executescript(FIXTURE.read_text())
        db.execute("INSERT INTO users(id,google_sub,email,name,plan) VALUES('u','synthetic','u@example.invalid','Synthetic','lifetime')")
        db.execute("INSERT INTO events(id,name,host_id,buy_in) VALUES('e','Synthetic','u',2000)")
        db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('e','u','host')")
        db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES('g','e',1234567890)")
        db.execute("INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout) VALUES('g','u','Synthetic',1,2000,1900)")
        return db
    def test_exact_additive_and_existing_rows(self):
        with self.setup_db() as db:
            before=original_columns(db);rows=private_record_snapshot(db,before)
            plan=rehearse(db,False);self.assertEqual(plan["missing"],MIGRATIONS)
            require_records_preserved(db,before,rows)
            self.assertEqual(db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall(),[(1,0)])
            db.execute("UPDATE pkr_invitation_policy SET enabled=1 WHERE id=1")
            plan2=rehearse(db,False);self.assertEqual(plan2["missing"],())
            self.assertEqual(db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall(),[(1,1)])
            self.assertEqual(db.execute("SELECT plan FROM users WHERE id='u'").fetchone(),("lifetime",))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM pkr_approved_devices").fetchone(),(0,))
            self.assertEqual(db.execute("SELECT id,enabled FROM pkr_member_audit_policy").fetchall(),[(1,0)])
            self.assertEqual(db.execute("SELECT COUNT(*) FROM pkr_member_audit_events").fetchone(),(0,))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM pkr_member_audit_context").fetchone(),(0,))
            for table in ("pkr_notification_delivery_daily","pkr_reminder_dispatch","pkr_payment_event_details","pkr_payment_reminder_observations"):
                self.assertEqual(db.execute("SELECT COUNT(*) FROM "+table).fetchone(),(0,))
    def test_previously_applied_batches_are_preserved(self):
        with self.setup_db() as db:
            for name in MIGRATIONS[:-1]:
                db.executescript(sql(name))
            db.execute("INSERT INTO pkr_notification_delivery_daily(event_id,day_utc,channel,attempted,accepted,failed,suppressed) VALUES('e','2027-01-01','web',2,1,1,0)")
            db.execute("UPDATE pkr_member_audit_policy SET enabled=1 WHERE id=1")
            cols=original_columns(db);before=private_record_snapshot(db,cols)
            plan=rehearse(db,False)
            self.assertEqual(plan["missing"],(MIGRATIONS[-1],))
            require_records_preserved(db,cols,before)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM pkr_approved_devices").fetchone(),(0,))
    def test_partial_membership_schema_is_refused(self):
        with self.setup_db() as db:
            for name in MIGRATIONS:
                db.executescript(sql(name))
            db.execute("DROP TRIGGER pkr_member_audit_insert")
            with self.assertRaisesRegex(RuntimeError,"Partial or modified"):rehearse(db,False)
    def test_partial_device_registry_is_refused(self):
        with self.setup_db() as db:
            for name in MIGRATIONS:
                db.executescript(sql(name))
            db.execute("DROP INDEX idx_pkr_approved_devices_owner")
            with self.assertRaisesRegex(RuntimeError,"Partial or modified"):rehearse(db,False)
    def test_partial_rejected(self):
        with self.setup_db() as db:
            db.executescript(sql(MIGRATIONS[0]));db.execute("DROP TRIGGER pkr_invite_scope_insert")
            with self.assertRaises(RuntimeError):rehearse(db,False)
    def test_changed_definition_rejected(self):
        with self.setup_db() as db:
            db.executescript(sql(MIGRATIONS[0]));db.executescript(sql(MIGRATIONS[1]))
            db.execute("DROP INDEX idx_pkr_announcement_active")
            db.execute("CREATE INDEX idx_pkr_announcement_active ON pkr_club_announcements(event_id)")
            with self.assertRaises(RuntimeError):rehearse(db,False)
    def test_approved_original_trigger_only(self):
        with self.setup_db() as db:
            db.execute("DROP TRIGGER trg_phone_rsvp_link_valid")
            with self.assertRaises(RuntimeError):rehearse(db,False)
if __name__=="__main__":unittest.main()
