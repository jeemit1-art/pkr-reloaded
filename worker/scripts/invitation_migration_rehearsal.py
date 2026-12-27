"""Credential-free rehearsal of the exact invitation schema; no remote writes."""
from pathlib import Path
import hashlib
import sqlite3
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved,compile_candidate,require

ROOT=Path(__file__).resolve().parents[1]
MIGRATION=ROOT/"migrations/20261227_invitation_system.sql"
POLICY="pkr_invitation_policy"
TABLES={"pkr_invitation_policy","pkr_invitations","pkr_invitation_claims","pkr_game_invite_access","pkr_invitation_activity","pkr_invitation_phone_accounts","pkr_invitation_phone_claims"}
REPLACED="trg_phone_rsvp_link_valid"
def inventory(db):
    return {r[0]:(r[1]," ".join(r[2].split())) for r in db.execute(
        "SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")}
def migration_digest():
    return hashlib.sha256(MIGRATION.read_bytes()).hexdigest()
def verify_integrity(db):
    require(db.execute("PRAGMA quick_check").fetchone()[0]=="ok","Private invitation restore integrity failed")
    require(not db.execute("PRAGMA foreign_key_check").fetchall(),"Private invitation restore has invalid foreign keys")
def rehearse(db):
    """Returns metadata and counts only. Original private row hashes stay in process memory."""
    verify_integrity(db)
    baseline=inventory(db)
    require(not TABLES.intersection(baseline),"Invitation schema already present; review before migrating")
    require(baseline.get(REPLACED,("",))[0]=="trigger","Missing original RSVP identity guard")
    columns=original_columns(db);before=private_record_snapshot(db,columns)
    first=None
    for _ in range(2):
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        after=inventory(db)
        require(set(baseline)<=set(after),"Original schema object missing")
        require(all(after[n]==v for n,v in baseline.items() if n!=REPLACED),"Unexpected original schema change")
        require(after[REPLACED][0]=="trigger" and after[REPLACED]!=baseline[REPLACED],"Expected reviewed RSVP trigger replacement missing")
        new=set(after)-set(baseline)
        require(TABLES=={n for n in new if after[n][0]=="table"},"Unexpected invitation table inventory")
        require(all(n in TABLES or n.startswith(("pkr_invite","pkr_invitation","pkr_phone","idx_pkr_")) for n in new),"Unexpected migration object")
        require(db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()==[(1,0)],"Migration must remain disabled")
        require(all(db.execute('SELECT count(*) FROM "'+name+'"').fetchone()[0]==0 for name in TABLES-{POLICY}),"Unexpected pre-existing invitation records")
        require_records_preserved(db,columns,before)
        verify_integrity(db)
        expected={n:after[n] for n in new|{REPLACED}}
        if first is not None:require(first==expected,"Migration not idempotent")
        first=expected
    return first
