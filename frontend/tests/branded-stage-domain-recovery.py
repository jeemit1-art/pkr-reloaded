#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import json
import unittest
from copy import deepcopy

root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("recovery",root/"frontend/scripts/recover-branded-stage-domains.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
q=json.loads((root/m.REQUEST).read_text())
class Recovery(unittest.TestCase):
    def test_scope(self):
        self.assertEqual(m.validate_request(q),q)
        for key in ("allow_production","allow_billing","allow_worker_publish"):
            with self.assertRaises(ValueError):m.validate_request({**q,key:True})
        with self.assertRaises(ValueError):m.validate_request({**q,"domains":{"mypkr.app":m.m.TARGET}})
    def test_reconciled_domain_scope(self):
        for patch in ({}, {"api-staging.mypkr.app":{**m.RECONCILED[m.API_HOST],"id":"f"*40}},
                      {**m.RECONCILED,"staging.mypkr.app":m.RECONCILED[m.API_HOST]}):
            with self.assertRaises(ValueError):m.validate_request({**q,"existing_domains":patch})
    def test_prior_recovery_receipt(self):
        r={"schema":1,**{k:q["deployed"][k] for k in ("sha","tree","run","artifact","digest")},
           "target":m.m.TARGET,"state":"attachment_requested:"+m.API_HOST,"domainsBefore":{},"createdDomains":{},
           "recoveryRequestCommit":m.PREVIOUS_RECOVERY,"interruptedArtifact":q["interrupted"]["artifact"],
           "brandedApi":q["brandedApi"],"brandedFrontend":q["brandedFrontend"],"previous_frontend":q["previous_frontend"],
           "previous_api":q["previous_api"],"legacyFrontendUnchanged":True,"hostedRuntimeAccepted":False,
           "authenticatedAcceptance":False,"commercialApproval":False,"paidCheckoutEnabled":False}
        m.validate_prior_recovery(r,q)
        for patch in ({"state":"attachment_requested:"+m.FRONT_HOST},{"createdDomains":m.RECONCILED},{"brandedApi":q["production"]}):
            with self.assertRaises(ValueError):m.validate_prior_recovery({**r,**patch},q)
    def test_receipt(self):
        r={"schema":1,**{k:q["deployed"][k] for k in ("sha","tree","run","artifact","digest")},
           "target":m.m.TARGET,"domainsBefore":{},"createdDomains":{},"previous_frontend":q["previous_frontend"],"previous_api":q["previous_api"],
           "brandedFrontend":q["brandedFrontend"],"brandedApi":q["brandedApi"],"state":"api_published",
           "legacyFrontendUnchanged":True,"hostedRuntimeAccepted":False,"authenticatedAcceptance":False,"commercialApproval":False,"paidCheckoutEnabled":False}
        m.validate_receipt(r,q)
        for k,v in (("state","preflight"),("brandedApi",q["production"]),("createdDomains",q["domains"]),("paidCheckoutEnabled",True)):
            with self.assertRaises(ValueError):m.validate_receipt({**r,k:v},q)
        r.pop("brandedApi");r["state"]="api_publish_requested";m.validate_receipt(r,q)
    def test_health_and_proof(self):
        sha=q["deployed"]["sha"]
        b={"ok":True,"environment":"staging","release_commit":sha,"staging_commit":sha,"features":{"new_paid_checkout_configured":False},
           "offline_pilot":{k:True for k in ("revisions","stacks","hand_terms","ante_terms","stages","guests","late_policy")}}
        m.check_health(b,{},sha)
        for patch in ({"environment":"production"},{"release_commit":"x"},{"features":{"new_paid_checkout_configured":True}}):
            with self.assertRaises(ValueError):m.check_health({**b,**patch},{},sha)
        p={"schema":1,"commit":sha,"environment":"staging","api_origin":"https://api-staging.mypkr.app"}
        m.check_proof(p,{"Cache-Control":"no-store"},sha)
        with self.assertRaises(ValueError):m.check_proof(p,{"Cache-Control":"public"},sha)
    def test_wait_only_retries_public_read(self):
        reads=[]
        def read(kind):
            reads.append(kind)
            if len(reads)<2:raise RuntimeError("temporary")
            return {"ok":True},{}
        m.wait_check("api-health",lambda b,h:self.assertTrue(b["ok"]),read=read,sleep=lambda n:None,clock=lambda:0)
        self.assertEqual(len(reads),2)
        with self.assertRaises(ValueError):m.wait_check("api-health",lambda b,h:m.require(False,"mismatch"),read=read,sleep=lambda n:None,clock=lambda:0)
    def test_readback_fails_closed(self):
        p=m.m
        versions={p.API:q["brandedApi"],p.TARGET:q["brandedFrontend"],p.LEGACY:p.baseline_ids(q["previous_frontend"]),m.PRODUCTION:q["production"]}
        def read(method,path):
            self.assertEqual(method,"GET")
            if path==p.ZPATH:return {"result":{"id":p.ZONE,"name":"mypkr.app","status":"active","account":{"id":p.pub.ACCOUNT}}}
            if path==p.ZPATH+"/workers/routes":return {"result":[]}
            if path==p.DPATH:return {"result":[{"hostname":host,**row,"enabled":True,"previews_enabled":False} for host,row in m.RECONCILED.items()]}
            if path==p.ZPATH+"/dns_records?per_page=100":return {"result":[],"result_info":{"total_count":0}}
            for name,row in versions.items():
                if path==p.SCRIPTS+"/"+name+"/deployments":return {"result":{"deployments":[{"id":row["deploymentId"],"versions":[{"version_id":row["versionId"],"percentage":100}]}]}}
                if path==p.SCRIPTS+"/"+name+"/settings":return {"result":{"bindings":[{"name":"ASSETS","type":"assets"}]}}
            raise AssertionError("Unexpected request")
        m.readback(q,m.RECONCILED,read)
        with self.assertRaises(ValueError):m.readback(q,{},read)
        versions[p.API]=q["production"]
        with self.assertRaises(ValueError):m.readback(q,m.RECONCILED,read)
if __name__=="__main__":unittest.main()
