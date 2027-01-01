#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import json
import unittest
from copy import deepcopy
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("update",root/"frontend/scripts/update-branded-stage-frontend.py")
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
# Provider identities used by the regression must not change when a new
# approved request replaces the historical request file. Both schemas are
# exercised using independent fictional identities; validate the actual
# tracked request separately, without provider credentials or writes.
request=json.loads((root/u.FILE).read_text())
def baseline(n,sha):
    return {"sha":sha*40,"deploymentId":f"{n:08x}-0000-4000-8000-000000000001",
            "versionId":f"{n:08x}-0000-4000-8000-000000000002"}
q={"schema":1,"operation":"update_existing_branded_frontend_only",
   "base_sha":"b"*40,"branch":u.pub.BRANCH,"target":u.m.TARGET,
   "requires_environment_review":True,"allow_production":False,
   "allow_api_publish":False,"allow_billing":False,"allow_domain_changes":False,
   "previous_frontend":baseline(1,"c"),"previous_api":baseline(2,"c"),
   "legacy_frontend":baseline(3,"d"),"production":u.m.baseline_ids(baseline(4,"e")),
   "domains":{host:{"id":f"{i+10:032x}","service":service,"zone_id":u.m.ZONE}
              for i,(host,service) in enumerate(u.m.DOMAINS.items())}}
def modern_fixture():
    modern=deepcopy(q)
    modern.update(schema=2,allow_database_changes=False,production_frontend=baseline(5,"e"))
    modern["domains"]["mypkr.app"]={"id":"1"*32,"service":u.PROD_FRONTEND,"zone_id":u.m.ZONE}
    return modern
