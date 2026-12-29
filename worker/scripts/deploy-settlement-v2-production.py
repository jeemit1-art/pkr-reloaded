#!/usr/bin/env python3
"""Guarded, additive Settlement V2 production deploy through GitHub Actions.

No production credentials are committed. Requires CLOUDFLARE_API_TOKEN as
a GitHub Actions secret. Does not classify legacy payments, alter bankroll
records, or enable unrelated integrity/AI flags. Fails closed.
"""
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from hosting_parity_guard import (compile_candidate,original_columns,private_record_snapshot,require_records_preserved,
    verify_production_config,verify_production_bindings,preservation_baseline,check_preservation,record_counts,app_tables)
from production_extension_schema import rehearse as rehearse_extensions,verify_restored as verify_extensions,digest as extension_digest
from production_host_feature_release import release_vars,policy_snapshot,verify_policy_activation

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "wrangler.toml"
DB = "DB"
EXPORT_DATABASE_NAME = "pkr-db"
ACCOUNT = "4b4794b983d6966f4207d2ff4fd8c991"
DATABASE_ID = "e21a4823-ef28-496a-9f49-fa3e04dc73bf"
WORKER = "pkr-reloaded-worker"
HOST = "https://pkr-reloaded-worker.jeemit1.workers.dev"
MIGRATION = "migrations/20261027_settlement_v2.sql"
PROFILE_MIGRATION = "migrations/20261029_room_player_profiles.sql"
RSVP_CUSTOM_MIGRATION = "migrations/20261031_rsvp_custom_choice.sql"
HOST_PLANNING_MIGRATION = "migrations/20261129_host_planning_sync.sql"
ACTOR_AUDIT_MIGRATION = "migrations/20261130_financial_actor_audit.sql"
HISTORY_MIGRATION = "migrations/20261130_reviewed_history.sql"
MOBILE_MIGRATION = "migrations/20261211_mobile_release.sql"
BILLING_MIGRATIONS = ("migrations/20261225_billing_checkout_attempts.sql", "migrations/20261225_billing_lifecycle.sql")
HISTORY_COLUMNS = {"game_id", "event_id", "source_key", "local_date", "preview_hash", "payload_json", "imported_by", "imported_at"}
HISTORY_TRIGGERS = set(["trg_pkr_history_provenance_update","trg_pkr_history_provenance_delete","trg_pkr_history_games_update","trg_pkr_history_games_delete","trg_pkr_history_game_players_insert","trg_pkr_history_game_players_update","trg_pkr_history_game_players_delete","trg_pkr_history_settlement_transfers_insert","trg_pkr_history_settlement_transfers_update","trg_pkr_history_settlement_transfers_delete","trg_pkr_history_settlements_insert","trg_pkr_history_settlements_update","trg_pkr_history_settlements_delete","trg_pkr_history_settlement_notification_settings_insert","trg_pkr_history_settlement_notification_settings_update","trg_pkr_history_settlement_notification_settings_delete"])
ACTOR_AUDIT_TABLES = {
    "pkr_financial_write_context": {"game_id", "actor_id", "action", "request_id"},
    "pkr_financial_actor_events": {"id", "game_id", "entity_type", "entity_id", "operation", "actor_id", "action", "request_id", "old_json", "new_json", "changed_at"},
}
ACTOR_AUDIT_TRIGGERS = {"trg_pkr_actor_" + table + "_" + operation
                        for table in ("game_players", "settlement_transfers", "games", "tournament_rebuys", "tournament_eliminations", "tournament_state")
                        for operation in ("insert", "update", "delete")}

HOST_PLANNING_COLUMNS = {"event_id", "user_id", "kind", "payload_json", "revision", "updated_at"}
PROFILE_COLUMNS = {"event_id","profile_key","screen_name","avatar_data","avatar_emoji",
                   "phone_cipher","preferred_contact","private_notes","updated_by","created_at","updated_at"}


class Stop(RuntimeError):
    pass


def safe_export_error_class(output):
    """Map provider output to a fixed, nonsensitive diagnostic.

    Never return raw stderr: it may contain signed URLs, SQL or account data.
    """
    message = (output or "").lower()
    if "virtual table" in message or "fts5" in message:
        return "D1 virtual tables are unsupported by full export"
    if any(x in message for x in ("unauthorized", "forbidden", "insufficient permissions",
                                  "permission denied", "authentication failed")):
        return "Cloudflare D1 export authorisation/permission failure"
    if any(x in message for x in ("rate limit", "too many requests")):
        return "Cloudflare API rate limit"
    if any(x in message for x in ("time out", "timeout", "timed out")):
        return "Cloudflare export timeout"
    if any(x in message for x in ("database is locked", "database busy")):
        return "Cloudflare database busy"
    codes = re.findall(r"(?:error|code)\s*[:=]?\s*([0-9]{4,6})\b", message)
    if codes:
        return "Cloudflare API code " + codes[0]
    return "unknown provider error (no private data logged)"


def command(*args, stdin=None):
    proc = subprocess.run(args, input=stdin, text=True, cwd=ROOT,
                          capture_output=True, timeout=300)
    if proc.returncode:
        # Never echo Wrangler output, auth headers or SQL/customer records.
        if "export" in args and "d1" in args:
            reason = safe_export_error_class(proc.stderr + "\n" + proc.stdout)
            raise Stop("Full D1 export failed: " + reason +
                       ". Migration and payment updates were not started.")
        raise Stop("Command failed (" + str(proc.returncode) + "): " +
                   " ".join(args[:5]))
    return proc.stdout


def wrangler(*args, stdin=None):
    return command("npx", "--no-install", "wrangler", *args, stdin=stdin)


