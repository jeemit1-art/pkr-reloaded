#!/usr/bin/env python3
import importlib.util
import json
import sqlite3
from pathlib import Path
spec=importlib.util.spec_from_file_location("planner",Path(__file__).with_name("plan-account-deletion.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,stripe_customer_id TEXT,stripe_subscription_id TEXT);
INSERT INTO users VALUES('private-account-id','private@example.invalid','cus_private','sub_private'),('other','other@example.invalid',NULL,NULL);
CREATE TABLE pkr_account_deletion_requests(id TEXT,user_id TEXT,status TEXT);
INSERT INTO pkr_account_deletion_requests VALUES('private-request-id','private-account-id','requested'),('closed','other','completed');
CREATE TABLE events(id TEXT,host_id TEXT REFERENCES users(id));
INSERT INTO events VALUES('room','private-account-id'),('other-room','other');
CREATE TABLE game_players(game_id TEXT,user_id TEXT,balance INTEGER);
INSERT INTO game_players VALUES('game','private-account-id',2500),('game','other',-2500);
CREATE TABLE notification_history(recipient_id TEXT,payload_json TEXT);
INSERT INTO notification_history VALUES('private-account-id','private embedded data');
""")
report=m.inventory(db,'private-request-id')
assert report["read_only"] and report["request_completion_authorised"] is False
assert report["account_has_subscription_reference"]
tables={t["table"]:t for t in report["table_inventory"]}
assert tables["events"]["direct_reference_counts"][0]=={"column":"host_id","matching_rows":1,"declared_user_fk":True}
assert tables["game_players"]["direct_reference_counts"][0]["matching_rows"]==1
assert "payload_json" in tables["notification_history"]["other_columns_requiring_review"]
encoded=json.dumps(report)
for private in ('private-account-id','private-request-id','private@example.invalid','cus_private','sub_private','private embedded data'):
    assert private not in encoded
assert db.execute("SELECT SUM(balance) FROM game_players").fetchone()[0]==0
try:db.execute("DELETE FROM users")
except sqlite3.OperationalError:pass
else:raise AssertionError("Planner did not enforce query-only mode")
for req in ('closed','not-found'):
    try:m.inventory(db,req)
    except ValueError:pass
    else:raise AssertionError("Non-active deletion accepted")
assert all(t["retention_decision"]=="not_approved" for t in report["table_inventory"])
assert all(x["status"]=="not_verified" for x in report["external_storage_review"])

# Fixture-only rehearsal against both actual metadata snapshots. Do NOT reuse
# the fictional category decisions below as a real retention policy or
# deletion executor. Keep request processing unconfirmed.
root=Path(__file__).resolve().parents[1]
for profile in ("staging","production"):
    fixture=sqlite3.connect(":memory:")
    fixture.executescript((root/"tests/fixtures"/("hosting-parity-"+profile+"-schema.sql")).read_text())
    fixture.execute("PRAGMA foreign_keys=ON")
    fixture.executescript((root/"migrations/20270102_approved_devices.sql").read_text())
    fixture.executescript("""
      INSERT INTO users(id,google_sub,email,name,plan) VALUES
       ('fixture-member','fixture-google','fixture-member@example.invalid','Fictional departing player','trial'),
       ('fixture-host','fixture-host-google','fixture-host@example.invalid','Fictional host','lifetime');
      INSERT INTO events(id,name,host_id) VALUES('fixture-room','Fictional room','fixture-host');
      INSERT INTO event_members(event_id,user_id,role) VALUES('fixture-room','fixture-host','host'),('fixture-room','fixture-member','member');
      INSERT INTO games(id,event_id,scheduled_at,status,results_token) VALUES('fixture-game','fixture-room',1790000000,'settled','fictional-token');
      INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout,net,settled_at) VALUES
       ('fixture-game','fixture-member','Fictional departing player',1,1001,0,-1001,1790000001),
       ('fixture-game','fixture-host','Fictional host',1,1001,2002,1001,1790000001);
      INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount,status,from_name,to_name)
       VALUES('fixture-transfer','fixture-game','fixture-member','fixture-host',1001,'owed','Fictional departing player','Fictional host');
      INSERT INTO pkr_account_deletion_requests(id,user_id,status) VALUES('fixture-request','fixture-member','requested');
      INSERT INTO pkr_approved_devices(id,user_id,credential_hash,created_at,renewed_at,expires_at) VALUES
       ('fixture-device','fixture-member',printf('%064d',1),1790000000,1790000000,1800000000),
       ('fixture-host-device','fixture-host',printf('%064d',2),1790000000,1790000000,1800000000);
    """)
    def balances(c):
        return [tuple(x) for x in c.execute("SELECT game_id,user_id,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players ORDER BY game_id,user_id")], [tuple(x) for x in c.execute("SELECT id,game_id,from_user,to_user,amount,status FROM settlement_transfers ORDER BY id")]
    before=balances(fixture)
    result=m.inventory(fixture,"fixture-request")
    bytable={t["table"]:t for t in result["table_inventory"]}
    transfers={r["column"]:r["matching_rows"] for r in bytable["settlement_transfers"]["direct_reference_counts"]}
    assert transfers["from_user"]==1 and transfers["to_user"]==0
    assert bytable["game_players"]["review_category"]=="shared_games_financial_audit_review"
    assert bytable["pkr_approved_devices"]["review_category"]=="delivery_and_device_review"
    assert balances(fixture)==before and result["request_completion_authorised"] is False
    # Work only on a separate disposable clone with explicitly artificial
    # retention choices. The original query-only snapshot is untouched.
    clone=sqlite3.connect(":memory:")
    fixture.backup(clone)
    clone.execute("PRAGMA foreign_keys=ON")
    clone.executescript("""
      UPDATE users SET name='Fixture pseudonym',email='removed@example.invalid',google_sub='fixture-disabled',avatar_url=NULL WHERE id='fixture-member';
      UPDATE game_players SET display_name='Fixture pseudonym',whatsapp=NULL WHERE user_id='fixture-member';
      UPDATE settlement_transfers SET from_name='Fixture pseudonym' WHERE from_user='fixture-member';
      UPDATE pkr_approved_devices SET revoked_at=1790000002,revision=revision+1 WHERE user_id='fixture-member';
      DELETE FROM event_members WHERE user_id='fixture-member';
    """)
    assert balances(clone)==before
    assert clone.execute("SELECT COUNT(*) FROM event_members WHERE user_id='fixture-member'").fetchone()[0]==0
    assert clone.execute("SELECT COUNT(*) FROM event_members WHERE user_id='fixture-host'").fetchone()[0]==1
    assert clone.execute("SELECT plan FROM users WHERE id='fixture-host'").fetchone()[0]=="lifetime"
    assert clone.execute("SELECT revoked_at FROM pkr_approved_devices WHERE id='fixture-host-device'").fetchone()[0] is None
    assert clone.execute("SELECT revoked_at FROM pkr_approved_devices WHERE id='fixture-device'").fetchone()[0]==1790000002
    assert clone.execute("SELECT status FROM pkr_account_deletion_requests WHERE id='fixture-request'").fetchone()[0]=="requested"
    assert not clone.execute("PRAGMA foreign_key_check").fetchall()
    assert balances(fixture)==before
    assert fixture.execute("SELECT COUNT(*) FROM event_members WHERE user_id='fixture-member'").fetchone()[0]==1
    clone.close();fixture.close()
    print("PASS "+profile+" disposable retention fixture: exact cents, other member, membership and renewal isolation; no completed deletion")
print("PASS read-only deletion discovery, foreign-key and legacy reference inventory, privacy-safe output and no completion")
