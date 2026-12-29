#!/usr/bin/env python3
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("restore",Path(__file__).resolve().parents[1]/"scripts/verify-cloudflare-stage-package.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
pack=mod.pack

class StageRestoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        src=self.root/"src"
        src.mkdir()
        files={"config.json":"{}","workers/default/bundle/entry.js":"export default {};",
               "workers/default/assets/release-proof.json":json.dumps({"schema":1,"commit":"a"*40,"environment":"staging","api_origin":"https://pkr-reloaded-worker-staging.jeemit1.workers.dev"})}
        for name,value in files.items():
            p=src/name
            p.parent.mkdir(parents=True,exist_ok=True)
            p.write_text(value)
        env={"GITHUB_REPOSITORY":pack.REPOSITORY,"CI":"true","GITHUB_SHA":"a"*40,"PKR_SOURCE_TREE":"b"*40,"PKR_PR_HEAD_SHA":"c"*40,"GITHUB_RUN_ID":"123"}
        evidence={"schema":1,"sourceSha":"a"*40,"prHeadSha":"c"*40,"runId":"123","target":pack.TARGET,"lockSha256":pack.LOCK,
                  "localRuntimeVerified":True,"syntheticBrowserSuites":pack.SUITES,"remoteDeployment":False,"commercialApproval":False}
        self.pkg=self.root/"package"
        pack.package(src,pack.inventory(src),evidence,self.pkg,env)
        self.manifest=json.loads((self.pkg/"manifest.json").read_text())
        self.output=self.root/"restored"
        self.archive=self.pkg/self.manifest["archive"]

    def restore(self,**patch):
        args={"package":self.pkg,"output":self.output,"source":"a"*40,"head":"c"*40,"tree":"b"*40,"run":"123","expected_digest":self.manifest["archiveSha256"]}
        return mod.verify(**{**args,**patch})

    def rewrite_manifest(self):
        (self.pkg/"manifest.json").write_text(json.dumps(self.manifest))

    def replace_archive(self,rows):
        self.archive.unlink()
        with tarfile.open(self.archive,"w:gz") as tar:
            for name,content,kind in rows:
                member=tarfile.TarInfo(name)
                member.type=kind
                member.size=len(content)
                tar.addfile(member,io.BytesIO(content))
        self.manifest["archiveSha256"]=pack.sha256_file(self.archive)
        self.manifest["archiveBytes"]=self.archive.stat().st_size
        self.rewrite_manifest()

    def test_valid_restore(self):
        result=self.restore()
        self.assertFalse(result["deploymentAuthorised"])
        self.assertEqual(pack.inventory(self.output),self.manifest["files"])
        with self.assertRaises(ValueError):self.restore()

    def test_wrong_source_tree_run_and_hash(self):
        for patch in ({"source":"d"*40},{"head":"d"*40},{"tree":"d"*40},{"run":"456"},{"expected_digest":"0"*64}):
            with self.assertRaises(ValueError):self.restore(**patch)
            self.assertFalse(self.output.exists())

    def test_reject_traversal_duplicate_and_extra_archive(self):
        for path in ("../outside","workers//outside","workers/../outside","/outside","workers/\\outside","workers/./outside"):
            with self.assertRaises(ValueError):mod.checked_path(path)
        original=self.manifest["files"][:]
        self.manifest["files"].append(original[0])
        self.rewrite_manifest()
        with self.assertRaises(ValueError):self.restore()
        self.manifest["files"]=original
        self.replace_archive([(mod.PREFIX+"../outside",b"x",tarfile.REGTYPE)])
        with self.assertRaises(ValueError):self.restore()
        self.assertFalse(self.output.exists())

    def test_reject_same_size_tamper_and_symlink(self):
        for kind in (tarfile.REGTYPE,tarfile.SYMTYPE):
            row=self.manifest["files"][0]
            self.replace_archive([(mod.PREFIX+row["path"],b"x"*row["bytes"],kind)])
            with self.assertRaises(ValueError):self.restore()
            self.assertFalse(self.output.exists())

if __name__=="__main__":unittest.main()
