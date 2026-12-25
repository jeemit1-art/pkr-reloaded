#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("pack",Path(__file__).resolve().parents[1]/"scripts/package-cloudflare-stage.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class StagePackageTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)/"output"
        self.root.mkdir()
        self.env={"GITHUB_REPOSITORY":mod.REPOSITORY,"CI":"true","GITHUB_SHA":"a"*40,
                  "PKR_SOURCE_TREE":"b"*40,"PKR_PR_HEAD_SHA":"c"*40,"GITHUB_RUN_ID":"123"}
        self.proof={"schema":1,"sourceSha":"a"*40,"prHeadSha":"c"*40,"runId":"123",
                    "target":mod.TARGET,"lockSha256":mod.LOCK,"localRuntimeVerified":True,
                    "syntheticBrowserSuites":mod.SUITES,"remoteDeployment":False,"commercialApproval":False}
        self.write("config.json","{}")
        self.write("workers/default/bundle/entry.js","export default {};")
        self.write("workers/default/assets/release-proof.json",json.dumps({"schema":1,"commit":"a"*40,
                   "environment":"staging","api_origin":"https://pkr-reloaded-worker-staging.jeemit1.workers.dev"}))
        self.snapshot=mod.inventory(self.root)

    def write(self,name,content):
        p=self.root/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(content)

    def test_exact_archive_and_identity(self):
        out=Path(self.tmp.name)/"package"
        mod.package(self.root,self.snapshot,self.proof,out,self.env)
        manifest=json.loads((out/"manifest.json").read_text())
        self.assertEqual(manifest["sourceTree"],"b"*40)
        self.assertFalse(manifest["remoteDeployment"])
        archive=out/manifest["archive"]
        self.assertEqual(manifest["archiveSha256"],mod.sha256_file(archive))
        with tarfile.open(archive,"r:gz") as t:
            self.assertEqual(t.getnames(),[".cloudflare/output/v1/"+row["path"] for row in self.snapshot])
            self.assertTrue(all(x.isfile() for x in t.getmembers()))

    def test_reject_modified_output(self):
        self.write("workers/default/bundle/entry.js","changed")
        with self.assertRaises(ValueError):
            mod.package(self.root,self.snapshot,self.proof,Path(self.tmp.name)/"bad",self.env)

    def test_reject_wrong_proof(self):
        for patch in ({"sourceSha":"d"*40},{"localRuntimeVerified":False},{"remoteDeployment":True},
                      {"syntheticBrowserSuites":[]},{"lockSha256":"0"*64},{"target":"pkr-reloaded-frontend"}):
            with self.assertRaises(ValueError):
                mod.validate_evidence({**self.proof,**patch},self.env)

    def test_reject_private_files_and_symlink(self):
        self.write("workers/default/assets/.env","synthetic")
        with self.assertRaises(ValueError):mod.inventory(self.root)
        (self.root/"workers/default/assets/.env").unlink()
        (self.root/"bad").symlink_to(self.root/"config.json")
        with self.assertRaises(ValueError):mod.inventory(self.root)

    def test_reject_production_proof(self):
        self.write("workers/default/assets/release-proof.json",json.dumps({"schema":1,"commit":"a"*40,
            "environment":"production","api_origin":"https://pkr-reloaded-worker.jeemit1.workers.dev"}))
        with self.assertRaises(ValueError):mod.read_proof(self.root,mod.inventory(self.root),"a"*40)

if __name__=="__main__":unittest.main()
