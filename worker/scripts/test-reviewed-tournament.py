#!/usr/bin/env python3
"""Exercise the exact snapshot SQL and write guards in disposable SQLite."""
import json,re,sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
db.executescript((root/'staging.schema.sql').read_text())
for name in ('20261024_staging_integrity.sql','20261025_staging_rsvp_board.sql','20261031_rsvp_custom_choice.sql','20261025_staging_phone_members.sql','20261026_push_rooms.sql','20261029_room_player_profiles.sql','20261126_club_planning.sql','20261126_club_extras.sql','20261129_notification_centre.sql','20261129_host_planning_sync.sql','20261130_financial_actor_audit.sql','20261130_reviewed_history.sql','20261211_mobile_release.sql'):
 db.executescript((root/'migrations'/name).read_text())
source=(root/'src/reviewed-tournament.ts').read_text()
snapshot=source.split('export const tournamentSnapshotSQL=\x60',1)[1].split('\x60;',1)[0]
routes=(root/'src/routes/games.ts').read_text()
def query(route):
 section=routes.split("games.post('/games/:id/tournament/native-"+route+"'",1)[1]
 for sql in re.findall(r'\.prepare\(\x60([\s\S]*?)\x60\)',section):
  if '${tournamentSnapshotSQL}' in sql:return sql.replace('${tournamentSnapshotSQL}',snapshot)
 raise AssertionError('Missing exact guard: '+route)
setup,seat,entry,close=map(query,['setup','seat','entry','close'])
for sql in (snapshot,setup,seat,entry,close):db.execute('EXPLAIN '+sql,[None]*sql.count('?'))
db.execute("INSERT INTO users(id,google_sub,email,name) VALUES('host','1','fixture@example.test','Host'),('u1','2','one@example.test','One'),('u2','3','two@example.test','Two')")
db.execute("INSERT INTO events(id,name,host_id) VALUES('r','Fixture','host')")
db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('r','host','host'),('r','u1','member'),('r','u2','member')")
db.execute("INSERT INTO games(id,event_id,scheduled_at,status,seats) VALUES('g','r',1,'active',9)")
db.execute("INSERT INTO tournament_state(game_id) VALUES('g')")
def snap():return db.execute(snapshot,('g',)).fetchone()[0]
raw=snap()
assert json.loads(raw)['players']==[]
assert db.execute(seat,('g',1,'r','u1','g',1,'g',raw)).rowcount==1
assert db.execute(seat,('g',2,'r','u2','g',2,'g',raw)).rowcount==0
raw=snap()
assert db.execute(entry,(1,1000,'g','u1','g',raw)).rowcount==1
assert db.execute(entry,(0,0,'g','u1','g',raw)).rowcount==0
try:
 db.execute(setup,('g','g',raw,1000,1000,0,1,0,0,'[{"place":1,"pct":100}]'))
except sqlite3.IntegrityError:pass
else:raise AssertionError('stale setup accepted')
db.execute("UPDATE tournament_state SET status='paused',started_at=1 WHERE game_id='g'")
raw=snap()
db.execute("INSERT INTO tournament_rebuys(id,game_id,player_name,amount_paid,chips) VALUES('r1','g','One',1,1)")
try:db.execute(close,('s','g','g',raw,'stale','{}'))
except sqlite3.IntegrityError:pass
else:raise AssertionError('stale closure accepted')
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==0
assert db.execute(close,('s','g','g',snap(),'fresh','{}')).rowcount==1
assert db.execute("SELECT COUNT(*) FROM settlements").fetchone()[0]==1
print('PASS: exact tournament snapshot, SQL compilation, stale setup/entry/seat/close guards (in-memory only).')
