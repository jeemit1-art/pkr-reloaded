#!/usr/bin/env python3
"""Compile literal D1 SQL statements against the isolated staging schema.

This uses only an in-memory SQLite database and never reaches Cloudflare.
Dynamically constructed statements are identified but cannot be compiled.
"""
import re
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "staging.schema.sql"
SRC = ROOT / "src"

PREPARE_START = re.compile(r"\.prepare\(\s*(['\"\x60])")
SQL_START = re.compile(r"^\s*(?:SELECT|INSERT|UPDATE|DELETE|REPLACE|WITH)\b", re.IGNORECASE)


def extract_literal(source, position, quote):
    """Read a SQL literal, including adjacent TypeScript string concatenation.

    Prior implementation stopped at the first quote in expressions such as
    prepare("SELECT gp.id " + "FROM game_players gp WHERE ..."), causing
    false syntax/unknown-alias failures. Nonliteral concatenations are marked
    dynamic rather than presenting an incomplete fragment as complete SQL.
    """
    parts = []

    def segment(start, delimiter):
        chars = []
        cursor = start
        while cursor < len(source):
            current = source[cursor]
            if current == "\\" and cursor + 1 < len(source):
                nxt = source[cursor + 1]
                chars.append({"n": "\n", "r": "\r", "t": "\t"}.get(nxt, nxt))
                cursor += 2
                continue
            if current == delimiter:
                return "".join(chars), cursor + 1
            chars.append(current)
            cursor += 1
        raise AssertionError("Unterminated SQL string")

    part, cursor = segment(position, quote)
    parts.append(part)
    while True:
        match = re.match(r"\s*\+\s*", source[cursor:])
        if not match:
            return "".join(parts)
        cursor += match.end()
        if cursor >= len(source) or source[cursor] not in ("'", '"', "`"):
            return "".join(parts) + "${dynamic}"
        delimiter = source[cursor]
        part, cursor = segment(cursor + 1, delimiter)
        parts.append(part)


def main():
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys=ON")
    connection.executescript(SCHEMA.read_text(encoding="utf-8"))
    # Optional revision SQL is compiled against an upgraded, disposable schema.
    # This does NOT execute the migration on staging or production Cloudflare D1.
    migration = ROOT / "migrations/20261024_staging_integrity.sql"
    connection.executescript(migration.read_text(encoding="utf-8"))
    connection.executescript((ROOT / 'migrations/20261213_tournament_registration_policy.sql').read_text(encoding='utf-8'))
    # Validate the optional RSVP schema on an in-memory copy too. Do NOT
    # interpret this as approval to migrate staging or production remotely.
    rsvp_migration = ROOT / "migrations/20261025_staging_rsvp_board.sql"
    connection.executescript(rsvp_migration.read_text(encoding="utf-8"))
    # Optional custom reply column is additive. Compile queries against an
    # upgraded disposable copy without touching any remote D1 database.
    choice_migration = ROOT / "migrations/20261031_rsvp_custom_choice.sql"
    connection.executescript(choice_migration.read_text(encoding="utf-8"))
    # Private mobile roster is optional until verified on STAGING.
    phone_migration = ROOT / "migrations/20261025_staging_phone_members.sql"
    connection.executescript(phone_migration.read_text(encoding="utf-8"))
    # Optional multi-room push schema is compiled on an in-memory upgrade only.
    push_migration = ROOT / "migrations/20261026_push_rooms.sql"
    connection.executescript(push_migration.read_text(encoding="utf-8"))
    # Validate profile queries against an IN-MEMORY upgraded schema only.
    profile_migration = ROOT / "migrations/20261029_room_player_profiles.sql"
    connection.executescript(profile_migration.read_text(encoding="utf-8"))
    # Club engagement is also additive and gated; compile against the
    # disposable upgraded schema only. No live D1 migration is performed.
    club_migration = ROOT / "migrations/20261126_club_planning.sql"
    connection.executescript(club_migration.read_text(encoding="utf-8"))
    # Do not execute against remote D1. Optional club extras schema only.
    extras_migration = ROOT / "migrations/20261126_club_extras.sql"
    connection.executescript(extras_migration.read_text(encoding="utf-8"))
    # Compile optional notification centre SQL on an in-memory migration only.
    # This must never be confused with applying changes to live or staging D1.
    notification_migration = ROOT / "migrations/20261129_notification_centre.sql"
    connection.executescript(notification_migration.read_text(encoding="utf-8"))
    # Versioned host planning is rehearsed on an isolated schema only.
    planning_migration = ROOT / "migrations/20261129_host_planning_sync.sql"
    connection.executescript(planning_migration.read_text(encoding="utf-8"))
    actor_migration = ROOT / "migrations/20261130_financial_actor_audit.sql"
    connection.executescript(actor_migration.read_text(encoding="utf-8"))
    history_migration = ROOT / "migrations/20261130_reviewed_history.sql"
    connection.executescript(history_migration.read_text(encoding="utf-8"))
    mobile_migration = ROOT / "migrations/20261211_mobile_release.sql"
    connection.executescript(mobile_migration.read_text(encoding="utf-8"))
    connection.executescript((ROOT / 'migrations/20261213_native_oauth.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261213_hand_blind_terms.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261213_hand_ante_terms.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261225_billing_checkout_attempts.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261225_billing_lifecycle.sql').read_text(encoding='utf-8'))
    # Unified invitations: compile against the exact additive migration only on this disposable database.
    connection.executescript((ROOT / 'migrations/20261227_invitation_system.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261229_club_coordination.sql').read_text(encoding='utf-8'))
    connection.executescript((ROOT / 'migrations/20261229_tournament_advanced.sql').read_text(encoding='utf-8'))
    # Batch 1 additive schemas must participate in the disposable SQL compile.
    # Reapply to test idempotence. Never modify the saved staging baseline.
    for _ in range(2):
        for name in ('20261230_notification_delivery.sql', '20261231_payment_history.sql', '20261231_payment_reminder_history.sql', '20270101_member_lifecycle_audit.sql', '20270102_approved_devices.sql'):
            connection.executescript((ROOT / 'migrations' / name).read_text(encoding='utf-8'))
    assert connection.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
    assert not connection.execute('PRAGMA foreign_key_check').fetchall()
    checked = 0
    dynamic = []
    problems = []
    for path in sorted(SRC.rglob("*.ts")):
        if path.name.endswith(".bak.ts") or path.name.endswith(".test.ts"):
            continue
        source = path.read_text(encoding="utf-8")
        for match in PREPARE_START.finditer(source):
            query = extract_literal(source, match.end(), match.group(1))
            line = source.count("\n", 0, match.start()) + 1
            location = f"{path.relative_to(ROOT)}:{line}"
            if not SQL_START.match(query):
                continue
            if "$" + "{" in query:
                dynamic.append(location)
                continue
            try:
                connection.execute("EXPLAIN " + query, [None] * query.count("?"))
                checked += 1
            except sqlite3.Error as exc:
                problems.append((location, str(exc), query[:140].replace("\n", " ")))
    print(f"Audited {checked} literal SQL statements against staging + optional integrity schema (in-memory only).")
    for item in dynamic:
        print(f"SKIPPED dynamic SQL: {item}")
    for location, error, sql in problems:
        print(f"FAIL {location}: {error}; SQL: {sql}")
    assert checked >= 100, f"Unexpectedly low SQL coverage: {checked}"
    assert not problems, f"{len(problems)} SQL statements do not compile against staging schema."
    print("PASS: static D1 SQL statements compile; no remote database accessed.")


if __name__ == "__main__":
    main()
