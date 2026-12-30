#!/usr/bin/env python3
"""Run the exact Worker archive/reopen SQL against a disposable SQLite fixture."""
import re
import sqlite3
from pathlib import Path

source = (Path(__file__).resolve().parents[1] / "src/club-lifecycle.ts").read_text()
archive = re.search(r"ARCHIVE_SQL=`([\s\S]+?)`", source).group(1)
reopen = re.search(r"REOPEN_SQL=`([\s\S]+?)`", source).group(1)
db = sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE events(id TEXT PRIMARY KEY, host_id TEXT, status TEXT);
CREATE TABLE games(id TEXT PRIMARY KEY, event_id TEXT, status TEXT);
CREATE TABLE settlement_transfers(id TEXT PRIMARY KEY, game_id TEXT, status TEXT, paid_at INTEGER);
INSERT INTO events VALUES ('club','owner','active'), ('other','owner','active'), ('foreign','other','active');
INSERT INTO games VALUES ('one','club','scheduled'), ('two','foreign','active');
INSERT INTO settlement_transfers VALUES ('transfer','one','owed',NULL);
""")
assert db.execute(archive, ("club","outsider")).rowcount == 0
assert db.execute(archive, ("club","owner")).rowcount == 0
db.execute("UPDATE games SET status='settled' WHERE id='one'")
assert db.execute(archive, ("club","owner")).rowcount == 0
db.execute("UPDATE settlement_transfers SET status='paid' WHERE id='transfer'")
assert db.execute(archive, ("club","owner")).rowcount == 0
db.execute("UPDATE settlement_transfers SET paid_at=1 WHERE id='transfer'")
before = [db.execute("SELECT * FROM "+t+" ORDER BY id").fetchall() for t in ("games","settlement_transfers")]
assert db.execute(archive, ("club","owner")).rowcount == 1
assert db.execute(archive, ("club","owner")).rowcount == 0
assert db.execute(reopen, ("club","outsider",None,None)).rowcount == 0
assert db.execute(reopen, ("club","owner",1,1)).rowcount == 0
assert db.execute(reopen, ("club","owner",2,2)).rowcount == 1
assert db.execute(archive, ("club","owner")).rowcount == 1
assert db.execute(reopen, ("club","owner",None,None)).rowcount == 1
assert before == [db.execute("SELECT * FROM "+t+" ORDER BY id").fetchall() for t in ("games","settlement_transfers")]
print("PASS: owner-only atomic archive, unfinished sessions, unresolved and unverified transfers, club limit, reopen, original data unchanged")
