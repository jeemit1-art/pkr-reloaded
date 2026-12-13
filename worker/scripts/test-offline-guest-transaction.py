#!/usr/bin/env python3
"""Execute the shipped SQL against a disposable migrated staging schema.
No remote D1, credentials, player records or external services.
"""
from pathlib import Path
import sqlite3
import json
ROOT = Path(__file__).resolve().parents[1]
def source(path, name):
    return (ROOT / path).read_text().split("export const " + name + "=" + chr(96), 1)[1].split(chr(96), 1)[0]
STORE = "src/offline-guest-store.ts"
LIFE = "src/offline-hand-lifecycle.ts"
credit = source(STORE, "tournamentGuestCreditSQL")
insert = source(STORE, "offlineGuestInsertSQL")
directory = source(STORE, "offlineGuestEventSQL")
start = source(LIFE, "offlineStartSQL")
opening = source(LIFE, "offlineOpeningSQL")
audit = source(LIFE, "offlineCountAuditSQL")
guest = "manual_offline_00000000-0000-4000-8000-000000000003"
hand = "native-hand-00000000-0000-4000-8000-000000000001"

def fixture(fee=1000):
    db = sqlite3.connect(":memory:")
    db.executescript((ROOT / "staging.schema.sql").read_text())
    db.execute("PRAGMA foreign_keys=ON")
    for filename in ("20261024_staging_integrity.sql", "20261130_financial_actor_audit.sql", "20261130_reviewed_history.sql", "20261211_mobile_release.sql", "20261213_hand_blind_terms.sql", "20261213_hand_ante_terms.sql", "20261213_tournament_registration_policy.sql"):
        db.executescript((ROOT / "migrations" / filename).read_text())
    with db:
        db.execute("INSERT INTO users(id,name,email,google_sub) VALUES('host','Fixture Host','host@fixture.invalid','mock-host')")
        db.execute("INSERT INTO events(id,name,host_id) VALUES('room','Fixture','host')")
        db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES('room','host','host')")
        db.execute("INSERT INTO games(id,event_id,scheduled_at,status,seats) VALUES('g','room',123,'active',9)")
        db.executemany("INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total) VALUES('g',?,?,?,1,?)",[('a','A',1,fee),('b','B',2,fee)])
        db.execute("INSERT INTO tournament_state(game_id,status,current_level,starting_chips,buy_in_amount,total_chips_in_play) VALUES('g','running',1,100,?,200)",(fee,))
        db.execute("INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind) VALUES('level','g',1,5,10)")
    return db

def record(db, fee=1000, name="New guest", seat=3, wrong_roster=False):
    def check(kind, entity, number, operation):
        db.execute(audit,(kind,entity,number,operation,None,"{}",'g'))
    with db:
        db.execute("INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('g','host','native_offline_hand_start','req')")
        db.execute(credit,[100,'g',100,fee,2,'g',2]+['g']*10)
        check("offline_tournament_initial_chips",hand,1,"update")
        db.execute(insert,('g',guest,name,seat,fee,'g',seat,name,guest,'g',name,'g',name,'g',name))
        check("offline_guest",guest,1,"insert")
        db.execute(directory,(guest,name,'g'))
        check("offline_guest_directory",guest,1,"insert")
        roster=[['a',1,1,'A'],['b',2,1,'B'],[guest,seat,1,'Wrong' if wrong_roster else name]]
        db.execute(start,(hand,'g',1,1,3,2,0,'g',0,9,'g','g',3,json.dumps(roster),'g','g','g','g','g'))
        check("hand",hand,1,"insert")
        db.execute("UPDATE games SET current_hand_no=1,current_dealer_seat=1,hand_tracking=1 WHERE id='g' AND status='active' AND current_hand_no=0")
        check("hand_counter",'g',1,"update")
        db.execute(opening,(hand,'g','host',json.dumps([['a',1,100],['b',2,100],[guest,seat,100]]),'g'))
        check("hand_opening_stacks",hand,3,"insert")
        db.execute("DELETE FROM pkr_financial_write_context WHERE game_id='g' AND request_id='req'")

