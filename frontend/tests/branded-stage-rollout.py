#!/usr/bin/env python3
"""Credential-free unit tests for the branded activation gate."""
import importlib.util
from pathlib import Path
import unittest
import contextlib
import io


p=Path(__file__).resolve().parents[1]/"scripts/publish-branded-stage.py"
spec=importlib.util.spec_from_file_location("rollout",p)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
sha="a"*40
parent="b"*40
tree="c"*40
version="d"*36
deployment="e"*36
baseline={"sha":sha,"versionId":version,"deploymentId":deployment}
class Tests(unittest.TestCase):
    def fixture(self):
        event={"before":parent,"after":sha,"ref":m.pub.REF,"forced":False,"deleted":False,"created":False,
               "repository":{"id":m.pub.REPO_ID,"full_name":m.pub.REPO}}
        request={"schema":1,"operation":"initial_branded_staging_pair","branch":m.pub.BRANCH,
                 "base_sha":parent,"target":m.TARGET,"requires_environment_review":True,
                 "allow_production":False,"allow_billing":False,"domains":m.DOMAINS,
                 "previous_frontend":baseline,"previous_api":baseline}
        env={"CI":"true","GITHUB_REPOSITORY":m.pub.REPO,"GITHUB_REF":m.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":m.pub.REPO+"/"+m.WORKFLOW+"@"+m.pub.REF,
             "GITHUB_SHA":sha,"GITHUB_EVENT_PATH":"event"}
        git=lambda *args:{("rev-parse","HEAD"):sha,("rev-parse","HEAD^"):parent,("rev-parse","HEAD^{tree}"):tree,
                          ("status","--porcelain","--untracked-files=no"):"",("diff","--name-only",parent,sha):m.FILE}[args]
        return env,git,event,request
    def test_context(self):
        env,git,event,req=self.fixture()
        read=lambda path:event if path=="event" else req
        self.assertEqual(m.context(env,git,read)["sha"],sha)
        for patch in ({"GITHUB_REF":"refs/heads/main"},{"GITHUB_REF_PROTECTED":"false"},{"GITHUB_EVENT_NAME":"pull_request"}):
            with self.assertRaises(ValueError):m.context({**env,**patch},git,read)
        for key,value in (("allow_production",True),("allow_billing",True),("domains",{"mypkr.app":m.API}),
                          ("target",m.LEGACY),("requires_environment_review",False)):
            original=req[key]
            req[key]=value
            with self.assertRaises(ValueError):m.context(env,git,read)
            req[key]=original
        event["forced"]=True
        with self.assertRaises(ValueError):m.context(env,git,read)
    def test_dns_conflicts(self):
        m.assert_dns_clear([{"name":"mypkr.app"},{"name":"mail.mypkr.app"}],set(m.DOMAINS))
        for name in ("staging.mypkr.app","API-STAGING.MYPKR.APP.","*.mypkr.app"):
            with self.assertRaises(ValueError):m.assert_dns_clear([{"name":name}],set(m.DOMAINS))
    def test_only_exact_new_domain_can_attach(self):
        rows=[]
        def read(method,path,body=None):
            if method=="GET" and path==m.DPATH:return {"result":rows[:]}
            if method=="GET" and path==m.ZPATH+"/dns_records?per_page=100":
                return {"result":[],"result_info":{"total_count":0}}
            self.assertEqual((method,path),("PUT",m.DPATH))
            self.assertEqual(body,{"hostname":"api-staging.mypkr.app","service":m.API,"zone_id":m.ZONE})
            row={**body,"id":"f"*32}
            rows.append(row)
            return {"result":row}
        result=m.attach(read,"api-staging.mypkr.app",{})
        self.assertEqual(result["api-staging.mypkr.app"]["id"],"f"*32)
        with self.assertRaises(ValueError):m.attach(read,"mypkr.app",result)
        with self.assertRaises(ValueError):m.attach(read,"api-staging.mypkr.app",result)
        with self.assertRaises(ValueError):m.attach(read,"staging.mypkr.app",{})
    def test_provider_40_hex_domain_id(self):
        rows=[]
        actual="d29b73eb9b213b54d88909b7a525dff3e95d444d"
        def read(method,path,body=None):
            if method=="GET" and path==m.DPATH:return {"result":rows[:]}
            if method=="GET" and path==m.ZPATH+"/dns_records?per_page=100":
                return {"result":[],"result_info":{"total_count":0}}
            self.assertEqual((method,path),("PUT",m.DPATH))
            row={**body,"id":actual,"enabled":True,"previews_enabled":False}
            rows.append(row)
            return {"result":row}
        result=m.attach(read,"api-staging.mypkr.app",{})
        self.assertEqual(result["api-staging.mypkr.app"]["id"],actual)
        self.assertIsNotNone(m.DOMAIN_ID.fullmatch("f"*32))
        self.assertIsNotNone(m.DOMAIN_ID.fullmatch("01234567-89ab-cdef-0123-456789abcdef"))
        for bad in ("", "a"*39, "a"*41, "-"*36, "../production"):
            self.assertIsNone(m.DOMAIN_ID.fullmatch(bad))
    def test_active_version(self):
        def read(method,path):
            self.assertEqual(path,m.SCRIPTS+"/"+m.API+"/deployments")
            return {"result":{"deployments":[{"id":deployment,"versions":[{"version_id":version,"percentage":100}]}]}}
        self.assertEqual(m.active(read,m.API),m.baseline_ids(baseline))
        with self.assertRaises(ValueError):
            m.active(lambda method,path:{"result":{"deployments":[{"id":deployment,"versions":[{"version_id":version,"percentage":50}]}]}},m.API)
    def test_wrong_baselines(self):
        for value in ({**baseline,"sha":"main"},{**baseline,"extra":True},{**baseline,"versionId":"unknown"}):
            with self.assertRaises(ValueError):m.exact_baseline(value)
    def inventory_fixture(self):
        row={"deployments":[{"id":deployment,"versions":[{"version_id":version,"percentage":100}]}]}
        return {
          m.ZPATH:{"result":{"id":m.ZONE,"name":"mypkr.app","status":"active","account":{"id":m.pub.ACCOUNT}}},
          m.ZPATH+"/dns_records?per_page=100":{"result":[],"result_info":{"total_count":0}},
          m.ZPATH+"/workers/routes":{"result":[]},
          m.DPATH:{"result":[]},
          m.SCRIPTS:{"result":[{"id":n} for n in ("pkr-reloaded-worker",m.API,m.LEGACY)]},
          m.SCRIPTS+"/"+m.LEGACY+"/deployments":{"result":row},
          m.SCRIPTS+"/"+m.API+"/deployments":{"result":row},
          m.SCRIPTS+"/"+m.LEGACY+"/settings":{"result":{"bindings":[{"name":"ASSETS","type":"assets"}]}}
        }
    def test_inventory_success_and_denials(self):
        fixture=self.inventory_fixture()
        identity={"previous_frontend":baseline,"previous_api":baseline}
        with contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(m.inventory(identity,lambda method,path:fixture[path]),{})
        for label,path in (("branded_zone",m.ZPATH),("branded_dns",m.ZPATH+"/dns_records?per_page=100"),("branded_routes",m.ZPATH+"/workers/routes"),("branded_domains",m.DPATH),("branded_workers",m.SCRIPTS)):
            def read(method,key):
                self.assertEqual(method,"GET")
                if key==path:raise m.backend.ReadFailure(403)
                return fixture[key]
            with self.subTest(label=label),contextlib.redirect_stdout(io.StringIO()) as out:
                with self.assertRaises(m.backend.ReadFailure):m.inventory(identity,read)
                self.assertIn("PKR_STAGE_CHECK "+label+" FAIL HTTP_403",out.getvalue())
    def test_diagnostic_does_not_print_exception_contents(self):
        def fail():raise RuntimeError("synthetic confidential contents")
        with contextlib.redirect_stdout(io.StringIO()) as out:
            with self.assertRaises(RuntimeError):m.phase("branded_restore",fail)
        self.assertEqual(out.getvalue().splitlines(),["PKR_STAGE_CHECK branded_restore START","PKR_STAGE_CHECK branded_restore FAIL REJECTED"])
if __name__=="__main__":unittest.main()
