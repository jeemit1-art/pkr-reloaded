#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import unittest
import ast
import contextlib
import io
import os
import tempfile
import sqlite3
import urllib.error
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[2]
s=importlib.util.spec_from_file_location("release",ROOT/"frontend/scripts/update-branded-stage-invitations.py")
r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
class Guard(unittest.TestCase):
    def request(self):
        q=json.loads((ROOT/".github/pkr-branded-frontend-update.json").read_text())
        q.update(operation=r.OPERATION,base_sha="a"*40,allow_api_publish=True,allow_database_migration=True,
                 activate_invitations=True,migration_sha256=r.migration_digest())
        return q
    def test_reviewed_exact_request(self):
        q=self.request();self.assertEqual(r.validate_request(q,"a"*40,r.migration_digest()),q)
    def test_refuses_unreviewed_operation(self):
        for key,value in (("allow_production",True),("allow_billing",True),("allow_domain_changes",True),
                          ("allow_api_publish",False),("allow_database_migration",False),("activate_invitations",False),
                          ("migration_sha256","0"*64),("base_sha","b"*40),("target","pkr-reloaded-worker"),
                          ("requires_environment_review",False)):
            with self.subTest(key=key):
                q=self.request();q[key]=value
                with self.assertRaises(ValueError):r.validate_request(q,"a"*40,r.migration_digest())
    def test_disables_when_existing_rsvp_not_ready(self):
        for before in ({},{"PKR_RSVP_V2":"0"},{"PKR_RSVP_V2":"1","PKR_INVITATIONS_V1":"1"}):
            with self.assertRaises(ValueError):r.worker_config("a"*40,before)
    def push_context(self,mutate=None):
        sha="c"*40;parent="a"*40;tree="d"*40;q=self.request()
        env={"CI":"true","GITHUB_REPOSITORY":r.pub.REPO,"GITHUB_REF":r.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":r.pub.REPO+"/"+r.WORKFLOW+"@"+r.pub.REF,
             "GITHUB_SHA":sha,"GITHUB_EVENT_PATH":"event"}
        event={"repository":{"id":r.pub.REPO_ID,"full_name":r.pub.REPO},"ref":r.pub.REF,
               "before":parent,"after":sha,"forced":False,"deleted":False,"created":False}
        paths=set(r.BOOTSTRAP)
        if mutate:mutate(env,event,q,paths)
        def git(*args):
            if args==("rev-parse","HEAD"):return sha
            if args==("rev-parse","HEAD^"):return parent
            if args==("rev-parse","HEAD^{tree}"):return tree
            if args==("status","--porcelain","--untracked-files=no"):return ""
            if args==("diff","--name-only",parent,sha):return "\n".join(sorted(paths))
            if args[-1:]==("worker/migrations",):return r.MIGRATION_PATH
            if args[-1:]==("worker/package-lock.json",):return ""
            raise AssertionError(args)
        def read(path):
            if path=="event":return event
            if path==r.ROOT/r.FILE:return q
            raise AssertionError(path)
        return r.context(env,git,read)
    def test_exact_protected_push(self):
        identity,q=self.push_context()
        self.assertEqual(identity["sha"],"c"*40)
        self.assertEqual(q["base_sha"],"a"*40)
    def test_push_refuses_stale_or_extra_changes(self):
        for mutate in (
          lambda e,v,q,p:v.update(forced=True),
          lambda e,v,q,p:v.update(before="f"*40),
          lambda e,v,q,p:e.update(GITHUB_REF_PROTECTED="false"),
          lambda e,v,q,p:q.update(base_sha="f"*40),
          lambda e,v,q,p:p.add("worker/src/index.ts")):
            with self.assertRaises(ValueError):self.push_context(mutate)
    def test_all_diagnostic_phases_registered(self):
        from stage_diagnostics import LABELS,safe_lines
        source=Path(r.__file__).read_text()
        names={node.args[0].value for node in ast.walk(ast.parse(source))
               if isinstance(node,ast.Call) and isinstance(node.func,ast.Name) and node.func.id=="phase"
               and node.args and isinstance(node.args[0],ast.Constant)}
        self.assertTrue({"invitation_context","invitation_exact_candidate","invitation_publish"}<=names)
        self.assertTrue(names<=LABELS,names-LABELS)
        output=io.StringIO()
        with contextlib.redirect_stdout(output):
            for name in names:
                self.assertEqual(r.phase(name,lambda: "ok"),"ok")
        self.assertEqual(len(safe_lines(output.getvalue())),2*len(names))
    def test_prepare_entrypoint_uses_real_diagnostic_wrapper(self):
        # Exercise main exactly as Actions does, using credential-free stubs
        # for network/package operations. The actual fixed-label phase wrapper
        # and argument parsing are not mocked.
        identity={"sha":"c"*40,"tree":"d"*40}
        ready={**identity,"run":"123","artifact":"456"}
        restored={**ready,"digest":"a"*64}
        with tempfile.TemporaryDirectory() as tmp:
            output=Path(tmp)/"out"
            env={"GITHUB_EVENT_NAME":"push","PKR_STAGE_GITHUB_READ_TOKEN":"synthetic-test-token","GITHUB_OUTPUT":str(output)}
            with patch.dict(os.environ,env,clear=True),patch("sys.argv",[r.__file__,"prepare","--workspace",tmp]),patch.object(r,"context",return_value=(identity,self.request())),patch.object(r.m,"ready",return_value=(ready,1,"b"*64)) as read,patch.object(r.m,"verified_package",return_value=(restored,Path(tmp),Path(tmp))),contextlib.redirect_stdout(io.StringIO()) as log:
                r.main()
            read.assert_called_once_with(identity,"synthetic-test-token",True)
            self.assertEqual(output.read_text(),"sha="+identity["sha"]+"\nrun=123\nartifact=456\ndigest="+"a"*64+"\n")
            self.assertIn("PKR_STAGE_CHECK invitation_context PASS",log.getvalue())
            self.assertIn("PKR_STAGE_CHECK invitation_restore_package PASS",log.getvalue())
    def test_exact_diagnostic_repair_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.DIAGNOSTICS_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.DIAGNOSTICS_REPAIR|{"worker/src/index.ts"}))
    def test_exact_browser_repair_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.BROWSER_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.BROWSER_REPAIR|{"frontend/src/app/payments/page.tsx"}))
    def test_exact_consolidated_regression_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.CONSOLIDATED_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.CONSOLIDATED_REPAIR|{"worker/src/index.ts"}))
    def test_exact_vinext_query_repair_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.VINEXT_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.VINEXT_REPAIR|{"worker/src/index.ts"}))
    def test_exact_private_restore_repair_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.PRIVATE_RESTORE_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.PRIVATE_RESTORE_REPAIR|{"worker/migrations/20261227_invitation_system.sql"}))
    def synthetic_sql(self):
        return ("CREATE TABLE examples(id INTEGER PRIMARY KEY, label TEXT);"
                "INSERT INTO examples VALUES(1,'synthetic');\n"+ "-- synthetic only\n"*300).encode()
    def test_cli_failure_uses_staging_api_then_restores_and_verifies(self):
        payload=self.synthetic_sql()
        class Response:
            status=200
            def __init__(self,body):self.body=io.BytesIO(body)
            def read(self,count=-1):return self.body.read(count)
            def __enter__(self):return self
            def __exit__(self,*args):return None
        calls=[]
        def urlopen(req,timeout):
            calls.append(req)
            if req.get_method()=="POST":
                self.assertEqual(req.full_url,"https://api.cloudflare.com/client/v4/accounts/"+r.backend.ACCOUNT+"/d1/database/03577857-fc94-49ed-bd1b-5cd658aa0978/export")
                self.assertEqual(req.get_header("Authorization"),"Bearer SYNTHETIC-TOKEN")
                data=json.loads(req.data)
                if len(calls)==1:
                    self.assertEqual(data,{"output_format":"polling"})
                    result={"type":"export","at_bookmark":"synthetic-bookmark"}
                else:
                    self.assertEqual(data,{"output_format":"polling","current_bookmark":"synthetic-bookmark"})
                    result={"type":"export","status":"complete","result":{"signed_url":"https://example.invalid/private?signature=synthetic"}}
                return Response(json.dumps({"success":True,"result":result}).encode())
            self.assertEqual(req.get_method(),"GET")
            self.assertIsNone(req.get_header("Authorization"))
            return Response(payload)
        def query(sql):
            if "VIRTUAL TABLE" in sql:return [{"n":0}]
            if sql.startswith("SELECT name FROM sqlite_master"):return [{"name":"examples"}]
            if "COUNT(*) AS row_count" in sql:return [{"table_name":"examples","row_count":1}]
            self.fail("Unexpected remote SQL in private backup")
        actual_api=r.export_api
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"CLOUDFLARE_API_TOKEN":"SYNTHETIC-TOKEN"}),patch.object(r,"read_sql",side_effect=query),patch.object(r.backend,"command",side_effect=RuntimeError("PRIVATE_PROVIDER_DETAIL")),patch.object(r,"export_api",side_effect=lambda path:actual_api(path,open_url=urlopen,sleep=lambda seconds:None)),contextlib.redirect_stdout(io.StringIO()) as log:
            path=Path(tmp)/"export.sql"
            db=r.export_private(path)
            try:self.assertEqual(db.execute("SELECT label FROM examples").fetchone(),("synthetic",))
            finally:db.close()
            self.assertFalse(path.exists())
            self.assertEqual(len(calls),3)
            self.assertIn("invitation_export_cli FAIL",log.getvalue())
            self.assertIn("invitation_export_api PASS",log.getvalue())
            self.assertIn("invitation_restore_inventory PASS",log.getvalue())
            self.assertNotIn("PRIVATE_PROVIDER_DETAIL",log.getvalue())
            self.assertNotIn("SYNTHETIC-TOKEN",log.getvalue())
    def test_incomplete_cli_file_is_replaced_by_full_api_export(self):
        def command(*args):
            Path(args[-1]).write_bytes(b"partial export")
        def api(path):
            self.assertFalse(path.exists(),"Incomplete CLI export must be removed first")
            path.write_bytes(self.synthetic_sql())
        def query(sql):
            if "VIRTUAL TABLE" in sql:return [{"n":0}]
            if sql.startswith("SELECT name FROM sqlite_master"):return [{"name":"examples"}]
            return [{"table_name":"examples","row_count":1}]
        with tempfile.TemporaryDirectory() as tmp,patch.object(r.backend,"command",side_effect=command),patch.object(r,"read_sql",side_effect=query),patch.object(r,"export_api",side_effect=api) as fallback,contextlib.redirect_stdout(io.StringIO()):
            path=Path(tmp)/"export.sql"
            db=r.export_private(path)
            db.close()
            fallback.assert_called_once_with(path)
            self.assertFalse(path.exists())
    def test_integrity_failure_never_bypasses_check(self):
        broken=("CREATE TABLE parent(id INTEGER PRIMARY KEY);"
                "CREATE TABLE child(parent_id INTEGER REFERENCES parent(id));"
                "INSERT INTO child VALUES(123);\n"+"-- synthetic\n"*400).encode()
        def cli(path):path.write_bytes(broken)
        with tempfile.TemporaryDirectory() as tmp,patch.object(r,"read_sql",return_value=[{"n":0}]),patch.object(r,"export_cli",side_effect=cli),patch.object(r,"export_api") as fallback,contextlib.redirect_stdout(io.StringIO()) as log:
            path=Path(tmp)/"export.sql"
            with self.assertRaises((RuntimeError,ValueError)):r.export_private(path)
            fallback.assert_not_called()
            self.assertFalse(path.exists())
            self.assertIn("invitation_restore_integrity FAIL",log.getvalue())
    def test_incomplete_export_inventory_rejected(self):
        db=sqlite3.connect(":memory:")
        try:
            db.executescript(self.synthetic_sql().decode())
            with patch.object(r,"read_sql",side_effect=[[{"name":"examples"}],[{"table_name":"examples","row_count":2}]]):
                with self.assertRaises(ValueError):r.verify_export_inventory(db)
        finally:db.close()
    def test_wrong_database_refuses_api_export_before_network(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(r.backend,"DB","e21a4823-ef28-496a-9f49-fa3e04dc73bf"),patch.dict(os.environ,{"CLOUDFLARE_API_TOKEN":"SYNTHETIC-TOKEN"}):
            def no_network(*args,**kwargs):self.fail("Wrong database must not be contacted")
            with self.assertRaises(ValueError):r.export_api(Path(tmp)/"export.sql",open_url=no_network)
    def test_http_error_has_only_safe_status(self):
        def deny(req,timeout):
            raise urllib.error.HTTPError(req.full_url,403,"PRIVATE_PROVIDER_DETAIL",{},None)
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"CLOUDFLARE_API_TOKEN":"SYNTHETIC-TOKEN"}):
            with self.assertRaises(r.ReadFailure) as caught:r.export_api(Path(tmp)/"export.sql",open_url=deny)
            self.assertEqual(caught.exception.status,403)
            self.assertNotIn("PRIVATE_PROVIDER_DETAIL",str(caught.exception))
    def test_exact_games_regression_repair_scope(self):
        identity,_=self.push_context(lambda e,v,q,p:p.update(r.GAMES_REGRESSION_REPAIR))
        self.assertEqual(identity["sha"],"c"*40)
        with self.assertRaises(ValueError):
            self.push_context(lambda e,v,q,p:p.update(r.GAMES_REGRESSION_REPAIR|{"frontend/src/app/games/[id]/play/page.tsx"}))
    def test_inventory_matches_all_59_tables_under_d1_compound_select_limit(self):
        db=sqlite3.connect(":memory:")
        remote=sqlite3.connect(":memory:")
        calls=[]
        def read(sql):
            remote.row_factory=sqlite3.Row
            terms=sql.count(" UNION ALL ")+1
            if terms>5:raise r.ReadFailure(400)
            if "COUNT(*) AS row_count" in sql:calls.append(terms)
            return [dict(row) for row in remote.execute(sql)]
        try:
            for i in range(59):
                # Include quoted identifiers and populated/empty tables.
                name='t_%02d'%i if i!=58 else 'z"quoted\'table'
                quoted='"'+name.replace('"','""')+'"'
                for conn in (db,remote):
                    conn.execute("CREATE TABLE "+quoted+"(id INTEGER PRIMARY KEY)")
                    conn.executemany("INSERT INTO "+quoted+" VALUES(?)",[(j,) for j in range(i%4)])
            with patch.object(r,"read_sql",side_effect=read):
                r.verify_export_inventory(db)
                self.assertEqual(calls,[5]*11+[4])
                # The final batch must remain covered and any mismatch must stop.
                remote.execute('INSERT INTO "t_57" VALUES(999)')
                with self.assertRaises(ValueError):r.verify_export_inventory(db)
        finally:
            db.close();remote.close()
if __name__=="__main__":unittest.main()