def state(db):
    return tuple(db.execute(q).fetchone()[0] for q in (
        "SELECT total_chips_in_play FROM tournament_state WHERE game_id='g'",
        "SELECT current_hand_no FROM games WHERE id='g'",
        "SELECT COUNT(*) FROM game_players WHERE game_id='g'",
        "SELECT COUNT(*) FROM event_players WHERE event_id='room'",
        "SELECT COUNT(*) FROM hands WHERE game_id='g'",
        "SELECT COUNT(*) FROM hand_stack_baselines WHERE game_id='g'",
        "SELECT COUNT(*) FROM game_player_revisions WHERE game_id='g'",
        "SELECT COUNT(*) FROM pkr_financial_actor_events WHERE game_id='g'",
        "SELECT COUNT(*) FROM pkr_financial_write_context"
    ))
def denied(db, **kwargs):
    before=state(db)
    try:
        record(db,**kwargs)
    except sqlite3.IntegrityError:
        assert state(db)==before, ("transaction did not roll back",before,state(db))
        return
    raise AssertionError("Invalid registration accepted")

for fee in (0,1000):
    db=fixture(fee)
    record(db,fee)
    assert state(db)[:7]==(300,1,3,1,1,3,3)
    assert db.execute("SELECT buy_ins,buy_in_total,seat_number FROM game_players WHERE user_id=?",(guest,)).fetchone()==(1,fee,3)
    assert db.execute("SELECT revision FROM game_player_revisions WHERE user_id=?",(guest,)).fetchone()==(1,)
    assert db.execute("SELECT COUNT(*) FROM pkr_financial_actor_events WHERE actor_id='host' AND action='native_offline_hand_start'").fetchone()[0]>=6
    denied(db,fee=fee)
    db.close()
for kwargs in ({"fee":999},{"seat":2},{"name":"a"},{"wrong_roster":True}):
    db=fixture()
    denied(db,**kwargs)
    db.close()
db=fixture()
with db: db.execute("UPDATE tournament_state SET current_level=2 WHERE game_id='g'")
denied(db)
db.close()
db=fixture()
with db: db.execute("INSERT INTO event_players(id,event_id,display_name) VALUES('historical','room','New guest')")
denied(db)
db.close()
print("PASS: paid/free initial tournament guest, exact chip and fee credit, revision and actor audit, duplicate/name/seat/stale/late/roster-conflict atomic rollback")

# The actual late-credit SQL checks the configured policy in the transaction.
late_credit = source(STORE, "tournamentLateGuestCreditSQL")
db=fixture()
with db:
    db.execute("UPDATE tournament_state SET status='setup' WHERE game_id='g'")
    db.execute("INSERT INTO tournament_levels(id,game_id,level_num,small_blind,big_blind) VALUES('level2','g',2,10,20)")
    db.execute("INSERT INTO tournament_registration_policy(game_id,cutoff_level,updated_by) VALUES('g',2,'host')")
    db.execute("UPDATE tournament_state SET status='running',current_level=2 WHERE game_id='g'")
    db.execute("UPDATE games SET current_hand_no=1 WHERE id='g'")
try:
    with db: db.execute("UPDATE tournament_registration_policy SET cutoff_level=0 WHERE game_id='g'")
except sqlite3.IntegrityError: pass
else: raise AssertionError("Live registration policy was changed")
assert db.execute("SELECT cutoff_level FROM tournament_registration_policy WHERE game_id='g'").fetchone()==(2,)
args=[100,'g',2,2,2,100,1000,2,'g',2,'g','g',1]+['g']*8
with db:
    db.execute("INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES('g','host','native_offline_hand_start','req')")
    assert db.execute(late_credit,args).rowcount==1
    assert db.execute("SELECT total_chips_in_play FROM tournament_state WHERE game_id='g'").fetchone()==(300,)
    db.execute("DELETE FROM pkr_financial_write_context WHERE game_id='g'")
db.close()
print("PASS: saved registration cutoff is immutable during play and late credit checks the actual level")
