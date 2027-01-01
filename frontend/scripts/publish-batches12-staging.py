#!/usr/bin/env python3
"""Protected staging-only publication of the frozen Batches 1–2 candidate.

Never uses production credentials for a write. Reuses the existing reviewed
artifact, routing, binding, private export and code-publication helpers.
A partial migration is not retried or reversed automatically.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import tomllib
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

e = load("batch12_existing_publisher", HERE / "publish-existing-cloudflare-results.py")
m, pub, require = e.m, e.pub, e.require
r = e.f.r
rehearsal = load("batch12_private_rehearsal", ROOT / "worker/scripts/preflight-batches-1-2-release.py")
WORKFLOW = ".github/workflows/pkr-batches12-staging.yml"
# Exact release-control/test-only delta from the already accepted application.
CONTROL_FILES = {WORKFLOW, "frontend/scripts/publish-batches12-staging.py",
                 ".github/workflows/native-check.yml",
                 ".github/workflows/native-android-pilot.yml",
                 "frontend-clean/production/browser.cjs",
                 "native/tests/import-native-source.mjs",
                 "native/tests/dashboard-insights.test.mjs",
                 "native/tests/player-financial-view.test.mjs",
                 "frontend/scripts/launch-fixture.cjs",
                 "frontend/scripts/capture-launch-gallery.cjs",
                 "frontend/tests/game-night-polish.cjs",
                 "frontend/src/components/HomeAttentionPanel.tsx",
                 "frontend/src/components/PlayerRoomDashboard.tsx",
                 "frontend/tests/unified-player-access.cjs",
                 "frontend/tests/single-header-responsive.cjs",
                 "frontend/tests/app-experience.cjs",
                 "frontend/src/components/InstalledPageScroll.tsx",
                 "frontend/tests/page-scroll.cjs",
                 "frontend/tests/fixture-request-drain.cjs",
                 "frontend/tests/v5-home-navigation.cjs"}
REQUEST = ".github/pkr-batches12-staging-request.json"
ACCEPTANCE_BRANCH = "verification/pkr-batch2-acceptance-20261231"
ACCEPTED_SOURCE = "7857f8f2ee10d7296a820685140ee0a35bea60b5"
ACCEPTANCE_SUCCESSOR = "02b70c5270a31dd0e0a3ed4827e72cb9b15bec89"
ACCEPTANCE_RUNS = ((53064424631, ACCEPTED_SOURCE), (53069319130, ACCEPTANCE_SUCCESSOR))
ACCEPTANCE_PATH = ".github/workflows/pkr-batch2-acceptance.yml"
OLD_STAGE = "220ae6f0e6225ef28ddc9e2e37ad2d374de9fcce"
FLAGS = ("PKR_NOTIFICATION_DELIVERY_V2", "PKR_PAYMENT_HISTORY_V1")
MIGRATION_PATHS = {"worker/migrations/" + name for name in rehearsal.MIGRATIONS}
WORKERS = {name for pair in e.NAMES.values() for name in pair}

def migration_hashes():
    return {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
            for name in sorted(MIGRATION_PATHS)}

def validate_request(q, sha, hashes):
    require(isinstance(q, dict) and set(q) == {"schema", "source", "stage", "operation",
            "migrations", "baseline", "approval", "allow_production"},
            "Unexpected staging release request")
    require(q["schema"] == 1 and q["source"] == ACCEPTANCE_SUCCESSOR
            and q["stage"] == sha and q["operation"] == "batches12_existing_staging_pair"
            and q["approval"] == "apply_reviewed_additive_staging_migrations"
            and q["allow_production"] is False and q["migrations"] == hashes,
            "Exact source, migration hashes and isolated staging approval required")
    baseline = q["baseline"]
    require(isinstance(baseline, dict) and set(baseline) == WORKERS,
            "Complete current staging and production baseline required")
    for item in baseline.values():
        require(isinstance(item, dict) and set(item) == {"deploymentId", "versionId"}
                and all(isinstance(x, str) and m.UUID.fullmatch(x) and str(uuid.UUID(x)) == x
                        for x in item.values()),
                "Invalid reviewed deployment identity")
    return q

def context(env=os.environ):
    sha = env.get("GITHUB_SHA", "")
    require(env.get("CI") == "true" and env.get("GITHUB_REPOSITORY") == pub.REPO
            and env.get("GITHUB_REF") == pub.REF and env.get("GITHUB_REF_PROTECTED") == "true"
            and env.get("GITHUB_EVENT_NAME") in ("workflow_dispatch", "push")
            and env.get("GITHUB_WORKFLOW_REF") == pub.REPO + "/" + WORKFLOW + "@" + pub.REF
            and pub.SHA.fullmatch(sha) and pub.git("rev-parse", "HEAD") == sha
            and not pub.git("status", "--porcelain", "--untracked-files=no"),
            "Protected, exact staging release context required")
    event = pub.read_request_json(env["GITHUB_EVENT_PATH"])
    require((event.get("repository") or {}).get("id") == pub.REPO_ID
            and (event.get("repository") or {}).get("full_name") == pub.REPO
            and event.get("ref") in (pub.REF, pub.BRANCH), "Wrong dispatch identity")
    if env["GITHUB_EVENT_NAME"] == "push":
        parent = pub.git("rev-parse", "HEAD^")
        require(event.get("before") == parent and event.get("after") == sha
                and event.get("ref") == pub.REF
                and all(event.get(k) is False for k in ("forced", "created", "deleted"))
                and pub.git("diff", "--name-only", parent, sha) == REQUEST,
                "Separate protected release-request-only merge required")
        q = validate_request(pub.read_request_json(ROOT / REQUEST), parent, migration_hashes())
        allowed = CONTROL_FILES | {REQUEST}
    else:
        inputs = event.get("inputs") or {}
        require(set(inputs) == {"expected_commit", "release_request"}
                and inputs["expected_commit"] == sha
                and isinstance(inputs["release_request"], str)
                and len(inputs["release_request"]) < 16000, "Exact dispatch inputs required")
        q = validate_request(json.loads(inputs["release_request"]), sha, migration_hashes())
        allowed = CONTROL_FILES
    # The protected tree must match the verified application successor
    # apart from these staging release controls and the exact request.
    changes = set(pub.git("diff", "--name-only", ACCEPTANCE_SUCCESSOR, sha).splitlines())
    require(changes == allowed, "Unexpected application or release tooling change")
    require(set(pub.git("diff", "--name-only", OLD_STAGE, sha,
                        "--", "worker/migrations").splitlines()) == MIGRATION_PATHS,
            "Unexpected migration scope")
    require(not pub.git("diff", "--name-only", OLD_STAGE, sha, "--",
                        "worker/wrangler.toml", "worker/wrangler.staging.toml",
                        "worker/package-lock.json"), "Unexpected Worker config or lock change")
    return {"sha": sha, "tree": pub.git("rev-parse", "HEAD^{tree}")}, q

def source_ci(token):
    for run, sha in ACCEPTANCE_RUNS:
        d = e.exact_run(run, sha, ACCEPTANCE_BRANCH, token, path=ACCEPTANCE_PATH)
        attempt = d["run_attempt"]
        jobs = pub.github("/actions/runs/" + str(run) + "/attempts/" + str(attempt)
                          + "/jobs?per_page=100", token)
        rows = jobs["jobs"]
        require(jobs["total_count"] == len(rows) == 4
                and {j["name"] for j in rows} == {"Batch 2 / " + component
                    for component in ("worker", "frontend", "frontend-clean", "native")}
                and all(j["head_sha"] == sha and j["conclusion"] == "success"
                        and j["status"] == "completed" for j in rows),
                "All four exact acceptance jobs must pass")

def expected_bindings(before):
    by = {x["name"]: x for x in before}
    require(len(by) == len(before), "Duplicate binding")
    for flag in FLAGS:
        require(flag not in by or (by[flag]["type"] == "plain_text" and by[flag]["text"] == "0"),
                "Feature flag already active or has incompatible type")
        by[flag] = {"name": flag, "type": "plain_text", "text": "1"}
    return sorted(by.values(), key=lambda x: x["name"])

def config(sha, before):
    raw, expected = e.config("staging", sha, OLD_STAGE, before)
    plain = {b["name"]: b["text"] for b in e.api_signature(before) if b["type"] == "plain_text"}
    require(plain.get("PKR_SETTLEMENT_V2") == "1", "Staging settlement v2 is not enabled")
    wanted = expected_bindings(expected)
    require(raw.count("[vars]\n") >= 1, "Missing staging configuration variables")
    require(not any(flag in tomllib.loads(raw)["vars"] for flag in FLAGS), "Duplicate staged flag")
    raw = raw.replace("[vars]\n", "[vars]\n" + "".join(flag + ' = "1"\n' for flag in FLAGS), 1)
    parsed = tomllib.loads(raw)
    require(all(parsed["vars"].get(flag) == "1" for flag in FLAGS)
            and parsed["vars"]["PKR_ENV"] == "staging"
            and parsed["vars"]["PKR_STRIPE_NEW_CHECKOUT_V1"] == "0"
            and parsed["d1_databases"][0]["database_id"] == e.DB["staging"],
            "Unsafe staging flag or database configuration")
    return raw, wanted

def verify_inventory(baseline, routing):
    require(e.routes() == routing, "Existing domains or DNS changed")
    require(all(e.active(name) == value for name, value in baseline.items()),
            "Active deployment changed; independent recovery review required")

def verify_post(db, schema, records, tables):
    rehearsal.integrity(db)
    require(rehearsal.schema(db) == schema, "Hosted migration schema differs from private rehearsal")
    require(rehearsal.contents(db, tables) == records, "Original database records changed")
    require(all(db.execute('SELECT COUNT(*) FROM "' + name + '"').fetchone()[0] == 0
                for name in rehearsal.NEW), "Unexpected new records before activation")

def publish(identity, q, project, output, work, cli, token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED") == "1"
            and cli.is_file() and cli.is_absolute(), "Protected staging release not enabled")
    sha = identity["sha"]
    api, front = e.NAMES["staging"]
    baseline = q["baseline"]
    routing = e.routes()
    m.current(sha, token)
    verify_inventory(baseline, routing)
    e.verify_front("staging", OLD_STAGE)
    e.verify_api("staging", OLD_STAGE)
    e.frontend_binding(front)
    before = e.settings(api)
    inherited = e.verify_inheritance("staging", api, before)
    raw, wanted = config(sha, before)
    r.policy(1)
    evidence = {"schema": 1, "environment": "staging", "source": sha,
                "acceptedApplication": ACCEPTED_SOURCE, "baseline": baseline,
                "migrations": q["migrations"], "state": "preflight",
                "productionUnchanged": True, "authenticatedAcceptance": False}
    ep = work / "batches12-staging-evidence.json"
    def save(state):
        evidence["state"] = state
        m.save(ep, evidence)
    save("preflight")
    worker = ROOT / "worker"
    with tempfile.TemporaryDirectory(prefix="pkr-batches12-stage-private-") as directory:
        private = Path(directory)
        cfg = None
        try:
            with tempfile.NamedTemporaryFile("w", dir=worker, suffix=".toml",
                                             prefix="pkr-batches12-", delete=False) as f:
                cfg = Path(f.name)
                f.write(raw)
            args = [str(worker / "node_modules/.bin/wrangler"), "deploy", "--config",
                    str(cfg), "--keep-vars"]
            e.checked("worker_dry_run", m.cli_command,
                      args + ["--dry-run", "--outdir", str(private / "bundle")], worker)
            e.checked("frontend_dry_run", m.cli_command,
                      [str(cli), "deploy", "--prebuilt", "--dry-run", "--no-provision"], project)
            bookmark = e.bookmark("staging")
            db = e.checked("private_staging_restore", r.export_private, private / "before.sql")
            try:
                tables = {name for kind, name in rehearsal.schema(db) if kind == "table"}
                records = rehearsal.contents(db, tables)
                e.checked("exact_three_migrations_rehearsed", rehearsal.rehearse, db)
                schema = rehearsal.schema(db)
                verify_post(db, schema, records, tables)
            finally:
                db.close()
            require(e.bookmark("staging") == bookmark, "Staging records changed during backup")
            evidence["recoveryBookmark"] = bookmark
            save("private_rehearsal_passed")
            # Only these three already reviewed files; no migration discovery
            # or historical reconciliation. Do not run wrangler migrations apply.
            combined = private / "reviewed-additive.sql"
            combined.write_bytes(b"\n".join((ROOT / "worker/migrations" / name).read_bytes()
                                            for name in rehearsal.MIGRATIONS))
            m.current(sha, token)
            verify_inventory(baseline, routing)
            require(migration_hashes() == q["migrations"]
                    and e.api_signature(e.settings(api)) == e.api_signature(before)
                    and e.verify_inheritance("staging", api, before) == inherited
                    and e.bookmark("staging") == bookmark, "Staging source or provider state changed")
            r.policy(1)
            save("migration_requested")
            e.checked("apply_exact_staging_migrations", m.cli_command,
                      [str(worker / "node_modules/.bin/wrangler"), "d1", "execute", "DB",
                       "--config", "wrangler.staging.toml", "--remote", "--file", str(combined)],
                      worker, True)
            post = e.checked("post_migration_private_restore", r.export_private, private / "after.sql")
            try:
                e.checked("all_original_rows_preserved", verify_post, post, schema, records, tables)
            finally:
                post.close()
            r.policy(1)
            evidence["originalRecordsPreserved"] = True
            save("staging_migrations_verified")
            m.current(sha, token)
            verify_inventory(baseline, routing)
            require(e.api_signature(e.settings(api)) == e.api_signature(before)
                    and e.verify_inheritance("staging", api, before) == inherited,
                    "Staging bindings changed before activation")
            published = {}
            try:
                save("api_publish_requested")
                e.checked("api_publish", m.cli_command, args, worker, True)
                new_api = e.active(api)
                require(new_api != baseline[api], "New isolated API was not verified")
                published[api] = new_api
                evidence["brandedApi"] = new_api
                require(e.api_signature(e.settings(api)) == wanted, "New API bindings differ")
                e.checked("exact_api_health", e.verify_api, "staging", sha)
                verify_inventory({**baseline, **published}, routing)
                save("staging_api_verified")
                m.current(sha, token)
                save("frontend_publish_requested")
                e.checked("frontend_publish", m.cli_command,
                          [str(cli), "deploy", "--prebuilt", "--no-provision",
                           "--message", "PKR Batches 1–2 staging " + sha, "--tag", sha], project, True)
                new_front = e.active(front)
                require(new_front != baseline[front], "New isolated frontend was not verified")
                published[front] = new_front
                evidence["brandedFrontend"] = new_front
                e.checked("public_staging_pair", e.verify_front, "staging", sha, OLD_STAGE, output)
                e.checked("final_api_health", e.verify_api, "staging", sha)
                verify_inventory({**baseline, **published}, routing)
                require(e.api_signature(e.settings(api)) == wanted, "Final binding mismatch")
                e.frontend_binding(front)
                r.policy(1)
            except Exception:
                # Reuse existing conditional code rollback; never restore
                # or drop data, and refuse if a concurrent deployment moved.
                if published:
                    save("code_rollback_requested")
                    e.checked("code_rollback", e.rollback_pair, "staging",
                              baseline, published, routing, OLD_STAGE, evidence)
                    save("code_rollback_verified_migrations_retained")
                raise
            save("public_staging_pair_verified")
            print("PASS isolated staging migration and exact application publication; authenticated acceptance remains outstanding.", flush=True)
        finally:
            if cfg is not None:
                cfg.unlink(missing_ok=True)

def self_test():
    sha = "a" * 40
    baseline = {name: {"deploymentId": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
                       "versionId": "cccccccc-cccc-cccc-cccc-cccccccccccc"} for name in WORKERS}
    q = {"schema": 1, "source": ACCEPTANCE_SUCCESSOR, "stage": sha,
         "operation": "batches12_existing_staging_pair", "migrations": migration_hashes(),
         "baseline": baseline, "approval": "apply_reviewed_additive_staging_migrations",
         "allow_production": False}
    def rejected(fn, *args):
        try:
            fn(*args)
        except (RuntimeError, ValueError, AssertionError):
            return
        raise AssertionError("Unsafe request accepted")
    assert validate_request(q, sha, migration_hashes()) == q
    for change in ({"allow_production": True}, {"source": "d" * 40}, {"migrations": {}},
                   {"baseline": {}}, {"stage": "e" * 40}, {"approval": "unreviewed"}):
        rejected(validate_request, {**q, **change}, sha, migration_hashes())
    base = [{"name": "DB", "type": "d1", "id": e.DB["staging"]},
            {"name": "JWT_SECRET", "type": "secret_text"},
            {"name": FLAGS[0], "type": "plain_text", "text": "0"}]
    wanted = expected_bindings(base)
    assert base[2]["text"] == "0"
    assert {b["name"]: b for b in wanted}["DB"] == base[0]
    assert {b["name"]: b for b in wanted}["JWT_SECRET"] == base[1]
    assert all({b["name"]: b for b in wanted}[flag]["text"] == "1" for flag in FLAGS)
    rejected(expected_bindings, base + [{"name": FLAGS[1], "type": "secret_text"}])
    rejected(expected_bindings, wanted)
    rehearsal.self_test()
    print("PASS exact staging request, flag activation and synthetic migration guards")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("self-test", "prepare", "publish"))
    p.add_argument("--workspace", type=Path)
    p.add_argument("--cli", type=Path)
    a = p.parse_args()
    if a.mode == "self-test":
        self_test()
        return
    identity, q = context()
    token = os.environ.get("PKR_RELEASE_READ_TOKEN", "")
    require(token and a.workspace is not None, "Exact release token and workspace required")
    if a.mode == "prepare":
        require(not os.environ.get("CLOUDFLARE_API_TOKEN"), "Credential-free preparation required")
    source_ci(token)
    identity, size, outer = m.ready(identity, token, a.mode == "prepare")
    if a.mode == "prepare":
        identity, _, _ = m.verified_package(identity, size, outer, token, a.workspace)
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            for k in ("sha", "run", "artifact", "digest"):
                f.write(k + "=" + identity[k] + "\n")
        return
    require(a.cli is not None and all(identity[k] == os.environ.get(v) for k, v in
            (("sha", "EXPECTED_COMMIT"), ("run", "BUILD_RUN_ID"), ("artifact", "BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256", "")),
            "Protected package identity changed")
    identity, project, output = m.verified_package(identity, size, outer, token, a.workspace,
                                                   os.environ["BUILD_ARCHIVE_SHA256"])
    publish(identity, q, project, output, a.workspace, a.cli, token)

if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit("Batch 1–2 staging release stopped. Inspect the non-secret checkpoints and actual isolated provider state before any retry. No automatic database restore.") from None
