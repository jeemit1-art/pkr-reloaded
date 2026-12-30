#!/usr/bin/env python3
"""T02/T03/T07 credential-free acceptance using distinct fictional builds."""
import importlib.util,json,tempfile,unittest
from pathlib import Path
P=Path(__file__).with_name('pkr-release-audit.py')
spec=importlib.util.spec_from_file_location('audit',P);a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
T='2026-12-30T12:00:00Z'; NOW=lambda:T

def raw(x):return json.dumps(x,sort_keys=True).encode()
def fixture(env,index):
    _,label,api=a.TARGETS[env];commit=str(index)*40;version=str(index)*64
    documents={'release-proof.json':raw({'schema':1,'commit':commit,'environment':label,'api_origin':api}),'app-version.json':raw({'schema':1,'version':version}),'manifest.json':raw({'name':'PKR '+str(index),'start_url':'/dashboard'})}
    approved={'environment':env,'commit':commit,'app_version':version,'manifest_sha256':a.sha256(documents['manifest.json']),'branch':'refs/heads/'+env,'built_at':T,'build_run':None if env=='development' else index,'inventory_sha256':'0'*64,'asset_sha256':{k:a.sha256(v) for k,v in documents.items()}}
    return approved,documents

class ReleaseAudit(unittest.TestCase):
    def setUp(self):
        pairs={env:fixture(env,i) for i,env in enumerate(a.TARGETS,1)};self.approved={k:v[0] for k,v in pairs.items()};self.documents={k:v[1] for k,v in pairs.items()}
    def read(self,env,asset):return self.documents[env][asset]
    def test_t02_three_distinct_builds(self):
        report=a.environment_report(self.approved,read=self.read,clock=NOW)
        self.assertEqual([r['commit'] for r in report['environments']],['1'*40,'2'*40,'3'*40]);self.assertEqual([r['app_version'] for r in report['environments']],['1'*64,'2'*64,'3'*64]);self.assertTrue(all(r['status']=='verified' and r['branch']=='refs/heads/'+r['environment'] and r['built_at']==T for r in report['environments']))
    def test_t02_missing_endpoint_no_inheritance(self):
        old=a.environment_report(self.approved,read=self.read,clock=NOW)['last_good']
        def read(env,asset):
            if env=='staging':raise TimeoutError()
            return self.read(env,asset)
        rows=a.environment_report(self.approved,old,read,NOW)['environments'];s=rows[1]
        self.assertEqual(s['status'],'unknown');self.assertIsNone(s['commit']);self.assertIsNone(s['branch']);self.assertIsNone(s['built_at']);self.assertEqual(s['last_verified']['commit'],'2'*40);self.assertEqual(rows[2]['commit'],'3'*40)
    def test_t02_no_approved_evidence(self):
        r=a.environment_report({'production':self.approved['production']},read=self.read,clock=NOW)
        self.assertIsNone(r['environments'][0]['commit']);self.assertIsNone(r['environments'][1]['last_verified']);self.assertEqual(r['environments'][2]['status'],'verified')
    def test_t03_stale_manifest_and_timeout_preserve_last_good(self):
        prior=a.environment_report(self.approved,read=self.read,clock=NOW)['last_good'];p=self.documents['production'];p['manifest.json']=raw({'name':'old PKR','start_url':'/dashboard'})
        r=a.environment_report(self.approved,prior,self.read,NOW);self.assertEqual(r['environments'][2]['status'],'mismatch');self.assertEqual(r['last_good']['production'],prior['production']);self.assertIn('manifest.json',r['environments'][2]['reason']);self.assertIn('Never restore',r['rollback_instructions'])
        def read(env,asset):
            if env=='production':raise TimeoutError()
            return self.read(env,asset)
        r=a.environment_report(self.approved,prior,read,NOW);self.assertEqual(r['environments'][2]['status'],'unknown');self.assertEqual(r['last_good']['production'],prior['production'])
    def test_t03_wrong_app_version(self):
        self.documents['production']['app-version.json']=raw({'schema':1,'version':'9'*64});r=a.check_release('production',self.approved['production'],self.read,NOW);self.assertEqual(r['status'],'mismatch');self.assertIsNone(r['branch'])
    def test_t03_wrong_environment(self):
        self.documents['production']=self.documents['staging'];r=a.check_release('production',self.approved['production'],self.read,NOW);self.assertEqual(r['status'],'unknown');self.assertIsNone(r['commit'])
    def test_t03_matching_build_updates_reference(self):
        old=a.environment_report(self.approved,read=self.read,clock=NOW)['last_good'];new,doc=fixture('production',4);self.approved['production']=new;self.documents['production']=doc;r=a.environment_report(self.approved,old,self.read,NOW);self.assertEqual(r['environments'][2]['status'],'verified');self.assertEqual(r['last_good']['production']['commit'],'4'*40);self.assertEqual(r['last_good']['staging'],old['staging'])
    def test_exact_restored_asset_inventory(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);assetroot=root/'assets';assetroot.mkdir();rows=[]
            for name,data in self.documents['production'].items():
                (assetroot/name).write_bytes(data);rows.append({'path':'assets/'+name,'bytes':len(data),'sha256':a.sha256(data)})
            inv=root/'inventory.json';inv.write_bytes(raw({'sourceSha':'3'*40,'sourceRef':'refs/heads/main','runId':'3','files':rows}));digest=a.sha256(inv.read_bytes());v=a.load_approved('production',root,inv,digest,'refs/heads/main',T,3);self.assertEqual(v['app_version'],'3'*64)
            (assetroot/'app-version.json').write_bytes(b'{}')
            with self.assertRaises(a.AuditError):a.load_approved('production',root,inv,digest,'refs/heads/main',T,3)
            with self.assertRaises(a.AuditError):a.load_approved('production',root,inv,'a'*64,'refs/heads/main',T,3)
    def _run(self,kind,job,step,jobid,extra=''):
        path={v:k for k,v in a.summary.WORKFLOWS.items()}[kind];run={'id':123,'path':path,'head_sha':'a'*40,'head_branch':'main','event':'push','status':'completed','conclusion':'failure','run_attempt':1,'repository':{'id':a.summary.REPO_ID},'head_repository':{'id':a.summary.REPO_ID},'secret':extra}
        jobs={'total_count':1,'jobs':[{'id':jobid,'run_id':123,'head_sha':'a'*40,'run_attempt':1,'status':'completed','name':job,'conclusion':'failure','started_at':'2026-12-30T12:00:00Z','completed_at':'2026-12-30T12:00:15Z','steps':[{'name':step,'number':3,'conclusion':'failure','started_at':'2026-12-30T12:00:02Z','completed_at':'2026-12-30T12:00:08Z','secret':extra}]}]}
        return run,jobs
    def test_t07_absent_setting(self):
        r,j=self._run('legacy','deploy-settlement-v2','Require Cloudflare Actions token before doing work',999,'FAKE-DO-NOT-PRINT');d=a.diagnostics(r,j);f=d['first_failure'];self.assertEqual(f['elapsed_seconds'],6);self.assertEqual(f['elapsed_basis'],'step');self.assertEqual(d['environment'],'production');self.assertTrue(f['job_url'].endswith('/job/999'));self.assertIn('protected Actions setting',f['remediation']);self.assertNotIn('FAKE-DO-NOT-PRINT',json.dumps(d))
    def test_t07_build_failure(self):
        r,j=self._run('candidate','build','Run bash frontend/scripts/build-production-workspace-rehearsal.sh --candidate',888,'SECRET=FAKE');d=a.diagnostics(r,j);self.assertEqual(d['environment'],'development');self.assertTrue(d['first_failure']['job_url'].endswith('/job/888'));self.assertIn('locally',d['first_failure']['remediation']);self.assertNotIn('SECRET=FAKE',json.dumps(d))
    def test_t07_unknown_labels_redacted(self):
        r,j=self._run('candidate','DYNAMIC SECRET=FAKE','SECRET=FAKE',777);d=a.diagnostics(r,j);self.assertNotIn('SECRET=FAKE',json.dumps(d));self.assertEqual(d['first_failure']['step'],'Step 3')
    def test_atomic_report(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'last-good.json';a.atomic_json(p,{'development':{'environment':'development'}});self.assertEqual(json.loads(p.read_text())['development']['environment'],'development');self.assertEqual(len(list(Path(d).iterdir())),1)

if __name__=='__main__': unittest.main(verbosity=2)
