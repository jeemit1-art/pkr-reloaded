
#!/usr/bin/env python3
"""Isolated SQLite rehearsal using the shipped staging schema and exact INSERT."""
from pathlib import Path
import sqlite3
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(":memory:")
db.executescript((root/"staging.schema.sql").read_text())
db.execute("PRAGMA foreign_keys=ON")
migration=(root/"migrations/20261213_hand_blind_terms.sql").read_text()
db.executescript("""
 INSERT INTO users(id,name,email,google_sub) VALUES('h','Fixture','h@fixture.invalid','mock');
 INSERT INTO events(id,name,host_id,buy_in) VALUES('room','Fixture','h',1000);
 INSERT INTO games(id,event_id,scheduled_at,status,current_hand_no) VALUES('g','room',123,'active',1);
 INSERT INTO hands(id,game_id,hand_no,mode) VALUES('old','g',1,'full');
""")
db.executescript(migration)
db.executescript(migration)
assert db.execute("SELECT COUNT(*) FROM hand_blind_terms").fetchone()[0]==0
source=(root/"src/hand-blind-store.ts").read_text()
sql=source.split("export const handTermsInsertSQL="+chr(96),1)[1].split(chr(96),1)[0]
assert sql.count("?")==5
def deny(statement,params=()):
 try: db.execute(statement,params)
 except sqlite3.IntegrityError: return
 raise AssertionError("Invalid immutable hand terms were accepted")
db.execute("INSERT INTO hand_actions(id,hand_id,game_id,display_name,street,action,chips) VALUES('a','old','g','Fixture','pre','post',1)")
deny(sql,('old','g',1,2,'h'))
deny(sql,('missing','g',1,2,'h'))
db.execute("INSERT INTO hands(id,game_id,hand_no,mode) VALUES('new','g',2,'full')")
db.execute("UPDATE games SET current_hand_no=2 WHERE id='g'")
deny(sql,('new','g',2,1,'h'))
db.execute(sql,('new','g',2,4,'h'))
deny("UPDATE hand_blind_terms SET nominal_big_blind=8 WHERE hand_id='new'")
deny(sql,('new','g',1,8,'h'))
db.execute("UPDATE hands SET pot_chips=6 WHERE id='new'")
assert db.execute("SELECT nominal_small_blind,nominal_big_blind FROM hand_blind_terms WHERE hand_id='new'").fetchone()==(2,4)
assert db.execute("SELECT COUNT(*) FROM hands").fetchone()[0]==2
print("PASS: additive hand terms, exact write, history preserved, late/invalid/mutable terms rejected")
