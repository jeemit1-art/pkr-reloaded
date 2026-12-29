#!/usr/bin/env python3
"""Disposable SQL rehearsal; preserves all existing records and tests append-only boundaries."""
import sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(':memory:')
db.execute("PRAGMA foreign_keys=ON")
db.executescript((root/'staging.schema.sql').read_text())
db.execute("INSERT INTO users(id,google_sub,email,name) VALUES('u','u','u@example.invalid','Synthetic')")
db.execute("INSERT INTO events(id,name,host_id) VALUES('e','Fixture','u')")
db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('e','u','host')")
db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES('g','e',2000000000)")
db.execute("INSERT INTO events(id,name,host_id) VALUES('other','Other fixture','u')")
baseline={name:db.execute('SELECT * FROM "'+name+'"').fetchall() for name, in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
sql=(root/'migrations/20261229_tournament_advanced.sql').read_text()
for _ in range(2):db.executescript(sql)
assert all(db.execute('SELECT * FROM "'+name+'"').fetchall()==rows for name,rows in baseline.items())
db.execute("INSERT INTO pkr_tournament_advanced_snapshots(game_id,event_id,revision,snapshot_json,action_kind,actor_id) VALUES('g','e',1,'{}','settings','u')")
try:
 db.execute("UPDATE pkr_tournament_advanced_snapshots SET snapshot_json='[]' WHERE game_id='g'")
 raise AssertionError('Snapshot rewrite accepted')
except sqlite3.IntegrityError: pass
assert db.execute("INSERT OR IGNORE INTO pkr_tournament_advanced_snapshots(game_id,event_id,revision,snapshot_json,action_kind,actor_id) VALUES('g','e',1,'[]','enrolment','u')").rowcount==0
try:
 db.execute("INSERT INTO pkr_tournament_action_clock(game_id,event_id,revision,player_id,deadline_ms) VALUES('g','e',1,'a',NULL)")
 raise AssertionError('Invalid timer accepted')
except sqlite3.IntegrityError: pass
db.execute("INSERT INTO pkr_tournament_action_clock(game_id,event_id,revision,player_id,deadline_ms) VALUES('g','e',1,'a',123456)")
try:
 db.execute("INSERT INTO pkr_tournament_advanced_snapshots(game_id,event_id,revision,snapshot_json,action_kind,actor_id) VALUES('g','other',2,'{}','enrolment','u')")
 raise AssertionError('Cross-club snapshot accepted')
except sqlite3.IntegrityError: pass
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert all(db.execute('SELECT * FROM "'+name+'"').fetchall()==rows for name,rows in baseline.items())
print('PASS additive advanced tournament migration, unchanged original records, duplicate revision rejection and timer constraints')
