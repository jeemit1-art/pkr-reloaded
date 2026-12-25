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
print("PASS read-only deletion discovery, foreign-key and legacy reference inventory, privacy-safe output and no completion")
