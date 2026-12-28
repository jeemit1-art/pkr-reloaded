#!/usr/bin/env python3
"""CL01: strict, read-only proof for a future coordinated Cloudflare release.

This is NOT a replacement for the current production release gate. It does
not deploy, write settings, query customer records, change DNS, activate
billing, or attest commercial/device/legal acceptance.
"""
import argparse
import copy
import contextlib
import io
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import unittest
from unittest import mock
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
SHA = re.compile(r"[a-f0-9]{40}")
UUID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
FRONTEND = "https://staging.mypkr.app"
API = "https://api-staging.mypkr.app"
PILOT = ("revisions", "stacks", "hand_terms", "ante_terms", "stages", "guests", "late_policy")

def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)

def exact_sha(value):
    require(isinstance(value, str) and SHA.fullmatch(value), "Exact candidate SHA required")
    return value

def deployment(value):
    require(isinstance(value, dict) and set(value) == {"deploymentId", "versionId"}
            and all(isinstance(v, str) and UUID.fullmatch(v) for v in value.values()),
            "Exact reviewed deployment/version identities required")
    return value

def verify_public(candidate, proof, cache, health):
    exact_sha(candidate)
    require(proof == {"schema": 1, "commit": candidate, "environment": "staging", "api_origin": API},
            "Branded frontend is not serving the accepted exact source and staging API")
    require(isinstance(cache, str) and "no-store" in {v.strip().lower() for v in cache.split(",")},
            "Frontend proof is cacheable")
    require(isinstance(health, dict) and health.get("ok") is True
            and health.get("service") == "pkr-reloaded-worker"
            and health.get("environment") == "staging"
            and health.get("staging_commit") == candidate and health.get("release_commit") == candidate,
            "Branded API is not serving the accepted exact source")
    require(all((health.get("offline_pilot") or {}).get(k) is True for k in PILOT),
            "Offline pilot capabilities are not verified")
    require((health.get("features") or {}).get("new_paid_checkout_configured") is False,
            "Staging paid checkout must remain disabled")

def verify_inventory(expected, before, after):
    require(set(expected) == {"frontend", "api"} and set(before) == set(expected)
            and set(after) == set(expected), "Incomplete staging deployment inventory")
    for key in expected:
        require(deployment(before[key]) == deployment(expected[key]) == deployment(after[key]),
                "Staging " + key + " deployment moved or differs from review")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def read_public(url):
    require(url in (FRONTEND + "/release-proof.json", API + "/health"), "Unexpected public endpoint")
    request = urllib.request.Request(url, headers={"Accept": "application/json", "Cache-Control": "no-cache"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=25) as response:
            raw = response.read(1024 * 1024 + 1)
            require(len(raw) <= 1024 * 1024, "Public release metadata too large")
            return json.loads(raw), response.headers.get("Cache-Control", "")
    except Exception:
        raise RuntimeError("Branded public release proof unavailable") from None

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True,
                                   stderr=subprocess.DEVNULL, timeout=30).strip()

