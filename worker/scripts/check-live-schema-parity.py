#!/usr/bin/env python3
"""Metadata-only rehearsals of current candidate, never any remote writes."""
from pathlib import Path
import sqlite3
from hosting_parity_guard import compile_candidate,original_columns,private_record_snapshot,require_records_preserved
from invitation_migration_rehearsal import rehearse,verify_integrity
ROOT=Path(__file__).resolve().parents[1]
for profile in ("staging","production"):
    db=sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript((ROOT/"tests/fixtures"/("hosting-parity-"+profile+"-schema.sql")).read_text())
    # Seed a representative existing user, game and financial record; the
    # reviewed billing migrations may add tables but cannot alter old records.
    db.execute("INSERT INTO users(id,google_sub,email,name,plan) VALUES(?,?,?,?,?)",("u","synthetic","u@example.invalid","Synthetic","lifetime"))
    db.execute("INSERT INTO events(id,name,host_id,buy_in) VALUES(?,?,?,?)",("e","Synthetic","u",2000))
    db.execute("INSERT INTO event_members(event_id,user_id,role) VALUES(?,?,?)",("e","u","host"))
    db.execute("INSERT INTO games(id,event_id,scheduled_at) VALUES(?,?,?)",("g","e",1234567890))
    db.execute("INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,cashout) VALUES(?,?,?,?,?,?)",("g","u","Synthetic",1,2000,1900))
    original=original_columns(db)
    before=private_record_snapshot(db,original)
    # Original observed metadata remains unmodified. Only disposable copies are upgraded.
    rehearse(db)
    # Disposable rehearsal only; hosted databases untouched.
    for _ in range(2):
        db.executescript((ROOT/'migrations/20261229_club_coordination.sql').read_text())
        db.executescript((ROOT/'migrations/20261229_tournament_advanced.sql').read_text())
        # Additive Batch 1 migrations on disposable copies only. No live flags
        # are enabled and no historical event metadata is fabricated.
        for name in ('20261230_notification_delivery.sql','20261231_payment_history.sql','20261231_payment_reminder_history.sql', '20270101_member_lifecycle_audit.sql', '20270102_approved_devices.sql'):
            db.executescript((ROOT/'migrations'/name).read_text())
        for table in ('pkr_notification_delivery_daily','pkr_reminder_dispatch','pkr_payment_event_details','pkr_payment_reminder_observations','pkr_member_audit_events','pkr_member_audit_context','pkr_approved_devices'):
            assert db.execute('SELECT COUNT(*) FROM '+table).fetchone()[0]==0, 'Migration must not fabricate history: '+table
        assert db.execute('SELECT id,enabled FROM pkr_member_audit_policy').fetchall()==[(1,0)]
        require_records_preserved(db,original,before)
        verify_integrity(db)
    require_records_preserved(db,original,before)
    print(profile+' disposable invitation migration and original-record preservation:',compile_candidate(db,True))
    for _ in range(2):
        for name in ("20261225_billing_checkout_attempts.sql","20261225_billing_lifecycle.sql"):
            db.executescript((ROOT/"migrations"/name).read_text())
        require_records_preserved(db,original,before)
    print(profile+" disposable billing migration and original-record preservation:",compile_candidate(db))
    db.close()
