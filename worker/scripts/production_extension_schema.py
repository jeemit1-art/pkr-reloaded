"""Reviewed production schema extensions. Pure private SQLite rehearsal only.
No network, provider access, migration execution against live D1, or feature activation."""
from pathlib import Path
import hashlib
import sqlite3
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved,compile_candidate,require
from invitation_migration_rehearsal import inventory,verify_integrity,TABLES as INVITATION_TABLES,REPLACED

ROOT=Path(__file__).resolve().parents[1]
# Exact existing approved extension set plus later additive application
# migrations. Installation is separately gated by the reviewed release SHA;
# presence of an empty device table does not authorise the staging-only flag.
EXPECTED_TABLES={
    "20261227_invitation_system.sql": INVITATION_TABLES,
    "20261229_club_coordination.sql": {"pkr_club_announcements","pkr_club_meal_choices"},
    "20261229_tournament_advanced.sql": {"pkr_tournament_advanced_snapshots","pkr_tournament_action_clock"},
    "20261230_notification_delivery.sql": {"pkr_notification_delivery_daily","pkr_reminder_dispatch"},
    "20261231_payment_history.sql": {"pkr_payment_event_details"},
    "20261231_payment_reminder_history.sql": {"pkr_payment_reminder_observations"},
    "20270101_member_lifecycle_audit.sql": {"pkr_member_audit_policy","pkr_member_audit_context","pkr_member_audit_events"},
    "20270102_approved_devices.sql": {"pkr_approved_devices"},
}
MIGRATIONS=tuple(EXPECTED_TABLES)
FIXTURE=ROOT/"tests/fixtures/hosting-parity-production-schema.sql"

def sql(name):
    require(name in MIGRATIONS,"Unreviewed extension migration")
    return (ROOT/"migrations"/name).read_text(encoding="utf-8")

def digest(name):
    require(name in MIGRATIONS,"Unreviewed extension migration")
    return hashlib.sha256((ROOT/"migrations"/name).read_bytes()).hexdigest()

def contract():
    """Derive exact new object definitions from committed migration SQL and
    the reviewed metadata-only production baseline, never customer records."""
    db=sqlite3.connect(":memory:")
    try:
        db.executescript(FIXTURE.read_text(encoding="utf-8"))
        result=[]
        for name in MIGRATIONS:
            before=inventory(db)
            db.executescript(sql(name))
            after=inventory(db)
            added=set(after)-set(before)
            changed={k for k in before if before[k]!=after.get(k)}
            expected_change={REPLACED} if name==MIGRATIONS[0] else set()
            require(changed==expected_change and bool(added),"Unexpected extension migration contract")
            tables={k for k in added if after[k][0]=="table"}
            require(tables==EXPECTED_TABLES[name],"Unexpected migration table scope")
            result.append((name,{k:after[k] for k in added},{k:before[k] for k in changed},{k:after[k] for k in changed},tables))
        return result
    finally:db.close()

def valid_policy(db,initial=False):
    rows=db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()
    require(rows==[(1,0)] or (not initial and rows==[(1,1)]),"Unexpected invitation policy; no activation or reset")

def valid_membership_policy(db,initial=False):
    rows=[tuple(row) for row in db.execute("SELECT id,enabled FROM pkr_member_audit_policy")]
    require(rows==[(1,0)] or (not initial and rows==[(1,1)]),"Unexpected membership audit policy; no activation or reset")
    require(db.execute("SELECT COUNT(*) FROM pkr_member_audit_context").fetchone()[0]==0,"Unexpected retained membership mutation context")

def rehearse(db,compile_sql=True):
    """Plan only fully absent migrations; reject partial or modified objects.
    Returns exact local before/after inventory and private record hashes for
    later independent restore comparison. Never persist or print row hashes."""
    verify_integrity(db)
    original=inventory(db)
    cols=original_columns(db);records=private_record_snapshot(db,cols)
    missing=[];new_tables=set()
    for name,added,prior,changed,tables in contract():
        before=inventory(db);present=set(added)&set(before)
        if present:
            require(present==set(added) and all(before[k]==v for k,v in {**added,**changed}.items()),
                    "Partial or modified extension schema; review before any production migration")
            if name==MIGRATIONS[0]:valid_policy(db)
            if name=="20270101_member_lifecycle_audit.sql":valid_membership_policy(db)
            continue
        require(all(before.get(k)==v for k,v in prior.items()),"Reviewed original RSVP trigger differs")
        missing.append(name);new_tables|=tables
        expected={**before,**added,**changed}
        for _ in range(2):
            db.executescript(sql(name))
            require(inventory(db)==expected,"Unexpected schema change during extension rehearsal")
            verify_integrity(db);require_records_preserved(db,cols,records)
        if name==MIGRATIONS[0]:valid_policy(db,True)
        if name=="20270101_member_lifecycle_audit.sql":valid_membership_policy(db,True)
        require(all(db.execute('SELECT COUNT(*) FROM "'+t+'"').fetchone()[0]==0 for t in tables-{"pkr_invitation_policy","pkr_member_audit_policy"}),"Unexpected new extension records")
    result=inventory(db)
    if compile_sql:compile_candidate(db)
    require_records_preserved(db,cols,records)
    verify_integrity(db)
    return {"missing":tuple(missing),"digests":{n:digest(n) for n in missing},"original_schema":original,"expected_schema":result,
            "columns":cols,"records":records,"new_tables":new_tables}

def verify_restored(db,plan):
    verify_integrity(db)
    require(inventory(db)==plan["expected_schema"],"Hosted extension schema differs from exact rehearsal")
    require_records_preserved(db,plan["columns"],plan["records"])
    if "pkr_invitation_policy" in plan["new_tables"]:valid_policy(db,True)
    if "pkr_member_audit_policy" in plan["new_tables"]:valid_membership_policy(db,True)
    require(all(db.execute('SELECT COUNT(*) FROM "'+t+'"').fetchone()[0]==0 for t in plan["new_tables"]-{"pkr_invitation_policy","pkr_member_audit_policy"}),"New extension records appeared during migration")
    compile_candidate(db)
