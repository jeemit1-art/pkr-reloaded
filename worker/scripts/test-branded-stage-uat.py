#!/usr/bin/env python3
import copy
import importlib.util
from pathlib import Path
import tempfile
import unittest
spec=importlib.util.spec_from_file_location("acceptance",Path(__file__).with_name("check-branded-stage-uat.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
SHA="a"*40;TREE="b"*40
def deployment():
    return {"deploymentId":"11111111-1111-1111-1111-111111111111","versionId":"22222222-2222-2222-2222-222222222222"}
def rollout():
    return {"schema":1,"sha":SHA,"tree":TREE,"state":"public_staging_verified","hostedRuntimeAccepted":True,
            "legacyFrontendUnchanged":True,"paidCheckoutEnabled":False,"commercialApproval":False,
            "target":m.HOSTS["staging.mypkr.app"],"run":"123","artifact":"456","digest":"c"*64,
            "brandedFrontend":deployment(),"brandedApi":deployment(),
            "createdDomains":{k:{"service":v,"zone_id":"2e05133f01553b43ae8a493c247994f6","id":"d"*32} for k,v in m.HOSTS.items()}}
def receipt():
    identity=m.rollout_identity(rollout(),SHA,TREE)
    r=m.template(identity)
    r["review_reference"]="synthetic/review"
    r["devices"]={d:{"model":"fictional model","os":"fictional OS","browser":"fictional browser"} for d in m.DEVICES}
    r["roles"]={v:"fictional/"+v for v in m.ROLES}
    r["cases"]={c:{"status":"pass","devices":list(m.DEVICES),"roles":list(m.ROLES),"evidence_reference":"synthetic/"+c} for c in m.CASES}
    return r,identity
class TestUAT(unittest.TestCase):
    def test_complete_fixture(self):
        r,i=receipt();self.assertEqual(m.validate(r,i),len(m.CASES))
    def test_blank_template_never_passes(self):
        i=m.rollout_identity(rollout(),SHA,TREE)
        with self.assertRaises(ValueError):m.validate(m.template(i),i)
    def test_rollout_fail_closed(self):
        for k,v in [("sha","f"*40),("tree","f"*40),("state","api_published"),("paidCheckoutEnabled",True),("commercialApproval",True),("legacyFrontendUnchanged",False),("hostedRuntimeAccepted",False),("digest","bad")]:
            row=rollout();row[k]=v
            with self.subTest(k=k),self.assertRaises(ValueError):m.rollout_identity(row,SHA,TREE)
        row=rollout();row["createdDomains"]["mypkr.app"]={"service":"production"}
        with self.assertRaises(ValueError):m.rollout_identity(row,SHA,TREE)
    def test_case_failures(self):
        for case,key,value in [("F01","status","blocked"),("F02","roles",["host_a"]),("S02","devices",["iphone"]),("D01","devices",["android"]),("D03","devices",["tablet"]),("R02","roles",["host_a"]),("B01","evidence_reference",None)]:
            r,i=receipt();r["cases"][case][key]=value
            with self.subTest(case=case),self.assertRaises(ValueError):m.validate(r,i)
    def test_missing_case_and_cross_release(self):
        r,i=receipt();del r["cases"]["H07"]
        with self.assertRaises(ValueError):m.validate(r,i)
        r,i=receipt();r["rollout"]=copy.deepcopy(i);r["rollout"]["sha"]="f"*40
        with self.assertRaises(ValueError):m.validate(r,i)
    def test_role_independence(self):
        r,i=receipt();r["roles"]["host_b"]=r["roles"]["host_a"]
        with self.assertRaises(ValueError):m.validate(r,i)
    def test_duplicate_json_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"bad.json";p.write_text('{"schema":1,"schema":2}')
            with self.assertRaises(ValueError):m.load(p)
if __name__=="__main__":unittest.main()
