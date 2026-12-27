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
if __name__=="__main__":unittest.main()
