#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import json
import unittest
from copy import deepcopy
import ast
import io
import os
import tempfile
from contextlib import ExitStack,redirect_stdout
from unittest.mock import patch
root=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location("update",root/"frontend/scripts/update-branded-stage-frontend.py")
u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
# Provider identities used by the regression must not change when a new
# approved request replaces the historical request file. All three schemas are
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
def independent_fixture():
    separate=modern_fixture()
    separate.update(schema=3,production={**separate["production"],"sha":"e"*40})
    separate["production_frontend"]["sha"]="f"*40
    return separate
class Tests(unittest.TestCase):
    def test_request(self):
        for candidate in (q,modern_fixture(),independent_fixture(),request):
            u.validate_request(candidate,candidate["base_sha"])
            flags=["allow_production","allow_api_publish","allow_billing","allow_domain_changes"]
            if candidate["schema"] in (2,3):flags.append("allow_database_changes")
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
        # The production API remains at e while a later frontend-only
        # deployment is at f. Exact independent versions still must match.
        separate=independent_fixture()
        u.validate_request(separate,separate["base_sha"])
        self.assertEqual(u.inventory(separate,versions[m.TARGET],read),separate["domains"])
        for invalid in ({**separate,"production":modern["production"]},
                        {**separate,"production":{**separate["production"],"sha":"not-a-sha"}},
                        {**separate,"schema":2}):
            with self.assertRaises(ValueError):u.validate_request(invalid,separate["base_sha"])
        swapped=deepcopy(separate)
        swapped["production"]["sha"]=separate["production_frontend"]["sha"]
        with self.assertRaises(ValueError):u.inventory(swapped,versions[m.TARGET],read)
        old_api=deepcopy(versions[u.PROD]);versions[u.PROD]["deploymentId"]="3"*36
        with self.assertRaises(ValueError):u.inventory(separate,versions[m.TARGET],read)
        versions[u.PROD]=old_api
        # An old schema 2 request must not silently accept split source SHAs.
        old_assumption=deepcopy(modern);old_assumption["production_frontend"]["sha"]="f"*40
        with self.assertRaises(ValueError):u.inventory(old_assumption,versions[m.TARGET],read)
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
    def test_every_publisher_phase_is_registered(self):
        source=root/"frontend/scripts/update-branded-stage-frontend.py"
        tree=ast.parse(source.read_text())
        labels=set()
        for call in ast.walk(tree):
            if isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id=="phase":
                self.assertTrue(call.args and isinstance(call.args[0],ast.Constant)
                                and isinstance(call.args[0].value,str),"Every phase must have a fixed label")
                labels.add(call.args[0].value)
        self.assertTrue(labels)
        self.assertEqual(labels-u.pub.diag.LABELS,set(),"Unregistered publisher diagnostic labels")
        self.assertTrue({"existing_batch12_schema","unchanged_batch12_schema"}<=labels)

    def test_post_cutover_publish_control_flow_without_provider(self):
        # Execute the complete actual publisher (including the actual phase
        # dispatcher, evidence writes and schema checks) against fictional
        # provider and CLI responses. No credentials, network or real CLI.
        for missing_at in (None,1,2):
            with self.subTest(missing_at=missing_at),tempfile.TemporaryDirectory() as temp,ExitStack() as stack:
                work=Path(temp)
                cli=work/"fictional-cf";cli.touch()
                modern=independent_fixture()
                old=u.m.baseline_ids(modern["previous_frontend"])
                new=u.m.baseline_ids(baseline(99,"f"))
                identity={"sha":"f"*40,"tree":"a"*40,"run":"1","artifact":"2","digest":"b"*64}
                checks=[];commands=[];schema_reads=[];deployed=[]
                def schema_read(method,path,body):
                    self.assertEqual(method,"POST")
                    self.assertEqual(path,"/d1/database/"+u.m.backend.DB+"/query")
                    self.assertTrue(body["sql"].startswith("SELECT name,type FROM sqlite_master WHERE name IN ("))
                    schema_reads.append(body["sql"])
                    return [{"results":[{"name":name,"type":"table"} for name in u.BATCH12_TABLES
                                        if not (len(schema_reads)==missing_at and name==u.BATCH12_TABLES[0])]}]
                original_schema=u.batch12_schema
                def inventory(actual,version):
                    self.assertEqual(actual,modern)
                    self.assertEqual(version,new if deployed else old)
                    checks.append(("inventory",bool(deployed)))
                    return modern["domains"]
                def run(args,cwd,credentialed=False,timeout=600):
                    commands.append((args,credentialed))
                    if args[0]==str(cli):
                        self.assertEqual(cwd,work)
                        self.assertEqual(args[1:3],["deploy","--prebuilt"])
                        self.assertIn("--no-provision",args)
                        if credentialed:
                            self.assertNotIn("--dry-run",args)
                            self.assertEqual(args[-2:],["--tag",identity["sha"]])
                            self.assertEqual(len(schema_reads),1)
                            self.assertFalse(deployed)
                            deployed.append(True)
                        else:self.assertIn("--dry-run",args)
                    else:
                        self.assertEqual(args[0],"node")
                        self.assertFalse(credentialed)
                        self.assertTrue(deployed)
                def no_provider(*args,**kwargs):
                    self.fail("Unexpected real provider call")
                stack.enter_context(patch.dict(os.environ,{"PKR_STAGE_FRONTEND_RELEASE_ENABLED":"1"},clear=True))
                stack.enter_context(patch.object(u.m,"cloud",side_effect=no_provider))
                stack.enter_context(patch.object(u.m,"current"))
                stack.enter_context(patch.object(u,"inventory",side_effect=inventory))
                stack.enter_context(patch.object(u,"api_baseline",return_value={"verified":True}))
                stack.enter_context(patch.object(u.m.backend,"schema"))
                stack.enter_context(patch.object(u.m.backend,"health"))
                stack.enter_context(patch.object(u.m.backend,"verify_cloudflare_frontend"))
                stack.enter_context(patch.object(u,"batch12_schema",side_effect=lambda:original_schema(schema_read)))
                stack.enter_context(patch.object(u,"verify_frontend"))
                stack.enter_context(patch.object(u.m,"cli_command",side_effect=run))
                active=stack.enter_context(patch.object(u.m,"active",side_effect=lambda read,name:new if name==u.m.TARGET and deployed else old))
                output=stack.enter_context(redirect_stdout(io.StringIO()))
                if missing_at is None:
                    u.publish(identity,modern,work,work,work,cli,"fictional-token")
                    self.assertEqual(len(schema_reads),2)
                    self.assertEqual(len(deployed),1)
                    self.assertEqual(len(commands),4)
                    self.assertEqual(active.call_count,1)
                    evidence=json.loads((work/"rollout-evidence.json").read_text())
                    self.assertEqual(evidence["state"],"public_staging_verified")
                    self.assertEqual(evidence["production"],modern["production"])
                    self.assertEqual(evidence["productionFrontend"],modern["production_frontend"])
                    self.assertFalse(evidence["databaseChangesAllowed"])
                    self.assertIn("PKR_STAGE_CHECK existing_batch12_schema PASS",output.getvalue())
                    self.assertIn("PKR_STAGE_CHECK unchanged_batch12_schema PASS",output.getvalue())
                else:
                    with self.assertRaises(ValueError):
                        u.publish(identity,modern,work,work,work,cli,"fictional-token")
                    self.assertEqual(len(schema_reads),missing_at)
                    self.assertEqual(len(deployed),missing_at-1)
                    if missing_at==1:
                        self.assertEqual(commands,[])
                        self.assertFalse((work/"rollout-evidence.json").exists())
                    else:
                        self.assertEqual(json.loads((work/"rollout-evidence.json").read_text())["state"],"frontend_published")
                self.assertEqual(sum(credentialed for _,credentialed in commands),len(deployed))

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
        independent=independent_fixture()
        independent_read=lambda p:event if p=="event" else independent
        with self.assertRaises(ValueError):u.context(env,git,independent_read)
        self.assertEqual(u.context(env,single_file,independent_read)[0]["sha"],sha)
        def changed_modern(*args):return "worker/src/index.ts" if "--" in args else single_file(*args)
        with self.assertRaises(ValueError):u.context(env,changed_modern,modern_read)
        with self.assertRaises(ValueError):u.context(env,changed_modern,independent_read)
if __name__=="__main__":unittest.main()
