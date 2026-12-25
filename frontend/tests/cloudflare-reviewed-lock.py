#!/usr/bin/env python3
"""Exercise the exact committed lock, mutation and absence without any network."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("reviewed_lock",ROOT/"scripts/restore-cloudflare-reviewed-lock.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class ReviewedLockTests(unittest.TestCase):
    def setUp(self):
        self.source=ROOT/"cloudflare/package-lock.json"
        self.review=json.loads((ROOT/"cloudflare/package-lock.review.json").read_text())

    def test_exact_tracked_lock(self):
        self.assertEqual(mod.lock_bytes(self.review,self.source),self.source.read_bytes())

    def test_same_size_tamper_and_missing(self):
        data=self.source.read_bytes()
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)/"package-lock.json"
            p.write_bytes(bytes([data[0]^1])+data[1:])
            with self.assertRaises(ValueError):mod.lock_bytes(self.review,p)
            p.unlink()
            with self.assertRaises(ValueError):mod.lock_bytes(self.review,p)

    def test_wrong_repository_and_audit(self):
        for patch in ({"repository":"other/repo"},{"audit":{"total":1}},{"lockGitBlob":"0"*40}):
            with self.assertRaises(ValueError):mod.lock_bytes({**self.review,**patch},self.source)

if __name__=="__main__":unittest.main()
