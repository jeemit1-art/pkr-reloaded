#!/usr/bin/env python3
"""Rehearse mobile migration and the exact reviewed close SQL; no remote access."""
import json
import sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(":memory:")
db.executescript((root/"staging.schema.sql").read_text())
for name in ("20261024_staging_integrity.sql","20261025_staging_rsvp_board.sql","20261031_rsvp_custom_choice.sql","20261025_staging_phone_members.sql","20261026_push_rooms.sql","20261029_room_player_profiles.sql","20261126_club_planning.sql","20261126_club_extras.sql","20261129_notification_centre.sql","20261129_host_planning_sync.sql","20261130_financial_actor_audit.sql","20261130_reviewed_history.sql","20261211_mobile_release.sql"):
 db.executescript((root/"migrations"/name).read_text())
db.executescript((root/"migrations/20261211_mobile_release.sql").read_text())
db.execute("INSERT INTO pkr_account_deletion_requests(id,user_id,status) VALUES('one','fixture','requested')")
try:
 db.execute("INSERT INTO pkr_account_deletion_requests(id,user_id,status) VALUES('two','fixture','requested')")
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Duplicate open deletion request accepted")
assert db.execute("SELECT COUNT(*) FROM pkr_account_deletion_requests").fetchone()[0]==1
assert db.execute("SELECT COUNT(*) FROM pkr_room_merge_cutover").fetchone()[0]==0
source=(root/"src/routes/games.ts").read_text()
needle="INSERT INTO settlements(id,game_id,idempotency_key,payload_json)\n    VALUES(?,?,CASE WHEN"
guard=source.split(needle,1)
assert len(guard)==2
sql=needle+guard[1].split("\x60).bind",1)[0]
params=("settlement","missing","missing","missing","missing","missing","missing","missing","missing","missing",2,json.dumps([]),"missing","native-close-fixture000000","{}")
assert sql.count("?")==len(params)
try:
 db.execute(sql,params)
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Missing active reviewed game allowed settlement")
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
print("PASS: mobile schema, request uniqueness, unactivated alias store, and reviewed settlement guard (in-memory).")
