#!/usr/bin/env python3
import sqlite3,time,unittest,tempfile
from pathlib import Path
import production_preservation_m0 as m
class M0(unittest.TestCase):
    def setup_db(self):
        db=sqlite3.connect(":memory:")
        for table in ("users","events","event_members","games","game_players","settlement_transfers","settlements","hands"):
            db.execute("CREATE TABLE "+table+"(id TEXT PRIMARY KEY,amount INTEGER)")
            db.execute("INSERT INTO "+table+" VALUES('synthetic',1234)")
        db.execute("CREATE TABLE pkr_invitation_policy(id INTEGER PRIMARY KEY,enabled INTEGER)")
        db.execute("INSERT INTO pkr_invitation_policy VALUES(1,0)")
        return db
    def receipt(self):
        now=int(time.time());q=dict(schema=1,milestone=270,main="a"*40,stage="b"*40,previous_live="c"*40,previous_api={"deploymentId":"previous","versionId":"previous"},previous_frontend_deployment="dpl_fixture",database=m.PRODUCTION_DB,kv=m.PRODUCTION_KV,backup_bookmark="000005b6-00000000-0000514f-edf7771dbc6e23390a5adc118fce6daf",backup_created=now-120,backup_verified=now-60,retained_until=now+31*86400,encrypted_backup_id="fixture-vault:encrypted-copy",encrypted_backup_sha256="f"*64,**{k:True for k in m.APPROVALS})
        cut={k:q[k] for k in ("main","stage","previous_live","previous_api")}
        return q,cut,now
    def test_exact_m0_receipt(self):
        q,cut,now=self.receipt();self.assertEqual(m.validate_receipt(q,cut,now),q)
        for bad in ({"milestone":170},{"database":"staging"},{"kv":"staging"},{"backup_created":now-90000},{"retained_until":now+86400},{"independent_restore_verified":False},{"offline_sync_drained":False},{"owner_controlled":False},{"encrypted_backup_sha256":"missing"},{"main":"d"*40}):
            with self.assertRaises(RuntimeError):m.validate_receipt({**q,**bad},cut,now)
    def test_preserve_every_original_value(self):
        with self.setup_db() as db:
            baseline=m.snapshot(db)
            db.execute("ALTER TABLE users ADD COLUMN newer TEXT")
            db.execute("UPDATE pkr_invitation_policy SET enabled=1")
            m.compare(db,baseline,True)
            for table in ("users","event_members","games","game_players","settlement_transfers","hands"):
                db.execute("UPDATE "+table+" SET amount=1235")
                with self.assertRaises(RuntimeError):m.compare(db,baseline,True)
                db.execute("UPDATE "+table+" SET amount=1234")
            db.execute("DELETE FROM settlements")
            with self.assertRaises(RuntimeError):m.compare(db,baseline,True)
    def test_private_baseline_permissions_and_run_binding(self):
        import os
        q,_,now=self.receipt()
        with tempfile.TemporaryDirectory() as directory:
            env={"RUNNER_TEMP":directory,"GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"1"}
            path=m.private_state_path(env);state={"main":q["main"],"stage":q["stage"],"run":"123","attempt":"1","bookmark":q["backup_bookmark"],"captured":now,"phase":"captured"}
            m.write_state(path,state);self.assertEqual(m.read_state(env,q),state)
            with self.assertRaises(RuntimeError):m.read_state({**env,"GITHUB_RUN_ATTEMPT":"2"},q)
            os.chmod(path,0o644)
            with self.assertRaises(RuntimeError):m.read_state(env,q)
if __name__=="__main__":unittest.main()
