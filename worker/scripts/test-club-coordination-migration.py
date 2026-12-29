#!/usr/bin/env python3
"""Disposable SQLite only; never connects to remote D1."""
from pathlib import Path
import sqlite3
root=Path(__file__).resolve().parents[1]
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript((root/"staging.schema.sql").read_text())
for u in ("host","member"):
    db.execute("INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)",(u,u,u+"@example.invalid",u))
db.execute("INSERT INTO events(id,name,host_id) VALUES('club','Fixture','host')")
db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('club','host','host'),('club','member','member')")
db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES('game','club',2000000000)")
before={t:db.execute("SELECT * FROM "+t).fetchall() for t in ("users","events","event_members","games","settlement_transfers")}
for _ in range(2):
    db.executescript((root/"migrations/20261229_club_coordination.sql").read_text())
    assert all(db.execute("SELECT * FROM "+t).fetchall()==v for t,v in before.items())
db.execute("INSERT INTO pkr_club_announcements(id,event_id,title,message,created_by) VALUES('a','club','Update','Friday','host')")
db.execute("INSERT INTO pkr_club_meal_choices(game_id,event_id,user_id,choice) VALUES('game','club','member','standard')")
for sql in ("INSERT INTO pkr_club_announcements(id,event_id,title,message) VALUES('b','club','Update','Friday')","INSERT INTO pkr_club_meal_choices(game_id,event_id,user_id,choice) VALUES('game','club','host','allergy')","INSERT INTO pkr_club_meal_choices(game_id,event_id,user_id,choice) VALUES('game','club','missing','none')"):
    try:
        db.execute(sql)
        raise AssertionError("Invalid duplicate or unapproved record accepted")
    except sqlite3.IntegrityError:
        pass
db.execute("DELETE FROM event_members WHERE event_id='club' AND user_id='member'")
assert db.execute("SELECT COUNT(*) FROM pkr_club_meal_choices").fetchone()[0]==0
assert db.execute("PRAGMA foreign_key_check").fetchall()==[]
assert db.execute("SELECT * FROM settlement_transfers").fetchall()==before["settlement_transfers"]
assert db.execute("SELECT * FROM games").fetchall()==before["games"]
print("PASS additive coordination migration and original record preservation")