def parse_d1(raw):
    # Wrangler may prefix JSON with its own CLI banner.
    start = raw.find("[")
    if start < 0:
        raise Stop("Expected JSON array from Wrangler D1.")
    try:
        doc = json.loads(raw[start:])
        entries = doc if isinstance(doc, list) else [doc]
        return next(x["results"] for x in entries
                    if isinstance(x, dict) and isinstance(x.get("results"), list))
    except (ValueError, KeyError, TypeError, StopIteration) as exc:
        raise Stop("Cannot parse remote D1 response.") from exc


def remote_query(sql):
    return parse_d1(wrangler(
        "d1", "execute", DB, "--config", "wrangler.toml", "--remote",
        "--json", "--command", sql))


def aggregate_sql(table):
    # This is read-only; do not print names, emails, player IDs or records.
    if table == "settlement_transfers":
        return ("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS cents,"
                " SUM(CASE WHEN status='legacy' THEN 1 ELSE 0 END) AS legacy "
                " FROM settlement_transfers")
    if table == "game_players":
        return ("SELECT COUNT(*) AS n,COALESCE(SUM(buy_in_total),0) AS cents,"
                " COALESCE(SUM(cashout),0) AS cashouts,"
                " COALESCE(SUM(net),0) AS net FROM game_players")
    raise Stop("Unexpected financial table.")


def aggregate(table):
    rows = remote_query(aggregate_sql(table))
    if len(rows) != 1:
        raise Stop("Unexpected financial summary shape.")
    return tuple(int(rows[0][key] or 0) for key in
                 (("n", "cents", "legacy") if table == "settlement_transfers"
                  else ("n", "cents", "cashouts", "net")))


def verify_target():
    config = CONFIG.read_text()
    verify_production_config(config)
    for marker in ('account_id = "' + ACCOUNT + '"',
                   'database_id = "' + DATABASE_ID + '"',
                   'database_name = "' + EXPORT_DATABASE_NAME + '"',
                   'name = "' + WORKER + '"',
                   'PKR_ENV = "production"',
                   'FRONTEND_URL = "https://mypkr.app"'):
        if marker not in config:
            raise Stop("STOP: production Worker/D1 identity mismatch.")
    if not os.environ.get("CLOUDFLARE_API_TOKEN"):
        raise Stop("CLOUDFLARE_API_TOKEN is missing. Add a scoped GitHub Actions secret.")
    if os.environ.get("CLOUDFLARE_ACCOUNT_ID") != ACCOUNT:
        raise Stop("Cloudflare account ID does not match reviewed production account.")
    health = command("curl", "-fsS", "--max-time", "20", HOST + "/health")
    try:
        result = json.loads(health)
    except ValueError as exc:
        raise Stop("Production Worker health response is not JSON.") from exc
    if result.get("service") != WORKER or result.get("environment") != "production":
        raise Stop("Wrong Worker environment. No changes made.")
    verify_live_storage()
    print("Production Worker, original D1 and original KV identity preflight: PASS", flush=True)


class NoProviderRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def verify_live_storage():
    token=os.environ.get("CLOUDFLARE_API_TOKEN")
    if not token:raise Stop("Protected production credential required")
    root="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT
    def read(path):
        req=urllib.request.Request(root+path,headers={"Authorization":"Bearer "+token,"Accept":"application/json","Cache-Control":"no-cache"})
        try:
            with urllib.request.build_opener(NoProviderRedirect()).open(req,timeout=25) as response:
                body=response.read(2*1024*1024+1)
                if response.status!=200 or len(body)>2*1024*1024:raise Stop("Production storage read not accepted")
                doc=json.loads(body)
                if doc.get("success") is not True or not isinstance(doc.get("result"),dict):raise Stop("Production storage read not accepted")
                return doc["result"]
        except Exception:raise Stop("Could not verify original production storage bindings") from None
    # Use values only for identity checks. Never print the settings body.
    verify_production_bindings(read("/workers/scripts/"+WORKER+"/settings"),read("/d1/database/"+DATABASE_ID))

def secret_names():
    raw = wrangler("secret", "list", "--config", "wrangler.toml")
    try:
        rows = json.loads(raw[raw.find("["):])
        return {x["name"] for x in rows if isinstance(x, dict) and "name" in x}
    except (ValueError, TypeError, KeyError) as exc:
        raise Stop("Cannot safely establish deployed secret names.") from exc


def preflight_secrets():
    names = secret_names()
    needed = {"JWT_SECRET", "GOOGLE_CLIENT_SECRET",
              "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_EMAIL"}
    missing = needed - names
    if missing:
        raise Stop("Production Worker secrets not ready: " + ", ".join(sorted(missing)))
    print("Existing push/auth secrets: PRESENT (values never read)", flush=True)