def load_existing():
    spec = importlib.util.spec_from_file_location("pkr_branded", ROOT / "frontend/scripts/publish-branded-stage.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def run(candidate, expected):
    exact_sha(candidate)
    for v in expected.values():
        deployment(v)
    require(git("rev-parse", "HEAD") == candidate and
            not git("status", "--porcelain", "--untracked-files=no"), "Clean exact candidate checkout required")
    m = load_existing()
    token = os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN", "")
    require(bool(token), "Scoped GitHub read token required")
    m.current(candidate, token)
    # Reuse established provider helpers, but allow only GET requests here.
    def get(method, path, body=None):
        require(method == "GET" and body is None, "Provider mutation forbidden")
        return m.cloud(method, path)
    reviewed = json.loads((ROOT / ".github/pkr-branded-frontend-update.json").read_text())
    def inventory():
        zone = m.result(get, m.ZPATH)
        require(zone.get("id") == m.ZONE and zone.get("name") == "mypkr.app"
                and zone.get("status") == "active" and zone.get("account", {}).get("id") == m.pub.ACCOUNT,
                "Unexpected Cloudflare zone")
        domains = m.result(get, m.DPATH)
        require(m.domain_map(domains) == reviewed["domains"]
                and set(reviewed["domains"]) == set(m.DOMAINS)
                and all(reviewed["domains"][k]["service"] == v and reviewed["domains"][k]["zone_id"] == m.ZONE
                        for k, v in m.DOMAINS.items())
                and all(x.get("enabled", True) is True and x.get("previews_enabled", False) is False for x in domains),
                "Branded custom domain identity differs")
        require(m.result(get, m.ZPATH + "/workers/routes") == [], "Unexpected zone routes")
        bindings = m.result(get, m.SCRIPTS + "/" + m.TARGET + "/settings")["bindings"]
        require(len(bindings) == 1 and bindings[0].get("name") == "ASSETS"
                and bindings[0].get("type") == "assets", "Unexpected frontend binding")
        # Existing backend.settings() is GET-only and independently checks
        # staging secret binding types, isolated D1/KV and environment.
        settings = m.backend.settings()
        require(settings.get("PKR_RELEASE_COMMIT") == candidate
                and settings.get("FRONTEND_URL") == FRONTEND
                and settings.get("PKR_STAGE_BRANDED_ORIGINS") == "1"
                and settings.get("PKR_STRIPE_NEW_CHECKOUT_V1") == "0"
                and all(settings.get(k) == "1" for k in m.backend.FLAGS),
                "Staging API configuration differs from coordinated candidate")
        return {"frontend": m.active(get, m.TARGET), "api": m.active(get, m.API)}
    before = inventory()
    proof, cache = read_public(FRONTEND + "/release-proof.json")
    health, _ = read_public(API + "/health")
    verify_public(candidate, proof, cache, health)
    # Verify the legacy API health as well, since existing clients may use it.
    m.backend.health(candidate)
    after = inventory()
    verify_inventory(expected, before, after)
    m.current(candidate, token)
    return {"schema": 1, "candidate": candidate, "tree": exact_sha(git("rev-parse", "HEAD^{tree}")),
            "stagingDeployments": after, "exactHostedPairVerified": True,
            "authenticatedAcceptance": False, "commercialApproval": False,
            "productionMutation": False, "paidCheckoutEnabled": False}

def write_receipt(candidate, expected):
    # Existing backend phase diagnostics write to stdout. Keep stdout a
    # single machine-readable receipt; send diagnostics to stderr instead.
    with contextlib.redirect_stdout(sys.stderr):
        result = run(candidate, expected)
    print(json.dumps(result, indent=2))


class SyntheticTests(unittest.TestCase):
    def setUp(self):
        self.sha = "a" * 40
        self.proof = {"schema": 1, "commit": self.sha, "environment": "staging", "api_origin": API}
        self.health = {"ok": True, "service": "pkr-reloaded-worker", "environment": "staging",
                       "staging_commit": self.sha, "release_commit": self.sha,
                       "offline_pilot": dict.fromkeys(PILOT, True),
                       "features": {"new_paid_checkout_configured": False}}
        self.ids = {"frontend": {"deploymentId": "11111111-1111-1111-1111-111111111111",
                                 "versionId": "22222222-2222-2222-2222-222222222222"},
                    "api": {"deploymentId": "33333333-3333-3333-3333-333333333333",
                            "versionId": "44444444-4444-4444-4444-444444444444"}}

    def test_receipt_is_json_only_with_backend_diagnostics(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        receipt = {"candidate": self.sha, "commercialApproval": False}
        def diagnostic_run(candidate, expected):
            self.assertEqual(candidate, self.sha)
            self.assertEqual(expected, self.ids)
            print("PKR_STAGE_CHECK worker_settings PASS")
            return receipt
        with mock.patch(__name__ + ".run", side_effect=diagnostic_run), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            write_receipt(self.sha, self.ids)
        self.assertEqual(json.loads(stdout.getvalue()), receipt)
        self.assertIn("PKR_STAGE_CHECK worker_settings PASS", stderr.getvalue())

    def test_failed_run_emits_no_receipt(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        def failed_run(*args):
            print("PKR_STAGE_CHECK worker_settings FAIL")
            raise RuntimeError("Rejected")
        with mock.patch(__name__ + ".run", side_effect=failed_run), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            with self.assertRaises(RuntimeError):
                write_receipt(self.sha, self.ids)
        self.assertEqual(stdout.getvalue(), "")
        self.assertIn("FAIL", stderr.getvalue())

    def test_current_publisher_contract(self):
        # Imports the actual candidate's helpers without credentials or network.
        m = load_existing()
        self.assertEqual(m.DOMAINS, {"staging.mypkr.app": m.TARGET,
                                     "api-staging.mypkr.app": m.API})
        self.assertEqual(m.backend.BRANDED_FRONTEND, FRONTEND)
        for name in ("current", "cloud", "result", "domain_map", "active"):
            self.assertTrue(callable(getattr(m, name)))
        self.assertTrue(callable(m.backend.settings))
        self.assertTrue(callable(m.backend.health))

    def test_exact_pair(self):
        verify_public(self.sha, self.proof, "no-store, max-age=0", self.health)
        verify_inventory(self.ids, copy.deepcopy(self.ids), copy.deepcopy(self.ids))

    def test_frontend_refuses_stale_or_wrong_origin(self):
        for patch in ({"commit": "b" * 40}, {"environment": "production"},
                      {"api_origin": "https://api.mypkr.app"}, {"schema": 2}):
            with self.subTest(patch=patch), self.assertRaises(RuntimeError):
                verify_public(self.sha, {**self.proof, **patch}, "no-store", self.health)
        for cache in ("", "public, max-age=3600", "not-no-store"):
            with self.assertRaises(RuntimeError):
                verify_public(self.sha, self.proof, cache, self.health)

    def test_api_refuses_stale_or_incomplete_candidate(self):
        for patch in ({"staging_commit": "b" * 40}, {"release_commit": "b" * 40},
                      {"environment": "production"}, {"service": "wrong"}, {"ok": False},
                      {"offline_pilot": {}}, {"features": {}},
                      {"features": {"new_paid_checkout_configured": True}}):
            with self.subTest(patch=patch), self.assertRaises(RuntimeError):
                verify_public(self.sha, self.proof, "no-store", {**self.health, **patch})

    def test_refuses_moving_or_invalid_deployment(self):
        for key in self.ids:
            after = copy.deepcopy(self.ids)
            after[key]["versionId"] = "55555555-5555-5555-5555-555555555555"
            with self.assertRaises(RuntimeError):
                verify_inventory(self.ids, self.ids, after)
        with self.assertRaises(RuntimeError):
            deployment({"deploymentId": "not-a-uuid", "versionId": "bad"})
        with self.assertRaises(RuntimeError):
            verify_inventory(self.ids, {"frontend": self.ids["frontend"]}, self.ids)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--candidate")
    p.add_argument("--reviewed-deployments", type=Path,
                   help="Private non-secret JSON with frontend/api deploymentId and versionId")
    a = p.parse_args()
    if a.self_test:
        require(a.candidate is None and a.reviewed_deployments is None, "Self-test is offline only")
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(SyntheticTests)
        return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1
    require(a.candidate and a.reviewed_deployments, "Candidate and reviewed deployment IDs required")
    require(a.reviewed_deployments.stat().st_size <= 4096, "Deployment receipt too large")
    expected = json.loads(a.reviewed_deployments.read_text())
    require(isinstance(expected, dict) and set(expected) == {"frontend", "api"}, "Incomplete reviewed deployment IDs")
    write_receipt(a.candidate, expected)
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, ValueError, KeyError, AttributeError, TypeError, subprocess.SubprocessError):
        raise SystemExit("Cloudflare coordinated preflight stopped; inspect exact source, reviewed IDs and staging configuration. No deployment or acceptance implied.") from None
