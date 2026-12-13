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
# Expand the exact shared SQL expression used by the Worker template.
receipts=(root/"src/reopen-cash.ts").read_text().split("export const receiptsSQL=\x60",1)[1].split("\x60",1)[0]
assert sql.count("${receiptsSQL}")==1
sql=sql.replace("${receiptsSQL}",receipts)
def bindings(game,roster,evidence):
 return ("settlement",game,game,game,game,game,game,evidence,game,game,game,len(roster),json.dumps(roster),game,"native-close-fixture000000","{}")
params=bindings("missing",[],"[]")
assert sql.count("?")==len(params)
try:
 db.execute(sql,params)
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Missing active reviewed game allowed settlement")
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
print("PASS: mobile schema, request uniqueness, unactivated alias store, and reviewed settlement guard (in-memory).")

db.executescript("""
 INSERT INTO users(id,name,email,google_sub) VALUES('h','Fixture','h@fixture.invalid','mock');
 INSERT INTO events(id,name,host_id,buy_in) VALUES('room','Fixture','h',1000);
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('g','room',123,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('g','a','A',1,1,1000,0),('g','b','B',2,1,1000,2000);
 INSERT INTO paid_carryover(game_id,from_user,to_user,amount,paid_at) VALUES('g','a','b',1000,123);
""")
db.row_factory=sqlite3.Row
roster=[dict(row) for row in db.execute("SELECT * FROM game_players WHERE game_id='g'")]
evidence=db.execute(receipts,("g",)).fetchone()[0]
assert json.loads(evidence)[0]["paid_at"]==123
db.execute("UPDATE paid_carryover SET paid_at=456 WHERE game_id='g'")
try:
 db.execute(sql,bindings("g",roster,evidence))
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Changed receipt allowed stale settlement")
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
current=db.execute(receipts,("g",)).fetchone()[0]
db.execute(sql,bindings("g",roster,current))
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==1
print("PASS: changed payment evidence rejects a stale close and a fresh review succeeds.")

# Exercise the exact atomic offline cash update on a fresh active cash game.
offline_sql=(root/"src/offline-cash.ts").read_text().split("export const offlineSeatSQL=\x60",1)[1].split("\x60",1)[0]
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('offline','room',456,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('offline','a','A',1,1,1000,NULL);
""")
revision=db.execute("SELECT revision FROM game_player_revisions WHERE game_id='offline' AND user_id='a'").fetchone()[0]
def offline_bindings(rev, seat=1, game="offline"):
 return (3,3000,2500,game,"a",seat,1,1000,None,game,game,"a",rev,game,game,game,game,game)
assert offline_sql.count("?")==len(offline_bindings(revision))
assert db.execute(offline_sql,offline_bindings(revision,2)).rowcount==0
assert db.execute(offline_sql,offline_bindings(revision-1)).rowcount==0
db.execute("INSERT INTO paid_carryover(game_id,from_user,to_user,amount,paid_at) VALUES('offline','a','b',1000,123)")
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==0
db.execute("DELETE FROM paid_carryover WHERE game_id='offline'")
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==1
assert tuple(db.execute("SELECT buy_ins,buy_in_total,cashout FROM game_players WHERE game_id='offline'").fetchone())==(3,3000,2500)
assert db.execute("SELECT revision FROM game_player_revisions WHERE game_id='offline' AND user_id='a'").fetchone()[0]==revision+1
assert db.execute(offline_sql,offline_bindings(revision)).rowcount==0
print("PASS: atomic offline cash record rejects stale revisions, moved seats, paid carryovers and duplicate submission.")

# Actual guarded clock SQL and actor audit, in the disposable database.
clock_source=(root/"src/offline-clock.ts").read_text()
clock_sql=clock_source.split("export const offlineClockSQL=\x60",1)[1].split("\x60",1)[0]
clock_audit=clock_source.split("export const offlineClockAuditSQL=\x60",1)[1].split("\x60",1)[0]
db.executescript("""
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('clock','room',789,'active');
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
 VALUES('clock','a','A',1,1,1000,NULL),('clock','b','B',2,1,1000,NULL);
 INSERT INTO tournament_state(game_id,status,current_level,level_started_at,paused_elapsed) VALUES('clock','running',1,980,0);
 INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind,ante,duration_secs,is_break)
 VALUES('clock1','clock',1,25,50,0,60,0),('clock2','clock',2,50,100,0,60,0);
 INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('clock','h','native_offline_clock_sync','clock-fixture');
""")
clock_levels=[[1,25,50,0,60,0],[2,50,100,0,60,0]]
clock_seats=[['a',1,1,1000,None],['b',2,1,1000,None]]
clock_args=(2,1045,5,'clock','running',1,980,0,*(['clock']*5),*sum(([ 'clock',len(rows),json.dumps(rows),'clock'] for rows in (clock_levels,[],[],clock_seats)),[]))
assert clock_sql.count("?")==len(clock_args)
db.execute("UPDATE game_players SET buy_in_total=2000 WHERE game_id='clock' AND user_id='a'")
assert db.execute(clock_sql,clock_args).rowcount==0
try:
 db.execute(clock_audit,('{}','{}','clock'))
except sqlite3.IntegrityError:
 pass
else: raise AssertionError("Stale clock was audited as a successful update")
db.execute("UPDATE game_players SET buy_in_total=1000 WHERE game_id='clock' AND user_id='a'")
assert db.execute(clock_sql,clock_args).rowcount==1
assert db.execute(clock_audit,('{}','{}','clock')).rowcount==1
assert tuple(db.execute("SELECT status,current_level,level_started_at,paused_elapsed FROM tournament_state WHERE game_id='clock'").fetchone())==('paused',2,1045,5)
assert db.execute("SELECT COUNT(*) FROM pkr_financial_actor_events WHERE game_id='clock' AND entity_type='tournament_clock' AND actor_id='h'").fetchone()[0]==1
assert db.execute(clock_sql,clock_args).rowcount==0
print("PASS: offline tournament clock exact evidence guard and actor audit.")
