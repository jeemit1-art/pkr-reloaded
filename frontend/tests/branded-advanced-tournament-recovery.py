#!/usr/bin/env python3
import importlib.util,json,sqlite3,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location("recovery",ROOT/"frontend/scripts/resume-branded-stage-advanced-tournament.py")
r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
class Recovery(unittest.TestCase):
    def test_scope(self):
        q=json.loads((ROOT/r.REQUEST).read_text());self.assertEqual(r.validate(q),q)
        for k in ("allow_production","allow_api_publish","allow_database_migration","allow_billing","allow_domain_changes"):
            with self.assertRaises(ValueError):r.validate({**q,k:True})
    def test_evidence(self):
        q=json.loads((ROOT/r.REQUEST).read_text());old=json.loads((ROOT/r.a.FILE).read_text())
        i={"sha":r.SOURCE,"tree":q["tree"],"run":q["build_run"],"artifact":q["build_artifact"]}
        e={**i,"digest":q["build_digest"],"state":"api_publish_requested","target":r.m.TARGET,"productionUnchanged":True,"existingRecordsPreserved":True,"advancedTournamentEnabled":False,"hostedRuntimeAccepted":False,"paidCheckoutEnabled":False,"recoveryBookmark":"synthetic",**{k:old[k] for k in ("previous_frontend","previous_api","legacy_frontend","production","domains","migration_sha256")}}
        logs=["PKR_ADVANCED_TOURNAMENT "+k+" PASS" for k in ("private_restore","migration_rehearsal","migration","post_migration_restore","preservation","api_publish")]
        r.validate_evidence(e,logs,q,old,i)
        for bad in (logs[:-1],logs+["PKR_ADVANCED_TOURNAMENT frontend_publish START"]):
            with self.assertRaises(ValueError):r.validate_evidence(e,bad,q,old,i)
    def test_variables(self):
        prior={"PKR_ENV":"staging","PKR_STRIPE_NEW_CHECKOUT_V1":"0","PKR_RELEASE_COMMIT":"a"*40,**{k:"1" for k in ("PKR_INVITATIONS_V1","PKR_RSVP_V2","PKR_CLUB_COORDINATION_V1","PKR_TOURNAMENT_LATE_POLICY_V1","PKR_FINANCIAL_ACTOR_AUDIT")}}
        v={**prior,"PKR_RELEASE_COMMIT":r.SOURCE,r.a.FLAG:"1"}
        self.assertEqual(r.expected_variables(prior,v,v),v)
        with self.assertRaises(ValueError):r.expected_variables(prior,{**v,"PKR_STRIPE_NEW_CHECKOUT_V1":"1"},v)
    def test_private_schema(self):
        db=sqlite3.connect(":memory:")
        for name in ("users","events","games"):db.execute("CREATE TABLE "+name+"(id TEXT PRIMARY KEY)")
        db.executescript(r.a.MIGRATION.read_text());r.private_check(db)
        db.execute("DROP TRIGGER trg_pkr_advanced_immutable")
        with self.assertRaises(ValueError):r.private_check(db)
        db.close()
if __name__=="__main__":unittest.main()