def export_backup_via_api(destination, *, open_url=None, sleep=None):
    """Official Cloudflare D1 export API fallback for Wrangler CLI failures.

    Only the reviewed account and database are targeted. The full SQL export
    is downloaded into the existing private CI temporary directory and
    independently restored/validated by preflight_backup. No URLs, HTTP
    response bodies, export data or credentials are logged.
    """
    if open_url is None:
        open_url = urllib.request.urlopen
    if sleep is None:
        sleep = time.sleep
    token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not token:
        raise Stop("Cloudflare API token absent; no export attempted.")
    endpoint = (
        "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT +
        "/d1/database/" + DATABASE_ID + "/export"
    )
    bookmark = None
    signed_url = None
    for attempt in range(90):
        payload = {"output_format": "polling"}
        if bookmark:
            payload["current_bookmark"] = bookmark
        request = urllib.request.Request(
            endpoint, method="POST", data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": "Bearer " + token,
                     "Content-Type": "application/json",
                     "Accept": "application/json"},
        )
        try:
            with open_url(request, timeout=30) as response:
                body = response.read(65536)
        except urllib.error.HTTPError as exc:
            # HTTP status codes are safe. Never print the response body.
            raise Stop("Cloudflare D1 export API returned HTTP " +
                       str(exc.code) + "; no backup or migration attempted.") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise Stop("Cloudflare D1 export API could not be reached; no migration.") from None
        try:
            doc = json.loads(body)
        except (ValueError, TypeError):
            raise Stop("Cloudflare D1 export API returned an invalid response.") from None
        if not isinstance(doc, dict) or doc.get("success") is False:
            codes = [str(item.get("code")) for item in doc.get("errors", [])
                     if isinstance(item, dict) and isinstance(item.get("code"), int)]
            raise Stop("Cloudflare D1 export API declined the operation" +
                       (" (code " + codes[0] + ")" if codes else "") +
                       "; production data unchanged.")
        item = doc.get("result")
        if not isinstance(item, dict) or item.get("type") not in (None, "export"):
            raise Stop("Unexpected D1 export result; no migration.")
        if item.get("status") == "error":
            reason = safe_export_error_class(str(item.get("error", "")))
            raise Stop("D1 export API rejected full backup: " + reason +
                       "; migration not attempted.")
        if item.get("status") == "complete":
            candidate = item.get("result")
            if isinstance(candidate, dict):
                signed_url = candidate.get("signed_url")
            break
        next_bookmark = item.get("at_bookmark") or item.get("current_bookmark")
        if not isinstance(next_bookmark, str) or not next_bookmark:
            raise Stop("D1 export API provided no polling bookmark; no migration.")
        bookmark = next_bookmark
        sleep(2)
    if not isinstance(signed_url, str):
        raise Stop("Cloudflare D1 export did not complete; migration not attempted.")
    parsed = urllib.parse.urlsplit(signed_url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise Stop("Cloudflare D1 export returned an invalid download URL; no migration.")
    # The signed download URL is returned by the authenticated, fixed Cloudflare
    # endpoint and never logged or persisted. No Bearer token is sent to it.
    max_bytes = 512 * 1024 * 1024
    total = 0
    try:
        with open_url(signed_url, timeout=60) as source:
            with destination.open("wb") as output:
                while True:
                    chunk = source.read(1024 * 1024)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        raise Stop("D1 backup exceeded the safe export size limit.")
                    output.write(chunk)
    except (urllib.error.URLError, TimeoutError, OSError):
        raise Stop("Cloudflare D1 signed export could not be downloaded; no migration.") from None
    os.chmod(destination, 0o600)
    if total < 4000:
        raise Stop("Cloudflare D1 API export is suspiciously small; no migration.")
    print("Full private D1 export downloaded through official Cloudflare API.", flush=True)


def preflight_backup(snapshot_callback=None):
    before = {table: aggregate(table) for table in
              ("settlement_transfers", "game_players")}
    # Cloudflare documents that exporting a database with ANY SQLite virtual
    # table is unsupported. Detect this read-only, never drop a live FTS table.
    virtual = remote_query(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' "
        "AND UPPER(sql) LIKE 'CREATE VIRTUAL TABLE%'")
    if len(virtual) != 1:
        raise Stop("Cannot verify remote virtual-table inventory; no export attempted.")
    if int(virtual[0]["n"] or 0) > 0:
        raise Stop("Full D1 export is unsupported because the production "
                   "database contains virtual tables. No schema was altered.")
    # Time Travel is a separate on-Cloudflare restore point (7-30 day window).
    # Never execute a destructive restore in this workflow.
    time_travel = wrangler("d1", "time-travel", "info", DB,
                           "--config", "wrangler.toml")
    bookmark_match = re.search(r"bookmark is\s+['\"]([0-9a-fA-F-]+)['\"]",
                               time_travel)
    if not bookmark_match:
        raise Stop("Cloudflare Time Travel bookmark missing; no migration.")
    print("Pre-migration D1 Time Travel bookmark:",
          bookmark_match.group(1), flush=True)
    with tempfile.TemporaryDirectory(prefix="pkr-d1-private-") as folder:
        backup = Path(folder) / "d1-export.sql"
        try:
            wrangler("d1", "export", EXPORT_DATABASE_NAME, "--config", "wrangler.toml",
                     "--remote", "--skip-confirmation", "--output", str(backup))
        except Stop:
            print("Wrangler full D1 export unavailable; trying official Cloudflare export API.", flush=True)
            export_backup_via_api(backup)
        if not backup.exists() or backup.stat().st_size < 4000:
            raise Stop("D1 export absent or suspiciously small.")
        conn = sqlite3.connect(":memory:")
        try:
            conn.executescript(backup.read_text(encoding="utf-8"))
            if conn.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise Stop("Independent D1 restore failed SQLite integrity.")
            if conn.execute("PRAGMA foreign_key_check").fetchall():
                raise Stop("Independent D1 restore contains FK violations.")
            for table, expected in before.items():
                rows = conn.execute(aggregate_sql(table)).fetchone()
                actual = tuple(int(x or 0) for x in rows)
                if actual != expected:
                    raise Stop("Restored D1 financial totals differ from live totals.")
            original=original_columns(conn)
            original_records=private_record_snapshot(conn,original)
            if snapshot_callback is not None:snapshot_callback(conn,before)
            # Rehearse this exact additive migration TWICE on the independently
            # restored production export, not only on synthetic staging rows.
            rehearse_profile_migration(conn)
            rehearse_rsvp_choice_migration(conn)
            rehearse_host_planning_migration(conn)
            rehearse_actor_audit_migration(conn)
            rehearse_history_migration(conn)
            mobile=(ROOT / MOBILE_MIGRATION).read_text(encoding='utf-8')
            conn.executescript(mobile)
            conn.executescript(mobile)
            for table in ('pkr_room_merges','pkr_room_merge_cutover','pkr_room_merge_audit','pkr_account_deletion_requests'):
                if not conn.execute('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?',(table,)).fetchone():
                    raise Stop('Mobile migration rehearsal failed.')
            rehearse_billing_migrations(conn)
            rehearse_extensions(conn)
            require_records_preserved(conn,original,original_records)
            print("Full original-record preservation and candidate SQL:",compile_candidate(conn),flush=True)
            for table, expected in before.items():
                actual = tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
                if actual != expected:
                    raise Stop("Profile migration changed a restored financial aggregate.")
            if conn.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise Stop("Rehearsed profile migration damaged SQLite integrity.")
            if conn.execute("PRAGMA foreign_key_check").fetchall():
                raise Stop("Rehearsed profile migration introduced foreign key violations.")
        finally:
            conn.close()
    print("Read-only live totals match independently restored export: PASS", flush=True)
    return before


def rehearse_profile_migration(conn):
    """Proof on a throwaway restored SQLite copy. Never writes to live D1."""
    before = {table: tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
              for table in ("settlement_transfers", "game_players")}
    before_games = int(conn.execute("SELECT COUNT(*) FROM games").fetchone()[0])
    before_members = int(conn.execute("SELECT COUNT(*) FROM event_members").fetchone()[0])
    migration = (ROOT / PROFILE_MIGRATION).read_text(encoding="utf-8")
    if "DROP TABLE" in migration.upper() or "DELETE FROM" in migration.upper():
        raise Stop("Profile migration contains destructive SQL. STOP.")
    conn.executescript(migration)
    conn.executescript(migration)
    columns = {r[1] for r in conn.execute("PRAGMA table_info(room_player_profiles)")}
    if not PROFILE_COLUMNS.issubset(columns):
        raise Stop("Rehearsed profile migration is missing required fields.")
    for table, expected in before.items():
        actual = tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
        if actual != expected:
            raise Stop("Profile migration altered a restored financial ledger.")
    if (int(conn.execute("SELECT COUNT(*) FROM games").fetchone()[0]) != before_games
            or int(conn.execute("SELECT COUNT(*) FROM event_members").fetchone()[0]) != before_members):
        raise Stop("Profile migration altered restored game or member rows.")
    return True


def rehearse_rsvp_choice_migration(conn):
    """Rehearse one additive RSVP field on restored D1; never write to live D1."""
    columns = {r[1] for r in conn.execute("PRAGMA table_info(game_rsvp_guests)")}
    expected = {"id", "game_id", "display_name", "status",
                "arrival_option", "seat_number", "edit_token_hash"}
    if not expected.issubset(columns):
        raise Stop("RSVP production schema differs from reviewed constraints.")
    before = conn.execute("SELECT COUNT(*) FROM game_rsvp_guests").fetchone()[0]
    if "choice_value" not in columns:
        sql = (ROOT / RSVP_CUSTOM_MIGRATION).read_text(encoding="utf-8")
        if "DROP " in sql.upper() or "DELETE " in sql.upper() or "UPDATE " in sql.upper():
            raise Stop("RSVP additive migration contains unexpected destructive SQL.")
        conn.executescript(sql)
    after_columns = {r[1] for r in conn.execute("PRAGMA table_info(game_rsvp_guests)")}
    after = conn.execute("SELECT COUNT(*) FROM game_rsvp_guests").fetchone()[0]
    if "choice_value" not in after_columns or before != after:
        raise Stop("Rehearsed RSVP migration changed existing guest records.")
    # SQLite still enforces the original yes/no and seat restrictions.
    sql_text = next((r[0] or "" for r in conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='game_rsvp_guests'")), "")
    if "status IN ('yes','no')" not in sql_text or "arrival_option = 'not-coming'" not in sql_text:
        raise Stop("Rehearsed RSVP schema no longer enforces original attendance constraints.")
    return True


def rehearse_host_planning_migration(conn):
    """Rehearse the isolated, additive planning schema on the private restored copy."""
    migration = (ROOT / HOST_PLANNING_MIGRATION).read_text(encoding="utf-8")
    before = {table: tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
              for table in ("settlement_transfers", "game_players")}
    counts = {table: conn.execute("SELECT COUNT(*) FROM " + table).fetchone()[0]
              for table in ("games", "event_members", "events", "users")}
    conn.executescript(migration)
    conn.executescript(migration)
    columns = {row[1] for row in conn.execute("PRAGMA table_info(host_planning_records)")}
    if columns != HOST_PLANNING_COLUMNS:
        raise Stop("Rehearsed host planning schema does not match the reviewed schema.")
    if any(tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone()) != expected
           for table, expected in before.items()):
        raise Stop("Planning migration changed restored financial aggregates.")
    if any(conn.execute("SELECT COUNT(*) FROM " + table).fetchone()[0] != expected
           for table, expected in counts.items()):
        raise Stop("Planning migration changed existing restored record counts.")
    return True


def rehearse_actor_audit_migration(conn):
    """Add triggers only on the private restore; do not backfill invented actors."""
    before = {table: tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
              for table in ("settlement_transfers", "game_players")}
    counts = {table: conn.execute("SELECT COUNT(*) FROM " + table).fetchone()[0]
              for table in ("games", "events", "event_members", "users", "settlements")}
    migration = (ROOT / ACTOR_AUDIT_MIGRATION).read_text(encoding="utf-8")
    conn.executescript(migration)
    conn.executescript(migration)
    for table, columns in ACTOR_AUDIT_TABLES.items():
        if {r[1] for r in conn.execute("PRAGMA table_info(" + table + ")")} != columns:
            raise Stop("Actor audit schema mismatch on restored database.")
    triggers = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pkr_actor_%'")}
    if triggers != ACTOR_AUDIT_TRIGGERS:
        raise Stop("Actor audit triggers incomplete on restored database.")
    if conn.execute("SELECT COUNT(*) FROM pkr_financial_write_context").fetchone()[0]:
        raise Stop("Unexpected persistent financial audit context.")
    if any(tuple(int(x or 0) for x in conn.execute(aggregate_sql(t)).fetchone()) != v for t,v in before.items()):
        raise Stop("Actor audit migration altered restored financial balances.")
    if any(conn.execute("SELECT COUNT(*) FROM " + t).fetchone()[0] != v for t,v in counts.items()):
        raise Stop("Actor audit migration altered restored record counts.")
    return True


def actor_audit_schema_state():
    states = []
    for table, required in ACTOR_AUDIT_TABLES.items():
        columns = {r["name"] for r in remote_query("SELECT name FROM pragma_table_info('" + table + "')")}
        if columns and columns != required:
            raise Stop("Unexpected financial actor schema. Stop deployment.")
        states.append(bool(columns))
    triggers = {r["name"] for r in remote_query("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pkr_actor_%'")}
    if not any(states) and not triggers:
        return False
    if not all(states) or triggers != ACTOR_AUDIT_TRIGGERS:
        raise Stop("Partial actor audit schema; investigate before deployment.")
    if remote_query("SELECT COUNT(*) AS n FROM pkr_financial_write_context")[0]["n"]:
        raise Stop("Persistent actor context found; investigate before deployment.")
    return True


def rehearse_history_migration(conn):
    before = {table: tuple(int(x or 0) for x in conn.execute(aggregate_sql(table)).fetchone())
              for table in ("settlement_transfers", "game_players")}
    counts = {table: conn.execute("SELECT COUNT(*) FROM " + table).fetchone()[0]
              for table in ("games", "events", "event_members", "users", "settlements")}
    migration = (ROOT / HISTORY_MIGRATION).read_text(encoding="utf-8")
    conn.executescript(migration)
    conn.executescript(migration)
    if {r[1] for r in conn.execute("PRAGMA table_info(pkr_historical_imports)")} != HISTORY_COLUMNS:
        raise Stop("Historical import schema mismatch.")
    if {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pkr_history_%'")} != HISTORY_TRIGGERS:
        raise Stop("Historical protection triggers incomplete.")
    if any(tuple(int(x or 0) for x in conn.execute(aggregate_sql(t)).fetchone()) != v for t,v in before.items()):
        raise Stop("Historical migration changed financial balances.")
    if any(conn.execute("SELECT COUNT(*) FROM " + t).fetchone()[0] != v for t,v in counts.items()):
        raise Stop("Historical migration changed existing record counts.")
    return True


def history_schema_state():
    columns = {r["name"] for r in remote_query("SELECT name FROM pragma_table_info('pkr_historical_imports')")}
    triggers = {r["name"] for r in remote_query("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pkr_history_%'")}
    if not columns and not triggers:
        return False
    if columns != HISTORY_COLUMNS or triggers != HISTORY_TRIGGERS:
        raise Stop("Partial historical import schema; investigate before deployment.")
    return True


def host_planning_schema_state():
    rows = remote_query("SELECT name FROM pragma_table_info('host_planning_records')")
    columns = {row["name"] for row in rows}
    if columns and columns != HOST_PLANNING_COLUMNS:
        raise Stop("Unexpected host planning schema; no Worker deployment.")
    return bool(columns)


def rsvp_choice_schema_state():
    """Read-only column presence check before deploying the new Worker."""
    rows = remote_query("SELECT name FROM pragma_table_info('game_rsvp_guests')")
    columns = {r["name"] for r in rows}
    required = {"id", "game_id", "status", "arrival_option", "seat_number"}
    if not required.issubset(columns):
        raise Stop("Production RSVP schema missing reviewed columns; no Worker deployment.")
    return "choice_value" in columns


def profile_schema_state():
    """Distinguish absent from partially applied schema before deployment."""
    rows = remote_query("SELECT name FROM pragma_table_info('room_player_profiles')")
    columns = {row["name"] for row in rows}
    if not columns:
        return False
    if not PROFILE_COLUMNS.issubset(columns):
        raise Stop("Partial room-player profile schema; no Worker deployment.")
    return True


def verify_profile_schema():
    if not profile_schema_state():
        raise Stop("Room-player profile migration missing after application.")
    print("Room-scoped player profile D1 schema: PRESENT", flush=True)


def verify_schema():
    rows = remote_query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN "
        "('settlement_notification_settings','settlement_confirmation_events')")
    names = {r["name"] for r in rows}
    expected = {"settlement_notification_settings", "settlement_confirmation_events"}
    if names != expected:
        raise Stop("Settlement V2 migration incomplete; no Worker activation.")
    print("Settlement V2 D1 tables: PRESENT", flush=True)


def pre_migration_schema():
    rows = remote_query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN "
        "('settlement_notification_settings','settlement_confirmation_events')")
    names = {r["name"] for r in rows}
    both = {"settlement_notification_settings", "settlement_confirmation_events"}
    if names and names != both:
        raise Stop("Partial existing migration; review before proceeding.")
    return names == both


def check_api_route(*, attempts=24, delay_seconds=5):
    """Allow new Cloudflare Worker versions to propagate before final sign-off.

    Never treat a 404 as success; a timeout still halts feature activation and
    historical-payment reconciliation. The route must authenticate before
    checking that the synthetic game identifier does not exist.
    """
    for attempt in range(attempts):
        status = command("curl", "-sS", "--max-time", "20",
                         "-o", "/dev/null", "-w", "%{http_code}",
                         "-H", "Cache-Control: no-cache",
                         HOST + "/games/production-route-probe/settlement-control").strip()
        if status == "401":
            payload = command("curl", "-fsS", "--max-time", "20",
                              "-H", "Cache-Control: no-cache", HOST + "/health")
            try:
                health = json.loads(payload)
            except ValueError as exc:
                raise Stop("Production health response invalid; refusing activation.") from exc
            if (health.get("release") == "settlement-v2-github-20261028"
                    and health.get("environment") == "production"
                    and (health.get("features") or {}).get("settlement_v2") is True
                    and (health.get("features") or {}).get("financial_actor_audit") is True
                    and (health.get("features") or {}).get("historical_import") is True):
                print("Production Settlement V2 authenticated route and release: PASS",
                      flush=True)
                return
        if attempt + 1 < attempts:
            time.sleep(delay_seconds)
    raise Stop("Production Settlement V2 route/release failed authenticated readiness; "
               "last route HTTP " + status + ". Later feature and payment steps halted.")


def check_profile_route(*, attempts=12, delay_seconds=5):
    """Auth-only smoke test. No personal data or D1 row is accessed."""
    status = "unknown"
    for attempt in range(attempts):
        status = command("curl", "-sS", "--max-time", "20",
                         "-o", "/dev/null", "-w", "%{http_code}",
                         "-H", "Cache-Control: no-cache",
                         HOST + "/events/pkr-release-probe-only/profiles").strip()
        if status == "401":
            print("Authenticated room profile route: PRESENT (401 without token)", flush=True)
            return
        if attempt + 1 < attempts:
            time.sleep(delay_seconds)
    raise Stop("Production profile route did not activate; last HTTP " + status)


def mobile_schema_state():
    expected={
        "pkr_room_merges":"table", "pkr_room_merge_cutover":"table",
        "pkr_room_merge_audit":"table", "pkr_account_deletion_requests":"table",
        "idx_pkr_room_merge_audit":"index", "idx_pkr_deletion_open":"index",
        "idx_pkr_deletion_user":"index",
    }
    rows=remote_query("SELECT name,type FROM sqlite_master WHERE name IN ("+
                      ",".join("'"+name+"'" for name in expected)+")")
    actual={row["name"]:row["type"] for row in rows}
    if any(expected.get(name)!=kind for name,kind in actual.items()):
        raise Stop("Mobile migration contains incompatible schema objects.")
    return actual==expected


BILLING_COLUMNS = {
    "pkr_billing_checkout_attempts": ("user_id","attempt_id","plan","price_id","customer_id","created_at","session_id"),
    "pkr_billing_lifecycle_locks": ("user_id","token","lease_until"),
    "pkr_billing_event_receipts": ("event_id","user_id","event_type","processed_at","lease_token"),
}

def billing_schema_state(query):
    # Verify names, exact column shape, primary keys, and uniqueness before use.
    # No destructive repairs if a partially applied schema is incompatible.
    expected={name:"table" for name in BILLING_COLUMNS}
    expected["idx_pkr_billing_receipts_user"]="index"
    names=",".join("'"+name+"'" for name in expected)
    actual={row["name"]:row["type"] for row in query("SELECT name,type FROM sqlite_master WHERE name IN ("+names+")")}
    if any(expected.get(name)!=kind for name,kind in actual.items()):
        raise Stop("Billing schema contains incompatible objects.")
    unique={"pkr_billing_checkout_attempts":{("user_id",),("attempt_id",),("session_id",)},
            "pkr_billing_lifecycle_locks":{("user_id",)},"pkr_billing_event_receipts":{("event_id",)}}
    for table,columns in BILLING_COLUMNS.items():
        if table not in actual: continue
        info=query("PRAGMA table_info('"+table+"')")
        if tuple(row["name"] for row in info)!=columns or not info or info[0]["pk"]!=1:
            raise Stop("Billing table columns or primary key differ.")
        found=set()
        for idx in query("PRAGMA index_list('"+table+"')"):
            if idx["unique"]!=1 or idx.get("partial",0)!=0: continue
            name=idx["name"].replace("'","''")
            found.add(tuple(row["name"] for row in query("PRAGMA index_info('"+name+"')")))
        if not unique[table]<=found:
            raise Stop("Billing table uniqueness constraints missing.")
        foreign=query("PRAGMA foreign_key_list('"+table+"')")
        if not any(row["table"]=="users" and row["from"]=="user_id" and row["to"]=="id" and row["on_delete"].upper()=="CASCADE" for row in foreign):
            raise Stop("Billing table user foreign key missing.")
    return actual==expected

def rehearse_billing_migrations(conn):
    query=lambda sql:[dict(zip([c[0] for c in cursor.description],row)) for cursor in [conn.execute(sql)] for row in cursor.fetchall()]
    before=conn.execute("SELECT id,plan,stripe_customer_id,stripe_subscription_id,plan_expires_at FROM users ORDER BY id").fetchall()
    billing_schema_state(query)
    for name in BILLING_MIGRATIONS:
        sql=(ROOT/name).read_text(encoding="utf-8")
        conn.executescript(sql)
        conn.executescript(sql)
    if not billing_schema_state(query):
        raise Stop("Billing migration rehearsal incomplete.")
    if conn.execute("SELECT id,plan,stripe_customer_id,stripe_subscription_id,plan_expires_at FROM users ORDER BY id").fetchall()!=before:
        raise Stop("Billing rehearsal changed existing entitlements.")

def restored_extensions(path):
    # Full private export after all older required migrations are present.
    # No signed URLs, SQL dumps, digests of customer rows or private data retained.
    try:
        wrangler("d1","export",EXPORT_DATABASE_NAME,"--config","wrangler.toml","--remote","--skip-confirmation","--output",str(path))
    except Stop:
        path.unlink(missing_ok=True)
        export_backup_via_api(path)
    if not path.is_file() or path.is_symlink() or not 4000<path.stat().st_size<512*1024*1024:
        raise Stop("Full private extension backup unavailable")
    path.chmod(0o600)
    db=sqlite3.connect(":memory:")
    try:
        db.executescript(path.read_text(encoding="utf-8"))
        if db.execute("PRAGMA quick_check").fetchone()[0]!="ok" or db.execute("PRAGMA foreign_key_check").fetchall():
            raise Stop("Independent production extension restore failed")
        return db
    except Exception:
        db.close();raise
    finally:path.unlink(missing_ok=True)

def apply_extension_schema(expected_commit):
    # Additional explicit approval of the new schema under the existing
    # protected commercial gate. No feature flags or invitation policy changed.
    if os.environ.get("PKR_PRODUCTION_EXTENSION_SCHEMA_APPROVED_SHA")!=expected_commit:
        raise Stop("Exact production extension schema approval required before any new migration")
    verify_target();verify_live_storage()
    original=preservation_baseline(remote_query)
    financial={t:aggregate(t) for t in ("settlement_transfers","game_players")}
    with tempfile.TemporaryDirectory(prefix="pkr-production-extension-private-") as folder:
        path=Path(folder)
        bookmark=wrangler("d1","time-travel","info",DB,"--config","wrangler.toml")
        if not re.search(r"bookmark is\s+['\"]([0-9a-fA-F-]+)['\"]",bookmark):
            raise Stop("Independent production recovery bookmark required")
        before=restored_extensions(path/"before.sql")
        try:
            counts={t:before.execute('SELECT COUNT(*) FROM "'+t+'"').fetchone()[0] for t in original["tables"]}
            if counts!=original["counts"]:raise Stop("Private export count mismatch")
            plan=rehearse_extensions(before)
        finally:before.close()
        check_preservation(remote_query,original)
        if {t:aggregate(t) for t in financial}!=financial:raise Stop("Financial records changed; maintenance window required")
        for name in plan["missing"]:
            if command("git","ls-remote","origin","refs/heads/main").strip().split()!=[expected_commit,"refs/heads/main"]:
                raise Stop("Main moved during extension review")
            if extension_digest(name)!=plan["digests"][name]:raise Stop("Reviewed extension migration digest changed")
            check_preservation(remote_query,original)
            wrangler("d1","execute",DB,"--config","wrangler.toml","--remote","--file","migrations/"+name)
            check_preservation(remote_query,original)
            if {t:aggregate(t) for t in financial}!=financial:raise Stop("Financial aggregate drift; stop without retry")
        after=restored_extensions(path/"after.sql")
        try:verify_extensions(after,plan)
        finally:after.close()
    check_preservation(remote_query,original)
    verify_live_storage()
    print("Reviewed production extension schema and all original private records verified; feature activation unchanged.",flush=True)

def activate_reviewed_invitation_policy(expected_commit):
    # Prior extension rehearsal has verified all three schemas. Only the
    # single invitation policy bit may change.
    release_vars(expected_commit,os.environ)
    verify_target();verify_live_storage()
    if command("git","ls-remote","origin","refs/heads/main").strip().split()!=[expected_commit,"refs/heads/main"]:
        raise Stop("Main moved before policy approval")
    original=preservation_baseline(remote_query)
    financial={t:aggregate(t) for t in ("settlement_transfers","game_players")}
    with tempfile.TemporaryDirectory(prefix="pkr-private-policy-") as folder:
        path=Path(folder)
        before=restored_extensions(path/"before.sql")
        try:
            plan=rehearse_extensions(before)
            if plan["missing"]:raise Stop("Extension schema missing")
            baseline=policy_snapshot(before)
        finally:before.close()
        check_preservation(remote_query,original)
        if {t:aggregate(t) for t in financial}!=financial:raise Stop("Financial records changed before policy approval")
        if remote_query("SELECT id,enabled FROM pkr_invitation_policy")!=[{"id":1,"enabled":baseline["policy"]}]:
            raise Stop("Invitation policy changed during review")
        if baseline["policy"]==0:
            if command("git","ls-remote","origin","refs/heads/main").strip().split()!=[expected_commit,"refs/heads/main"]:
                raise Stop("Main moved before activation")
            wrangler("d1","execute",DB,"--config","wrangler.toml","--remote","--command","UPDATE pkr_invitation_policy SET enabled=1 WHERE id=1 AND enabled=0")
        after=restored_extensions(path/"after.sql")
        try:verify_policy_activation(after,baseline)
        finally:after.close()
    check_preservation(remote_query,original)
    if {t:aggregate(t) for t in financial}!=financial:raise Stop("Financial data changed during policy activation")
    print("Approved invitation policy and all other original records verified.",flush=True)

def main():
    expected_commit=os.environ.get("PKR_EXPECTED_RELEASE_COMMIT","")
    if not re.fullmatch(r"[a-f0-9]{40}",expected_commit) or command("git","rev-parse","HEAD").strip()!=expected_commit:
        raise Stop("Exact reviewed production commit is required.")
    if command("git","status","--porcelain","--untracked-files=no").strip():
        raise Stop("Production checkout contains unreviewed tracked changes.")
    if (os.environ.get("GITHUB_REPOSITORY")!="jeemit1-art/pkr-reloaded" or
        os.environ.get("GITHUB_REF")!="refs/heads/main" or
        os.environ.get("GITHUB_REF_PROTECTED")!="true" or
        os.environ.get("GITHUB_SHA")!=expected_commit or
        command("git","ls-remote","origin","refs/heads/main").strip().split()!=[expected_commit,"refs/heads/main"]):
        raise Stop("Protected current PKR main required before any production schema change.")
    if os.environ.get("PKR_PRODUCTION_EXTENSION_SCHEMA_APPROVED_SHA")!=expected_commit:
        raise Stop("Exact production extension schema approval required before any production mutation")
    from production_preservation_m0 import require_gate
    require_gate(os.environ)
    feature_vars=release_vars(expected_commit,os.environ)
    verify_target()
    preflight_secrets()
    if 'PKR_CONTACT_KEY' not in secret_names():raise Stop('Existing private contact credential missing')
    existing=preservation_baseline(remote_query)
    before = preflight_backup()
    check_preservation(remote_query,existing)
    applied = pre_migration_schema()
    # Recheck totals immediately before the additive D1 schema change.
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial data changed since snapshot; retry in a quiet window.")
    if not applied:
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", MIGRATION)
        print("Additive Settlement V2 migration applied.", flush=True)
    else:
        print("Settlement V2 tables already exist; skipping schema migration.")
    verify_schema()
    # Profiles are strictly additive and require a real database table BEFORE
    # the new public frontend and authenticated Worker routes can be released.
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during settlement migration; halted.")
    already_profiles = profile_schema_state()
    if not already_profiles:
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", PROFILE_MIGRATION)
        print("Additive room-player profile migration applied.", flush=True)
    else:
        print("Room-player profile migration already applied; skipping.", flush=True)
    verify_profile_schema()
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during profile migration; halted.")
    # New RSVP routes read choice_value. The original table has a strict
    # yes/no CHECK; add only the nullable reply column before Worker code
    # can be published, preserving rows and all database constraints.
    if not rsvp_choice_schema_state():
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", RSVP_CUSTOM_MIGRATION)
        print("Additive RSVP choice column applied.", flush=True)
    else:
        print("RSVP choice column already present; skipping migration.", flush=True)
    if not rsvp_choice_schema_state():
        raise Stop("RSVP choice column missing after migration; no Worker deployment.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during RSVP schema upgrade; halted.")
    # Add only private planning storage after the production restore rehearsal.
    if not host_planning_schema_state():
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", HOST_PLANNING_MIGRATION)
    if not host_planning_schema_state():
        raise Stop("Host planning schema absent; no Worker deployment.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during planning schema upgrade; halted.")
    print("Host planning D1 schema: PRESENT", flush=True)
    if not actor_audit_schema_state():
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", ACTOR_AUDIT_MIGRATION)
    if not actor_audit_schema_state():
        raise Stop("Actor audit schema absent; no Worker deployment.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during actor audit migration; halted.")
    print("Financial actor audit schema: PRESENT", flush=True)
    if not history_schema_state():
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote",
                 "--file", HISTORY_MIGRATION)
    if not history_schema_state():
        raise Stop("Historical import schema absent; no Worker deployment.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during history migration; halted.")
    print("Historical import schema: PRESENT", flush=True)
    # Additive privacy and indexed alias tables. Alias cutover is separate.
    if not mobile_schema_state():
        wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote", "--file", MOBILE_MIGRATION)
    else:
        print("Mobile schema already present; skipping migration.",flush=True)
    if not mobile_schema_state():
        raise Stop("Mobile migration schema incomplete; Worker not deployed.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during mobile schema upgrade; halted.")
    # Both billing tables are required by the candidate webhook route, even
    # when new checkout stays disabled. Never deploy against missing schema.
    if not billing_schema_state(remote_query):
        for name in BILLING_MIGRATIONS:
            wrangler("d1", "execute", DB, "--config", "wrangler.toml", "--remote", "--file", name)
    if not billing_schema_state(remote_query):
        raise Stop("Billing schema incomplete; Worker not deployed.")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial aggregates changed during billing schema upgrade; halted.")
    apply_extension_schema(expected_commit)
    activate_reviewed_invitation_policy(expected_commit)
    check_preservation(remote_query,existing)
    verify_live_storage()
    # Refuse an outdated queued release before touching Worker code.
    if command("git","ls-remote","origin","refs/heads/main").strip().split()!=[expected_commit,"refs/heads/main"]:
        raise Stop("A newer main head exists; re-review before deployment.")
    # Deploy only after schema check; preserve vars set in Cloudflare dashboard.
    wrangler("deploy", "--config", "wrangler.toml", "--keep-vars",
             "--var", "PKR_RELEASE_COMMIT:"+expected_commit,
             "--var", "PKR_STRIPE_NEW_CHECKOUT_V1:0",
             *(arg for k,v in feature_vars.items() for arg in ("--var",k+":"+v)))
    print("Production Worker deployed.", flush=True)
    # A prior disabled flag can exist; explicitly activate the reviewed release.
    wrangler("secret", "put", "PKR_SETTLEMENT_V2",
             "--config", "wrangler.toml", stdin="1\n")
    print("Settlement V2 secret configured.", flush=True)
    check_api_route()
    check_profile_route()
    command(sys.executable, "scripts/check-commercial-release.py", "--production-health")
    if {t: aggregate(t) for t in before} != before:
        raise Stop("Financial totals changed during deployment; investigate.")
    check_preservation(remote_query,existing)
    verify_live_storage()
    print("Original production D1/KV and existing account/game/financial record counts preserved.",flush=True)
    print("PRODUCTION SETTLEMENT V2 ROLLOUT: PASS.", flush=True)
    print("No legacy payments were reclassified by this workflow.", flush=True)
    print("Remaining: signed-in payer/recipient notification UAT.", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, subprocess.TimeoutExpired, sqlite3.Error) as exc:
        print("DEPLOYMENT STOPPED:", str(exc), file=sys.stderr, flush=True)
        sys.exit(1)
