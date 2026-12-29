#!/usr/bin/env python3
"""Branded packaging must be explicit and must never pass the legacy gate."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("restore",Path(__file__).resolve().parents[1]/"scripts/verify-cloudflare-stage-package.py")
restore=importlib.util.module_from_spec(spec)
spec.loader.exec_module(restore)
pack=restore.pack

class BrandedStagePackageTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.src=self.root/"src"
        self.src.mkdir()
        self.env={"GITHUB_REPOSITORY":pack.REPOSITORY,"CI":"true","GITHUB_SHA":"a"*40,
                  "PKR_SOURCE_TREE":"b"*40,"PKR_PR_HEAD_SHA":"c"*40,"GITHUB_RUN_ID":"123"}
        self.evidence={"schema":1,"sourceSha":"a"*40,"prHeadSha":"c"*40,"runId":"123",
                       "target":pack.BRANDED_TARGET,"lockSha256":pack.LOCK,"localRuntimeVerified":True,
                       "syntheticBrowserSuites":pack.SUITES,"remoteDeployment":False,"commercialApproval":False,
                       "stageProfile":"branded","apiOrigin":pack.BRANDED_API}
        for name,value in {"config.json":"{}","workers/default/bundle/entry.js":"export default {};"}.items():
            p=self.src/name
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text(value)
        self.set_origin(pack.BRANDED_API)
        self.pkg=self.root/"package"
    def set_origin(self,origin):
        p=self.src/"workers/default/assets/release-proof.json"
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(json.dumps({"schema":1,"commit":"a"*40,"environment":"staging","api_origin":origin}))
    def package(self):
        pack.package(self.src,pack.inventory(self.src),self.evidence,self.pkg,self.env,profile="branded")
        return json.loads((self.pkg/"manifest.json").read_text())
    def verify(self,manifest,profile="legacy"):
        return restore.verify(self.pkg,self.root/"restored","a"*40,"c"*40,"b"*40,"123",manifest["archiveSha256"],profile=profile)
    def test_branded_explicit_and_legacy_denied(self):
        m=self.package()
        self.assertEqual(m["apiOrigin"],pack.BRANDED_API)
        self.assertEqual(m["stageProfile"],"branded")
        self.assertEqual(m["targetRequested"],pack.BRANDED_TARGET)
        with self.assertRaises(ValueError):self.verify(m)
        result=self.verify(m,"branded")
        self.assertFalse(result["deploymentAuthorised"])
        self.assertEqual(result["apiOrigin"],pack.BRANDED_API)
        self.assertEqual(pack.inventory(self.root/"restored"),m["files"])
    def test_package_legacy_default_rejects_branded(self):
        with self.assertRaises(ValueError):
            pack.package(self.src,pack.inventory(self.src),self.evidence,self.pkg,self.env)
        self.assertFalse(self.pkg.exists())
    def test_branded_proof_rejects_every_other_origin(self):
        for origin in [pack.LEGACY_API,"https://api.mypkr.app","http://api-staging.mypkr.app","https://api-staging.mypkr.app.example.invalid"]:
            self.set_origin(origin)
            with self.assertRaises(ValueError):self.package()
        self.assertFalse(self.pkg.exists())
    def test_missing_or_mismatched_evidence(self):
        for patch in [{"stageProfile":"legacy"},{"target":pack.TARGET},{"apiOrigin":pack.LEGACY_API},{"commercialApproval":True},{"remoteDeployment":True}]:
            with self.assertRaises(ValueError):
                pack.validate_evidence({**self.evidence,**patch},self.env,"branded")
        with self.assertRaises(ValueError):pack.validate_evidence(self.evidence,self.env,"production")
    def test_tampered_profile_rejected(self):
        m=self.package()
        changed={**m,"apiOrigin":pack.LEGACY_API}
        (self.pkg/"manifest.json").write_text(json.dumps(changed))
        with self.assertRaises(ValueError):self.verify(m,"branded")
        self.assertFalse((self.root/"restored").exists())

if __name__=="__main__":unittest.main()
