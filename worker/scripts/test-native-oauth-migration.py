#!/usr/bin/env python3
"""No remote database access. Check exact identity preservation and atomic code claim."""
import sqlite3
from pathlib import Path

root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
db.executescript((root/'staging.schema.sql').read_text())
migration=(root/'migrations/20261213_native_oauth.sql').read_text()
db.executescript(migration)
db.executescript(migration)
db.execute("INSERT INTO users(id,google_sub,email,name) VALUES('host','111','fixture@example.test','Host')")
db.execute("INSERT INTO users(id,google_sub,email,name) VALUES('member','approval:original','','Original Member')")
db.execute("INSERT INTO events(id,name,host_id) VALUES('room','Fixture room','host')")
db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('room','member','member')")
db.execute("INSERT INTO pkr_native_oauth_codes(code_hash,origin,challenge,client_state,user_id,google_sub,google_email,link_expected_sub,expires_at) VALUES('digest','app.mypkr.mobile.staging://oauth/complete','challenge','state','member','222','fictional@example.test','approval:original',unixepoch()+120)")
claim="UPDATE pkr_native_oauth_codes SET consumed_at=unixepoch() WHERE code_hash=? AND origin=? AND challenge=? AND client_state=? AND expires_at>unixepoch() AND consumed_at IS NULL RETURNING user_id,google_sub,google_email,link_expected_sub"
assert db.execute(claim,('digest','app.mypkr.mobile://oauth/complete','challenge','state')).fetchone() is None
assert db.execute(claim,('digest','app.mypkr.mobile.staging://oauth/complete','wrong','state')).fetchone() is None
assert db.execute(claim,('digest','app.mypkr.mobile.staging://oauth/complete','challenge','wrong')).fetchone() is None
row=db.execute(claim,('digest','app.mypkr.mobile.staging://oauth/complete','challenge','state')).fetchone()
assert row==('member','222','fictional@example.test','approval:original')
assert db.execute(claim,('digest','app.mypkr.mobile.staging://oauth/complete','challenge','state')).fetchone() is None
update="UPDATE users SET google_sub=?,email=? WHERE id=? AND google_sub=? AND google_sub LIKE 'approval:%' AND EXISTS (SELECT 1 FROM event_members WHERE user_id=?) AND NOT EXISTS (SELECT 1 FROM users WHERE google_sub=? AND id<>?)"
assert db.execute(update,('111','wrong@example.test','member','approval:original','member','111','member')).rowcount==0
assert db.execute(update,(row[1],row[2],row[0],row[3],row[0],row[1],row[0])).rowcount==1
assert db.execute("SELECT id,name,google_sub FROM users WHERE id='member'").fetchone()==('member','Original Member','222')
assert db.execute("SELECT user_id,role FROM event_members WHERE event_id='room'").fetchone()==('member','member')
assert db.execute("SELECT COUNT(*) FROM users").fetchone()==(2,)
assert db.execute(update,('333','different@example.test','member','approval:original','member','333','member')).rowcount==0
print('Native OAuth: idempotent schema, exact origin/challenge/state, single use, collision refusal and original member ID verified in memory.')
