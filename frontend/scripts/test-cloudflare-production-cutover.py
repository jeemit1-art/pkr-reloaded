#!/usr/bin/env python3
import importlib.util,unittest,io,contextlib,urllib.error,json,re,subprocess,tempfile,os
from pathlib import Path
s=importlib.util.spec_from_file_location("cutover",Path(__file__).with_name("publish-cloudflare-production.py"));p=importlib.util.module_from_spec(s);s.loader.exec_module(p)
class Migration(unittest.TestCase):
    def fixture(self):
        d={"deploymentId":"11111111-1111-4111-8111-111111111111","versionId":"22222222-2222-4222-8222-222222222222"}
        return dict(schema=1,main="a"*40,tree="b"*40,stage="c"*40,run="100",attempt="1",artifact="200",digest="d"*64,previous_live="e"*40,previous_api=d,stage_frontend=d,stage_api=d,routing_digest="f"*64,allow_domain_cutover=False)
    def test_scope(self):
        q=self.fixture();self.assertEqual(p.validate(q,q["main"],q["stage"],q["tree"]),q)
        for changes in ({"allow_domain_cutover":"true"},{"allow_new_checkout":True},{"main":"f"*40},{"attempt":"0"}):
            with self.assertRaises(ValueError):p.validate({**q,**changes},q["main"],q["stage"],q["tree"])
    def test_exact_hosting_control_scope(self):
        q=self.fixture();q.update(stage=p.review.HOSTING_STAGE,tree="d"*40)
        def git(*args):
            if args[0]=="ls-remote":return (q["stage"]+" "+p.STAGE) if args[-1]==p.STAGE else q["main"]+" refs/heads/main"
            if args[0]=="status":return ""
            if args[0]=="diff":return "\n".join(sorted(p.review.HOSTING_CONTROL_DIFF))
            if args[1]=="HEAD":return q["main"]
            return p.review.HOSTING_STAGE_TREE if args[1]==q["stage"]+"^{tree}" else q["tree"]
        env={"PKR_HOSTING_MIGRATION_ONLY":"1"}
        p.current(q,git,env)
        with self.assertRaises(RuntimeError):p.current(q,git,{})
        with self.assertRaises(RuntimeError):p.current(q,lambda *x:git(*x)+"\nM\tworker/src/index.ts" if x[0]=="diff" else git(*x),env)
    def test_safe_diagnostics(self):
        project={"id":p.legacy.PROJECT,"autoAssignCustomDomains":False}
        p.vercel_project_hold("fixture",lambda _:project)
        for row,code in (({"id":p.legacy.PROJECT},"AUTO_ASSIGNMENT_MISSING"),
                ({**project,"autoAssignCustomDomains":True},"AUTO_ASSIGNMENT_ENABLED"),
                ({**project,"autoAssignCustomDomains":None},"AUTO_ASSIGNMENT_ENABLED"),
                ({**project,"id":"other"},"WRONG_PROJECT")):
            with self.assertRaises(p.SafeStop) as e:p.vercel_project_hold("fixture",lambda _:row)
            self.assertEqual(p.failure_code(e.exception),code)
        def fail():
            raise urllib.error.HTTPError("https://fixture.invalid/secret","403" if False else 403,"SECRET-FIXTURE",{},None)
        stream=io.StringIO()
        with contextlib.redirect_stdout(stream):
            with self.assertRaises(urllib.error.HTTPError):p.phase("vercel_project_hold",fail)
        self.assertIn("FAIL HTTP_403",stream.getvalue())
        self.assertNotIn("SECRET-FIXTURE",stream.getvalue())
        self.assertNotIn("fixture.invalid",stream.getvalue())
        with self.assertRaises(ValueError):p.get_only("PUT","/not-called",{})
        with self.assertRaises(ValueError):p.phase("secret-fixture",lambda:None)
    def test_read_only_context(self):
        q=self.fixture();q.update(main=p.DIAGNOSTIC_BASE,tree=p.DIAGNOSTIC_TREE,stage=p.review.HOSTING_STAGE)
        head="9"*40
        env={"CI":"true","GITHUB_REPOSITORY":p.pub.REPO,"GITHUB_REF":"refs/heads/main","GITHUB_REF_PROTECTED":"true",
             "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_WORKFLOW_REF":p.pub.REPO+"/"+p.WORKFLOW+"@refs/heads/main",
             "GITHUB_SHA":head,"PKR_HOSTING_MIGRATION_ONLY":"1","PKR_PREFLIGHT_DIAGNOSTIC_ONLY":"1",
             "PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED":"0","PKR_CLOUDFLARE_CUTOVER_RECEIPT":json.dumps(q)}
        def git(*args):
            if args[0]=="ls-remote":return q["stage"]+" "+p.STAGE if args[-1]==p.STAGE else head+" refs/heads/main"
            if args[0]=="status":return ""
            if args[0]=="diff":return "\n".join(sorted(p.review.HOSTING_CONTROL_DIFF))
            if args[1]=="HEAD":return head
            return p.review.HOSTING_STAGE_TREE if args[1]==q["stage"]+"^{tree}" else q["tree"]
        self.assertEqual(p.diagnostic_context(env,git),q)
        for changes in ({"PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED":"1"},{"PKR_PREFLIGHT_DIAGNOSTIC_ONLY":"0"},
            {"GITHUB_REF_PROTECTED":"false"},{"GITHUB_REF":"refs/heads/other"},{"PKR_HOSTING_MIGRATION_ONLY":"0"},
            {"PKR_CLOUDFLARE_CUTOVER_RECEIPT":json.dumps({**q,"main":head})}):
            with self.assertRaises((ValueError,RuntimeError)):p.diagnostic_context({**env,**changes},git)
    def test_diagnostic_workflow_cli_preparation(self):
        # Exercise the real dependency guard with the actual install path and
        # exported values from the workflow, not a separate hard-coded fixture.
        root=Path(__file__).resolve().parents[2]
        wf=(root/".github/workflows/deploy-cloudflare-production.yml").read_text()
        diag=wf.split("\n  preflight-diagnostic:\n",1)[1]
        install,probe=diag.split("      - name: Diagnose prior exact candidate and provider read-only checks",1)
        directory=re.search(r'tools="\$RUNNER_TEMP/([^"]+)"',install).group(1)
        exports=re.search(r'^          export (.+)$',install,re.M).group(1)
        env=dict(x.split("=",1) for x in exports.split())
        env.update(CI="true",GITHUB_REPOSITORY=p.pub.REPO,GITHUB_SHA="a"*40)
        code="const guard=require(process.argv[1]);guard.verifyPreparation(JSON.parse(process.argv[2]),process.argv[3]);"
        result=subprocess.run(["node","-e",code,str(root/"frontend/scripts/patch-cloudflare-dependencies.cjs"),
            json.dumps(env),"/tmp/"+directory+"/frontend"],capture_output=True,text=True,timeout=15)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('--cli "$RUNNER_TEMP/'+directory+'/frontend/node_modules/.bin/cf"',probe)
        self.assertIn("continue-on-error: true",install)
        self.assertIn("steps.diagnostic_cli.outcome == 'success'",probe)
        live=wf.split("\n  deploy-settlement-v2:\n",1)[1].split("\n  preflight-diagnostic:\n",1)[0]
        self.assertNotIn("continue-on-error: true",live)
    def test_diagnostic_cli_unavailable_is_safe(self):
        calls=[]
        def run(*args):calls.append(args)
        with tempfile.TemporaryDirectory() as tmp:
            cli=Path(tmp)/"cf";project=Path(tmp)
            with self.assertRaises(p.SafeStop) as e:
                p.diagnostic_dry_run(cli,project,{"PKR_DIAGNOSTIC_CLI_READY":"1"},run)
            self.assertEqual(e.exception.code,"CLI_NOT_READY")
            cli.touch()
            with self.assertRaises(p.SafeStop):
                p.diagnostic_dry_run(cli,project,{"PKR_DIAGNOSTIC_CLI_READY":"0"},run)
            self.assertEqual(calls,[])
            p.diagnostic_dry_run(cli,project,{"PKR_DIAGNOSTIC_CLI_READY":"1"},run)
            self.assertEqual(calls,[([str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)])
    def test_public_transport(self):
        calls=[]
        def stage(kind):
            calls.append(kind);return ({"commit":"fixture"},{"Cache-Control":"no-store"})
        self.assertEqual(p.public("https://staging.mypkr.app","/release-proof.json",stage),{"commit":"fixture"})
        self.assertEqual(p.public("https://api-staging.mypkr.app","/health",stage),{"commit":"fixture"})
        self.assertEqual(calls,["branded-frontend-proof","branded-api-health"])
        with self.assertRaises(ValueError):p.public("https://staging.mypkr.app","/release-proof.json",lambda _:({},{"Cache-Control":"public"}))
        with self.assertRaises(ValueError):p.public("https://fixture.invalid","/health")
        def run(cmd,**kw):
            self.assertEqual(cmd[0:2],["node","-e"])
            self.assertEqual(cmd[-1],p.HOSTED+"/release-proof.json")
            self.assertEqual(set(kw["env"]),{"PATH"})
            return subprocess.CompletedProcess(cmd,0,json.dumps({"status":200,"cacheControl":"no-store","body":{"schema":1}}),"")
        self.assertEqual(p.node_public(p.HOSTED,"/release-proof.json",run),{"schema":1})
        def denied(cmd,**kw):return subprocess.CompletedProcess(cmd,0,'{"status":403}',"")
        with self.assertRaises(p.pub.diag.ReadFailure) as e:p.node_public(p.HOSTED,"/release-proof.json",denied)
        self.assertEqual(p.failure_code(e.exception),"HTTP_403")
        # Exercise the actual Node program with a local fictional fetch response.
        # Assert no redirect/auth is sent, no live connection is performed.
        prefix="global.fetch=async(url,options)=>{if(options.redirect!=='manual'||options.credentials!=='omit')throw Error('unsafe');return new Response(JSON.stringify({schema:1}),{headers:{'content-type':'application/json','cache-control':'no-store'}});};"
        r=subprocess.run(["node","-e",prefix+p.PUBLIC_PROBE_JS,p.HOSTED+"/release-proof.json"],capture_output=True,text=True,timeout=15)
        self.assertEqual(r.returncode,0)
        self.assertEqual(json.loads(r.stdout),{"status":200,"cacheControl":"no-store","body":{"schema":1}})
    def test_legacy_live_identity_and_exact_missing_proof(self):
        q=self.fixture();q["previous_live"]=p.LEGACY_LIVE_SHA
        uid=p.LEGACY_LIVE_DEPLOYMENT
        receipt={k:q[k] for k in ("main","stage","previous_live","previous_api")}
        receipt["previous_frontend_deployment"]=uid
        env={"VERCEL_TOKEN":"fictional","PKR_M0_PRESERVATION_RECEIPT":json.dumps(receipt)}
        alias={"alias":"mypkr.app","projectId":p.legacy.PROJECT,"deploymentId":uid}
        deploy={"id":uid,"name":"pkr-reloaded","projectId":p.legacy.PROJECT,"target":"production","readyState":"READY",
                "meta":{"githubOrg":"jeemit1-art","githubRepo":"pkr-reloaded","githubCommitSha":p.LEGACY_LIVE_SHA,"githubCommitRef":"main"},
                "url":"pkr-reloaded-fixture-jeemit1-arts-projects.vercel.app"}
        def api(path,token,**kw):
            self.assertEqual(token,"fictional")
            if path=="/v4/aliases/mypkr.app":return alias
            self.assertEqual(path,"/v13/deployments/"+uid)
            return deploy
        def missing(*args):raise p.pub.diag.ReadFailure(404)
        def home(origin,path):self.assertEqual((origin,path),(p.LIVE,"/"));return True
        p.require_live_web(q,missing,api,home,env)
        p.require_live_web(q,lambda *_:p.proof(q["previous_live"],"production",p.p.API),api,lambda *_:self.fail("Unexpected fallback"),env)
        with self.assertRaises(ValueError):p.require_live_web(q,missing,api,lambda *_:False,env)
        with self.assertRaises(p.pub.diag.ReadFailure):p.require_live_web(q,lambda *_:(_ for _ in ()).throw(p.pub.diag.ReadFailure(403)),api,home,env)
        with self.assertRaises(ValueError):p.require_live_web(q,lambda *_:{"wrong":True},api,home,env)
        wrong_alias=lambda path,token,**kw:{**alias,"deploymentId":"dpl_other"} if path.startswith("/v4/") else deploy
        with self.assertRaises(ValueError):p.require_live_web(q,missing,wrong_alias,home,env)
        wrong_deploy=lambda path,token,**kw:alias if path.startswith("/v4/") else {**deploy,"meta":{**deploy["meta"],"githubCommitSha":"a"*40}}
        with self.assertRaises(RuntimeError):p.require_live_web(q,missing,wrong_deploy,home,env)
        with self.assertRaises(ValueError):p.require_live_web(q,missing,api,home,{**env,"PKR_M0_PRESERVATION_RECEIPT":"{}"})
        other={**q,"previous_live":"a"*40}
        other_env={**env,"PKR_M0_PRESERVATION_RECEIPT":json.dumps({**receipt,"previous_live":"a"*40})}
        with self.assertRaises(p.pub.diag.ReadFailure):p.require_live_web(other,missing,wrong_deploy,home,other_env)
    def test_routing_reads_are_independent_and_classified(self):
        calls=[]
        def read(method,path):
            self.assertEqual(method,"GET");calls.append(path)
            if path==p.m.ZPATH:return {"result":{"name":"mypkr.app","id":p.m.ZONE,"status":"active"}}
            if path==p.m.DPATH:return {"result":[],"result_info":{"total_count":0}}
            if path.endswith("/workers/routes"):raise p.m.backend.ReadFailure(403)
            self.assertTrue(path.endswith("/dns_records?per_page=100"));return {"result":[],"result_info":{"total_count":0}}
        stream=io.StringIO()
        with contextlib.redirect_stdout(stream):
            with self.assertRaises(ValueError):p.routing(read,True)
        self.assertEqual(len(calls),4)
        self.assertIn("routing_routes FAIL HTTP_403",stream.getvalue())
        self.assertIn("routing_dns PASS",stream.getvalue())
        self.assertEqual(p.failure_code(p.m.backend.ReadFailure(403)),"HTTP_403")
        with self.assertRaises(ValueError):p.routing_domains(lambda *_:{"result":[],"result_info":{"total_count":1}})
    def test_current_backup_bookmark(self):
        q=self.fixture();r={k:q[k] for k in ("main","stage","previous_live","previous_api")}
        bookmark="000005b6-00000008-00005150-ab33808aca7fc7c3b142ec8f86137de5"
        r.update(database=p.m0.PRODUCTION_DB,backup_bookmark=bookmark)
        env={"PKR_M0_PRESERVATION_RECEIPT":json.dumps(r)}
        p.verify_backup_checkpoint(q,lambda *_:{"result":{"bookmark":bookmark}},env)
        with self.assertRaises(p.SafeStop) as e:p.verify_backup_checkpoint(q,lambda *_:{"result":{"bookmark":"different"}},env)
        self.assertEqual(p.failure_code(e.exception),"BACKUP_CHECKPOINT_CHANGED")
    def test_routing(self):
        q=self.fixture();d={"staging.mypkr.app":{"id":"stage","service":p.m.TARGET,"zone_id":p.m.ZONE}}
        web={"id":"web","name":"mypkr.app","type":"A","content":"216.198.79.1","proxied":False}
        mail={"id":"mail","name":"mypkr.app","type":"MX","content":"mail.fixture"}
        rows=[mail,web];q["routing_digest"]=p.fingerprint(d,rows)
        self.assertEqual(p.before_routing(q,d,rows),web)
        with self.assertRaises(ValueError):p.before_routing(q,d,[web])
        self.assertTrue(p.stable_nonweb(rows,[mail,{**web,"content":"new"}]))
        self.assertFalse(p.stable_nonweb(rows,[web]))
        changed={**d,"mypkr.app":{"id":"live","service":p.TARGET,"zone_id":p.m.ZONE}}
        with self.assertRaises(ValueError):p.before_routing({**q,"routing_digest":p.fingerprint(changed,rows)},changed,rows)
if __name__=="__main__":unittest.main()
