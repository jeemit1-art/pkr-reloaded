#!/usr/bin/env python3
from pathlib import Path
import sqlite3
import unittest
from hosting_parity_guard import (FIXTURE,check_stage_schema,original_columns,private_record_snapshot,require_records_preserved)
class Guard(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(":memory:")
        self.db.row_factory=sqlite3.Row
        self.db.executescript(FIXTURE.read_text())
    def tearDown(self):self.db.close()
    def read(self,sql):
        return [{"results":[dict(r) for r in self.db.execute(part)]} for part in sql.split(";") if part]
    def test_real_schema_and_missing_column(self):
        self.assertGreater(check_stage_schema(self.read)[0],150)
        self.db.execute("ALTER TABLE game_rsvp_guests DROP COLUMN choice_value")
        with self.assertRaisesRegex(RuntimeError,"choice_value"):check_stage_schema(self.read)
    def test_missing_profile_table(self):
        self.db.execute("DROP TABLE room_player_profiles")
        with self.assertRaisesRegex(RuntimeError,"room_player_profiles"):check_stage_schema(self.read)
    def test_missing_trigger(self):
        self.db.execute("DROP TRIGGER trg_pkr_player_revision_delete")
        with self.assertRaisesRegex(RuntimeError,"trg_pkr_player_revision_delete"):check_stage_schema(self.read)
    def test_preserve_exact_existing_record_not_just_count(self):
        self.db.execute("INSERT INTO users(id,google_sub,email,name,plan) VALUES('u','synthetic','u@example.invalid','Synthetic','lifetime')")
        cols=original_columns(self.db)
        before=private_record_snapshot(self.db,cols)
        self.db.execute("ALTER TABLE users ADD COLUMN optional TEXT")
        require_records_preserved(self.db,cols,before)
        self.db.execute("UPDATE users SET plan='trial' WHERE id='u'")
        with self.assertRaisesRegex(RuntimeError,"users"):require_records_preserved(self.db,cols,before)
    def test_preserve_blobs_null_and_duplicate_rows(self):
        db=sqlite3.connect(":memory:")
        db.execute("CREATE TABLE demo(value)")
        db.executemany("INSERT INTO demo VALUES(?)",[(None,),(b"test",),(b"test",),("test",),(1,),(1.0,)])
        cols=original_columns(db);before=private_record_snapshot(db,cols)
        db.execute("UPDATE demo SET value='test' WHERE typeof(value)='blob' AND rowid=2")
        with self.assertRaisesRegex(RuntimeError,"demo"):require_records_preserved(db,cols,before)
        db.close()
if __name__=="__main__":unittest.main()
