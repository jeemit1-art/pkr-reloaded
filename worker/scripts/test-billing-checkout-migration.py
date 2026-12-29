#!/usr/bin/env python3
"""Synthetic-only migration rehearsal."""
import sqlite3
from pathlib import Path
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript("CREATE TABLE users(id TEXT PRIMARY KEY,plan TEXT); INSERT INTO users VALUES('a','lifetime'),('b','trial');")
before=db.execute("SELECT * FROM users ORDER BY id").fetchall()
sql=(Path(__file__).resolve().parents[1]/"migrations/20261225_billing_checkout_attempts.sql").read_text()
db.executescript(sql);db.executescript(sql)
assert db.execute("SELECT * FROM users ORDER BY id").fetchall()==before
insert="INSERT INTO pkr_billing_checkout_attempts(user_id,attempt_id,plan,price_id,customer_id,created_at,session_id) VALUES(?,?,?,?,?,?,?)"
db.execute(insert,("a","attempt-a","starter","price_a","cus_a",1,"cs_a"))
for values in [("a","attempt-b","pro","price_b","cus_a",2,None),("b","attempt-a","pro","price_b","cus_b",2,None),
               ("missing","attempt-c","starter","price_a","cus_a",2,None),("b","attempt-c","unknown","price_a","cus_a",2,None),
               ("b","attempt-d","pro","price_b","cus_b",2,"cs_a")]:
    try:db.execute(insert,values)
    except sqlite3.IntegrityError:continue
    raise AssertionError("Invalid duplicate or foreign-key checkout accepted")
assert db.execute("PRAGMA quick_check").fetchone()[0]=="ok"
assert not db.execute("PRAGMA foreign_key_check").fetchall()
db.execute("DELETE FROM users WHERE id='a'")
assert db.execute("SELECT COUNT(*) FROM pkr_billing_checkout_attempts").fetchone()[0]==0
print("PASS additive checkout migration, uniqueness, existing subscribers and deletion cascade")
