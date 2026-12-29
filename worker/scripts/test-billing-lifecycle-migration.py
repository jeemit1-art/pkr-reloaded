#!/usr/bin/env python3
"""Real SQLite additive migration, idempotence and fencing schema checks."""
import sqlite3
from pathlib import Path
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript("CREATE TABLE users(id TEXT PRIMARY KEY,plan TEXT,stripe_customer_id TEXT,stripe_subscription_id TEXT,plan_expires_at INTEGER);"
                 "INSERT INTO users VALUES('a','lifetime',NULL,NULL,NULL),('b','pro','cus_b','sub_b',1800000000);")
before=db.execute("SELECT * FROM users ORDER BY id").fetchall()
for name in ("20261225_billing_checkout_attempts.sql","20261225_billing_lifecycle.sql"):
    sql=(Path(__file__).resolve().parents[1]/"migrations"/name).read_text()
    db.executescript(sql);db.executescript(sql)
assert db.execute("SELECT * FROM users ORDER BY id").fetchall()==before
assert db.execute("PRAGMA quick_check").fetchone()[0]=="ok"
assert not db.execute("PRAGMA foreign_key_check").fetchall()
db.execute("INSERT INTO pkr_billing_lifecycle_locks VALUES('b','token',1800000000)")
db.execute("INSERT INTO pkr_billing_event_receipts VALUES('evt_b','b','invoice.paid',1700000000,'token')")
try:db.execute("INSERT INTO pkr_billing_event_receipts VALUES('evt_b','a','invoice.paid',1700000000,'other')")
except sqlite3.IntegrityError:pass
else:raise AssertionError("duplicate event ID allowed")
db.execute("DELETE FROM users WHERE id='b'")
assert db.execute("SELECT COUNT(*) FROM pkr_billing_lifecycle_locks").fetchone()[0]==0
assert db.execute("SELECT COUNT(*) FROM pkr_billing_event_receipts").fetchone()[0]==0
print("PASS billing lifecycle schema, duplicate receipt and deletion cascade; no remote changes")
