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