class Tests(unittest.TestCase):
    def test_request(self):
        for candidate in (q,modern_fixture(),request):
            u.validate_request(candidate,candidate["base_sha"])
            flags=["allow_production","allow_api_publish","allow_billing","allow_domain_changes"]
            if candidate["schema"]==2:flags.append("allow_database_changes")
            for k in flags:
                with self.assertRaises(ValueError):u.validate_request({**candidate,k:True},candidate["base_sha"])
            with self.assertRaises(ValueError):u.validate_request({**candidate,"target":u.m.LEGACY},candidate["base_sha"])
    def test_inventory(self):
        m=u.m
        versions={m.TARGET:m.baseline_ids(q["previous_frontend"]),m.API:m.baseline_ids(q["previous_api"]),
                  m.LEGACY:m.baseline_ids(q["legacy_frontend"]),u.PROD:q["production"]}
        domains=[{"hostname":h,**v,"enabled":True} for h,v in q["domains"].items()]
        def read(method,path):
            self.assertEqual(method,"GET")
            if path==m.ZPATH:return {"result":{"id":m.ZONE,"name":"mypkr.app","status":"active","account":{"id":u.pub.ACCOUNT}}}
            if path==m.ZPATH+"/workers/routes":return {"result":[]}
            if path==m.DPATH:return {"result":domains}
            for name,row in versions.items():
                if path==m.SCRIPTS+"/"+name+"/deployments":return {"result":{"deployments":[{"id":row["deploymentId"],"versions":[{"version_id":row["versionId"],"percentage":100}]}]}}
                if path==m.SCRIPTS+"/"+name+"/settings":return {"result":{"bindings":[{"name":"ASSETS","type":"assets"}]}}
            raise AssertionError("Unexpected read")
        old=versions[m.TARGET].copy()
        self.assertEqual(u.inventory(q,old,read),q["domains"])
        prior=versions[m.API];versions[m.API]=q["production"]
        with self.assertRaises(ValueError):u.inventory(q,old,read)
        versions[m.API]=prior;domains[0]["service"]=m.LEGACY
        with self.assertRaises(ValueError):u.inventory(q,old,read)
    def test_post_cutover_inventory(self):
        modern=modern_fixture()
        u.validate_request(modern,modern["base_sha"])
        for bad in ({**modern,"allow_database_changes":True},
                    {**modern,"domains":q["domains"]},
                    {**modern,"schema":1},
                    {**modern,"target":u.PROD_FRONTEND}):
            with self.assertRaises(ValueError):u.validate_request(bad,modern["base_sha"])
        m=u.m
        versions={m.TARGET:m.baseline_ids(modern["previous_frontend"]),m.API:m.baseline_ids(modern["previous_api"]),
                  m.LEGACY:m.baseline_ids(modern["legacy_frontend"]),u.PROD:modern["production"],
                  u.PROD_FRONTEND:m.baseline_ids(modern["production_frontend"])}
        domains=[{"hostname":h,**v,"enabled":True,"previews_enabled":False} for h,v in modern["domains"].items()]
        def api_rows(environment,source,db,kv):
            plain={"PKR_ENV":environment,"PKR_RELEASE_COMMIT":source,
                   "FRONTEND_URL":m.backend.BRANDED_FRONTEND if environment=="staging" else "https://mypkr.app"}
            if environment=="staging":
                plain.update({k:"1" for k in (*m.backend.FLAGS,*u.BATCH12_FLAGS)})
                plain.update(PKR_STAGE_BRANDED_ORIGINS="1",PKR_STRIPE_NEW_CHECKOUT_V1="0")
            return ([{"name":"DB","type":"d1","id":db},{"name":"KV","type":"kv_namespace","namespace_id":kv}]
                    +[{"name":k,"type":"plain_text","text":v} for k,v in plain.items()]
                    +([{"name":k,"type":"secret_text"} for k in ("PKR_STAGE_GOOGLE_CLIENT_SECRET","PKR_STAGE_JWT_SECRET","PKR_STAGE_CONTACT_KEY")] if environment=="staging" else []))
        bindings={name:[{"name":"ASSETS","type":"assets"}] for name in (m.TARGET,m.LEGACY,u.PROD_FRONTEND)}
        bindings[m.API]=api_rows("staging",modern["previous_api"]["sha"],m.backend.DB,m.backend.KV)
        bindings[u.PROD]=api_rows("production",modern["production_frontend"]["sha"],u.PROD_DB,u.PROD_KV)
        def read(method,path):
            self.assertEqual(method,"GET")
            if path==m.ZPATH:return {"result":{"id":m.ZONE,"name":"mypkr.app","status":"active","account":{"id":u.pub.ACCOUNT}}}
            if path==m.ZPATH+"/workers/routes":return {"result":[]}
            if path==m.DPATH:return {"result":domains}
            for name,row in versions.items():
                if path==m.SCRIPTS+"/"+name+"/deployments":return {"result":{"deployments":[{"id":row["deploymentId"],"versions":[{"version_id":row["versionId"],"percentage":100}]}]}}
                if path==m.SCRIPTS+"/"+name+"/versions/"+row["versionId"]:return {"result":{"id":row["versionId"],"resources":{"bindings":bindings[name]}}}
            raise AssertionError("Unexpected provider read: "+path)
        self.assertEqual(u.inventory(modern,versions[m.TARGET],read),modern["domains"])
        old=deepcopy(versions[u.PROD_FRONTEND]);versions[u.PROD_FRONTEND]["versionId"]="3"*36
        with self.assertRaises(ValueError):u.inventory(modern,versions[m.TARGET],read)
        versions[u.PROD_FRONTEND]=old
        bindings[m.API][0]["id"]=u.PROD_DB
        with self.assertRaises(ValueError):u.inventory(modern,versions[m.TARGET],read)
        bindings[m.API][0]["id"]=m.backend.DB
        flag=next(b for b in bindings[m.API] if b["name"]==u.BATCH12_FLAGS[0])
        flag["text"]="0"
        with self.assertRaises(ValueError):u.inventory(modern,versions[m.TARGET],read)
        flag["text"]="1"
        domains[-1]["service"]=m.TARGET
        with self.assertRaises(ValueError):u.inventory(modern,versions[m.TARGET],read)
    def test_existing_batch12_schema_is_read_only(self):
        def read(method,path,body):
            self.assertEqual(method,"POST")
            self.assertEqual(path,"/d1/database/"+u.m.backend.DB+"/query")
            self.assertTrue(body["sql"].startswith("SELECT name,type FROM sqlite_master WHERE name IN ("))
            return [{"results":[{"name":name,"type":"table"} for name in u.BATCH12_TABLES]}]
        u.batch12_schema(read)
        with self.assertRaises(ValueError):u.batch12_schema(lambda *args:[{"results":[]}])
    def test_proof(self):
        new="a"*40;old="b"*40;rows=[u.proof(old),u.proof(new)]
        u.verify_frontend(new,old,read=lambda kind:(rows.pop(0),{"Cache-Control":"no-store"}),sleep=lambda n:None,clock=lambda:0)
        for body in (u.proof("c"*40),{**u.proof(new),"environment":"production"}):
            with self.assertRaises(ValueError):u.verify_frontend(new,old,read=lambda kind:(body,{"Cache-Control":"no-store"}),sleep=lambda n:None,clock=lambda:0)
    def test_context_requires_frontend_only_diff(self):
        sha="a"*40;parent=q["base_sha"]
        env={"CI":"true","GITHUB_REPOSITORY":u.pub.REPO,"GITHUB_REF":u.pub.REF,"GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"push","GITHUB_WORKFLOW_REF":u.pub.REPO+"/"+u.WORKFLOW+"@"+u.pub.REF,
             "GITHUB_SHA":sha,"GITHUB_EVENT_PATH":"event"}
        event={"before":parent,"after":sha,"ref":u.pub.REF,"forced":False,"deleted":False,"created":False,
               "repository":{"id":u.pub.REPO_ID,"full_name":u.pub.REPO}}
        def git(*args):
            if args==("rev-parse","HEAD"):return sha
            if args==("rev-parse","HEAD^"):return parent
            if args==("rev-parse","HEAD^{tree}"):return "b"*40
            if args[0]=="status":return ""
            if args==("diff","--name-only",parent,sha):return "\n".join(sorted(u.BOOTSTRAP))
            if args[0]=="diff" and "--" in args:return ""
            raise AssertionError(args)
        read=lambda p:event if p=="event" else q
        self.assertEqual(u.context(env,git,read)[0]["sha"],sha)
        def changed(*args):return "worker/src/index.ts" if "--" in args else git(*args)
        with self.assertRaises(ValueError):u.context(env,changed,read)
        modern=modern_fixture()
        modern_read=lambda p:event if p=="event" else modern
        # The new request format requires one and only one changed request file.
        with self.assertRaises(ValueError):u.context(env,git,modern_read)
        def single_file(*args):
            if args==("diff","--name-only",parent,sha):return u.FILE
            return git(*args)
        self.assertEqual(u.context(env,single_file,modern_read)[0]["sha"],sha)
        def changed_modern(*args):return "worker/src/index.ts" if "--" in args else single_file(*args)
        with self.assertRaises(ValueError):u.context(env,changed_modern,modern_read)
if __name__=="__main__":unittest.main()
