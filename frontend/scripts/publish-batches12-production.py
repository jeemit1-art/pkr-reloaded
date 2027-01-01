#!/usr/bin/env python3
"""Protected production-only continuation of the verified Batches 1–2 release.

No automatic data restore, domain cutover, billing or credential changes.
Only the three exact staged additive migrations are permitted. A separate
reviewed release request and protected production environment are required.
"""
import argparse
import json
import os
from pathlib import Path
import tempfile
import tomllib

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
import importlib.util
def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

s = load("batches12_staging", HERE / "publish-batches12-staging.py")
e, m, pub, require = s.e, s.m, s.pub, s.require
p, r, rehearsal = e.p, e.r, s.rehearsal
STAGE = "58e0480ffd144b2ecc1805e4982e06debdc324fd"
STAGE_RUN = 53075744600
OLD = "95fcb9abfd8450fa384065883b2aec72c806c28b"
REF = "refs/heads/main"
WORKFLOW = ".github/workflows/pkr-batches12-production.yml"
REQUEST = ".github/pkr-batches12-production-request.json"
# The hosted application remains exactly the accepted staging runtime.
# These reviewed changes are production controls and offline browser tests only.
CONTROL = {WORKFLOW, "frontend/scripts/publish-batches12-production.py",
           "frontend/tests/app-experience.cjs", "frontend/tests/fixture-https-transport.cjs",
           "frontend/tests/single-header-responsive.cjs",
           ".github/workflows/pkr-batches12-browser-transport.yml"}
CHECKS = {"host_sign_in_and_home", "player_sign_in_and_private_club", "payments_and_history",
          "attendance_and_invitations", "notification_preferences_and_device", "installed_mobile_navigation"}
BASELINE = {
    "pkr-reloaded-frontend": {"deploymentId": "a5facf61-a74d-4273-acd5-4fbee93c92d2", "versionId": "d0d32b2d-fda7-4dcc-84f8-a62702477aeb"},
    "pkr-reloaded-worker": {"deploymentId": "71015c1c-92d3-4ed5-ae3b-e3b7b74cf3bf", "versionId": "fee39834-c5b3-4278-971e-6858f16cde01"},
}
STAGE_VERSIONS = {"pkr-reloaded-frontend-branded-staging": "abd0135e-dc58-4325-a3cd-5c3febc9a27b",
                  "pkr-reloaded-worker-staging": "45f61125-a6b6-4d50-9f69-6a199f8d0cb4"}

def validate(q, parent, hashes):
    require(isinstance(q, dict) and set(q) == {"schema", "main_parent", "stage", "stage_run",
            "migrations", "baseline", "operation", "approval", "authenticated_acceptance"},
            "Exact production release request required")
    require(q["schema"] == 1 and q["main_parent"] == parent and pub.SHA.fullmatch(parent)
            and q["stage"] == STAGE and q["stage_run"] == STAGE_RUN
            and q["migrations"] == hashes and q["baseline"] == BASELINE
            and q["operation"] == "existing_production_pair_additive_migrations"
            and q["approval"] == "apply_reviewed_additive_production_migrations",
            "Unexpected production scope or release identity")
    a = q["authenticated_acceptance"]
    require(isinstance(a, dict) and set(a) == {"stage", "checks", "reviewer", "evidence"}
            and a["stage"] == STAGE and isinstance(a["checks"], dict)
            and set(a["checks"]) == CHECKS and all(v is True for v in a["checks"].values())
            and isinstance(a["reviewer"], str) and 0 < len(a["reviewer"].strip()) <= 100
            and isinstance(a["evidence"], str) and 0 < len(a["evidence"].strip()) <= 500,
            "Actual signed-in staging acceptance must be recorded by the reviewer")
    return q

def context(env=os.environ):
    sha = env.get("GITHUB_SHA", "")
    require(env.get("CI") == "true" and env.get("GITHUB_REPOSITORY") == pub.REPO
            and env.get("GITHUB_REF") == REF and env.get("GITHUB_REF_PROTECTED") == "true"
            and env.get("GITHUB_EVENT_NAME") == "push"
            and env.get("GITHUB_WORKFLOW_REF") == pub.REPO + "/" + WORKFLOW + "@" + REF
            and pub.SHA.fullmatch(sha) and pub.git("rev-parse", "HEAD") == sha
            and not pub.git("status", "--porcelain", "--untracked-files=no"),
            "Exact protected main request-only push required")
    event = pub.read_request_json(env["GITHUB_EVENT_PATH"])
    parent = pub.git("rev-parse", "HEAD^")
    require((event.get("repository") or {}).get("id") == pub.REPO_ID
            and (event.get("repository") or {}).get("full_name") == pub.REPO
            and event.get("ref") == REF and event.get("before") == parent
            and event.get("after") == sha
            and all(event.get(k) is False for k in ("forced", "created", "deleted"))
            and pub.git("diff", "--name-only", parent, sha) == REQUEST,
            "Separate protected request-only production merge required")
    require(set(pub.git("diff", "--name-only", STAGE, parent).splitlines()) == CONTROL
            and set(pub.git("diff", "--name-only", STAGE, sha).splitlines()) == CONTROL | {REQUEST},
            "Main contains unreviewed application changes")
    q = validate(pub.read_request_json(ROOT / REQUEST), parent, s.migration_hashes())
    return sha, q

def current(sha, token):
    e.current("production", sha, token)
    stage = pub.github("/git/ref/heads/" + pub.BRANCH, token)["object"]["sha"]
    require(stage == STAGE or set(pub.git("diff", "--name-only", STAGE, stage).splitlines()) == CONTROL,
            "Protected staging application changed since hosted acceptance")

def stage_ci(token):
    d = e.exact_run(STAGE_RUN, STAGE, pub.BRANCH, token, path=s.WORKFLOW)
    jobs = pub.github("/actions/runs/" + str(STAGE_RUN) + "/attempts/" +
                      str(d["run_attempt"]) + "/jobs?per_page=100", token)
    by = {j["name"]: j for j in jobs["jobs"]}
    require(all(k in by and by[k]["status"] == "completed" and by[k]["conclusion"] == "success"
                and by[k]["head_sha"] == STAGE for k in ("regression", "prepare", "publish")),
            "Actual staging migration and publication job must have succeeded")

def build(sha, token, wait):
    run = e.exact_workflow_run(p.BUILD, sha, "main", token, wait)
    attempt = str(run["run_attempt"])
    a = e.artifact_row(run["id"], "pkr-production-candidate-package-" + attempt, token)
    q = {"main": sha, "tree": pub.git("rev-parse", "HEAD^{tree}"), "run": str(run["id"]),
         "attempt": attempt, "artifact": str(a["id"]), "digest": a["digest"][7:]}
    p.exact_artifact(q, token)
    return q

def production_config(sha, before):
    raw, expected = e.config("production", sha, OLD, before)
    # Preserve all existing secrets, storage, host capabilities, and checkout
    # hold. Only add these reviewed flags and advance the two release IDs.
    wanted = s.expected_bindings(expected)
    cfg = tomllib.loads(raw)
    require(cfg["vars"].get("PKR_ENV") == "production"
            and cfg["d1_databases"][0]["database_id"] == e.DB["production"]
            and not any(flag in cfg["vars"] for flag in s.FLAGS),
            "Unexpected production configuration")
    return raw, wanted

def stage_baseline():
    out = {name: e.active(name) for name in STAGE_VERSIONS}
    require(all(out[n]["versionId"] == STAGE_VERSIONS[n] for n in out),
            "Hosted accepted staging versions changed")
    e.verify_api("staging", STAGE)
    e.verify_front("staging", STAGE)
    api = e.NAMES["staging"][0]
    signature = {x["name"]: x for x in e.api_signature(e.settings(api))}
    require(signature["DB"]["id"] == e.DB["staging"]
            and all(signature.get(flag, {}).get("text") == "1" for flag in s.FLAGS),
            "Staging feature activation no longer verified")
    return out

def restore_private(path):
    # Existing production-only full export, independent SQLite restoration and
    # integrity checks. Confirm every application table against the same live D1.
    db = r.restored_extensions(path)
    try:
        sql = "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"
        names = [x["name"] for x in r.remote_query(sql)]
        require(bool(names) and len(names) == len(set(names))
                and names == [x[0] for x in db.execute(sql)], "Private export inventory differs")
        def quote(n): return '"' + n.replace('"', '""') + '"'
        for offset in range(0, len(names), 5):
            batch = names[offset:offset + 5]
            query = " UNION ALL ".join("SELECT '" + n.replace("'", "''") +
                                        "' AS table_name, COUNT(*) AS row_count FROM " + quote(n)
                                        for n in batch)
            rows = r.remote_query(query)
            counts = {x["table_name"]: x["row_count"] for x in rows}
            require(len(rows) == len(batch) and set(counts) == set(batch)
                    and all(type(counts[n]) is int and counts[n] == db.execute("SELECT COUNT(*) FROM " + quote(n)).fetchone()[0]
                            for n in batch), "Restored table counts differ from live production")
        require(p.host.policy_state(db) == 1, "Existing invitation policy changed")
        rehearsal.integrity(db)
        return db
    except Exception:
        db.close()
        raise

def publish(sha, q, project, work, cli, token):
    require(os.environ.get("PKR_PRODUCTION_CLOUDFLARE_RELEASE_ENABLED") == "1"
            and os.environ.get("CLOUDFLARE_ACCOUNT_ID") == pub.ACCOUNT
            and bool(os.environ.get("CLOUDFLARE_API_TOKEN"))
            and cli.is_absolute() and cli.is_file(),
            "Existing protected production approval and toolchain required")
    current(sha, token)
    routing = e.routes()
    baseline = {**stage_baseline(), **q["baseline"]}
    api, front = e.NAMES["production"]
    s.verify_inventory(baseline, routing)
    e.verify_api("production", OLD)
    e.verify_front("production", OLD)
    e.frontend_binding(front)
    r.verify_target()
    before = e.settings(api)
    inherited = e.verify_inheritance("production", api, before)
    raw, wanted = production_config(sha, before)
    require(r.remote_query("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND UPPER(sql) LIKE 'CREATE VIRTUAL TABLE%'") == [{"n": 0}],
            "Virtual tables prevent complete private production backup")
    evidence = {"schema": 1, "environment": "production", "source": sha, "stage": STAGE,
                "baseline": baseline, "migrations": q["migrations"], "authenticatedStagingAcceptance": True,
                "databaseRestored": False, "routingChanged": False, "billingChanged": False}
    ep = work / "batches12-production-evidence.json"
    def save(state):
        evidence["state"] = state
        m.save(ep, evidence)
    save("preflight")
    worker = ROOT / "worker"
    with tempfile.TemporaryDirectory(prefix="pkr-batches12-production-private-") as directory:
        private = Path(directory)
        cfg = None
        try:
            with tempfile.NamedTemporaryFile("w", dir=worker, suffix=".toml", prefix="pkr-batches12-production-", delete=False) as fd:
                cfg = Path(fd.name)
                fd.write(raw)
            args = [str(worker / "node_modules/.bin/wrangler"), "deploy", "--config", str(cfg), "--keep-vars",
                    "--var", "PKR_RELEASE_COMMIT:" + sha,
                    "--var", "PKR_HOST_FEATURES_APPROVED_COMMIT:" + sha]
            for flag in s.FLAGS:
                args += ["--var", flag + ":1"]
            e.checked("worker_dry_run", m.cli_command, args + ["--dry-run", "--outdir", str(private / "bundle")], worker)
            e.checked("frontend_dry_run", m.cli_command, [str(cli), "deploy", "--prebuilt", "--dry-run", "--no-provision"], project)
            bookmark = e.bookmark("production")
            db = e.checked("private_production_restore", restore_private, private / "before.sql")
            try:
                tables = {name for kind, name in rehearsal.schema(db) if kind == "table"}
                records = rehearsal.contents(db, tables)
                e.checked("exact_three_migrations_rehearsed", rehearsal.rehearse, db)
                schema = rehearsal.schema(db)
                s.verify_post(db, schema, records, tables)
            finally:
                db.close()
            require(e.bookmark("production") == bookmark, "Live records changed during backup; retry in a quiet release window")
            evidence["recoveryBookmark"] = bookmark
            save("private_rehearsal_passed")
            combined = private / "reviewed-additive.sql"
            combined.write_bytes(b"\n".join((ROOT / "worker/migrations" / name).read_bytes()
                                            for name in rehearsal.MIGRATIONS))
            current(sha, token)
            s.verify_inventory(baseline, routing)
            require(s.migration_hashes() == q["migrations"]
                    and e.api_signature(e.settings(api)) == e.api_signature(before)
                    and e.verify_inheritance("production", api, before) == inherited
                    and e.bookmark("production") == bookmark, "Production changed before migration")
            save("migration_requested")
            e.checked("apply_exact_production_migrations", m.cli_command,
                      [str(worker / "node_modules/.bin/wrangler"), "d1", "execute", "DB",
                       "--config", "wrangler.toml", "--remote", "--file", str(combined)], worker, True)
            post = e.checked("post_migration_private_restore", restore_private, private / "after.sql")
            try:
                e.checked("all_original_rows_preserved", s.verify_post, post, schema, records, tables)
            finally:
                post.close()
            evidence["originalRecordsPreservedBeforeActivation"] = True
            save("production_migrations_verified")
            current(sha, token)
            s.verify_inventory(baseline, routing)
            require(e.api_signature(e.settings(api)) == e.api_signature(before)
                    and e.verify_inheritance("production", api, before) == inherited,
                    "Production bindings changed before activation")
            published = {}
            try:
                save("api_publish_requested")
                e.checked("api_publish", m.cli_command, args, worker, True)
                new_api = e.active(api)
                require(new_api != baseline[api], "New production API not verified")
                published[api] = new_api
                evidence["productionApi"] = new_api
                require(e.api_signature(e.settings(api)) == wanted, "Production API bindings differ")
                e.checked("exact_api_health", e.verify_api, "production", sha)
                s.verify_inventory({**baseline, **published}, routing)
                save("production_api_verified")
                current(sha, token)
                save("frontend_publish_requested")
                e.checked("frontend_publish", m.cli_command, [str(cli), "deploy", "--prebuilt", "--no-provision",
                          "--message", "PKR Batches 1–2 production " + sha, "--tag", sha], project, True)
                new_front = e.active(front)
                require(new_front != baseline[front], "New production frontend not verified")
                published[front] = new_front
                evidence["productionFrontend"] = new_front
                e.checked("public_production_pair", e.verify_front, "production", sha)
                e.checked("final_api_health", e.verify_api, "production", sha)
                s.verify_inventory({**baseline, **published}, routing)
                require(e.api_signature(e.settings(api)) == wanted, "Final binding mismatch")
                e.frontend_binding(front)
                rows = r.remote_query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
                require(rehearsal.NEW <= {row["name"] for row in rows}, "Migrated production tables missing")
            except Exception:
                if published:
                    save("code_rollback_requested")
                    e.checked("code_rollback", e.rollback_pair, "production", baseline, published, routing, OLD, evidence)
                    save("code_rollback_verified_migrations_retained")
                raise
            # The live application may now legitimately write records. Do not
            # compare a post-activation live snapshot with pre-release records
            # or attempt a database restore over customer activity.
            save("public_production_pair_verified")
            print("PASS exact production migration and existing hosted pair; signed-in production acceptance remains.", flush=True)
        finally:
            if cfg is not None:
                cfg.unlink(missing_ok=True)

def self_test():
    parent = "a" * 40
    q = {"schema": 1, "main_parent": parent, "stage": STAGE, "stage_run": STAGE_RUN,
         "migrations": s.migration_hashes(), "baseline": BASELINE,
         "operation": "existing_production_pair_additive_migrations",
         "approval": "apply_reviewed_additive_production_migrations",
         "authenticated_acceptance": {"stage": STAGE, "checks": {k: True for k in CHECKS},
                                      "reviewer": "fictional reviewer", "evidence": "fictional self-test"}}
    assert validate(q, parent, s.migration_hashes()) == q
    for change in ({"stage": "b" * 40}, {"main_parent": "b" * 40}, {"migrations": {}},
                   {"baseline": {}}, {"approval": "unreviewed"}, {"authenticated_acceptance": {}},
                   {"authenticated_acceptance": {**q["authenticated_acceptance"], "checks": {k: False for k in CHECKS}}}):
        try:
            validate({**q, **change}, parent, s.migration_hashes())
        except (RuntimeError, ValueError, AssertionError):
            pass
        else:
            raise AssertionError("Unsafe request accepted")
    s.self_test()
    print("PASS protected production receipt, exact staged migration, and rejected missing acceptance guards")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("self-test", "prepare", "publish"))
    parser.add_argument("--workspace", type=Path)
    parser.add_argument("--cli", type=Path)
    args = parser.parse_args()
    if args.mode == "self-test":
        self_test()
        return
    sha, q = context()
    token = os.environ.get("PKR_RELEASE_READ_TOKEN", "")
    require(token and args.workspace is not None, "Exact release token and workspace required")
    if args.mode == "prepare":
        require(not os.environ.get("CLOUDFLARE_API_TOKEN"), "Credential-free preparation required")
    current(sha, token)
    stage_ci(token)
    identity = build(sha, token, args.mode == "prepare")
    if args.mode == "publish":
        require(args.cli is not None and all(identity[k] == os.environ.get(v) for k,v in
                (("main","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID"),("digest","BUILD_ARCHIVE_SHA256"))),
                "Exact independently reviewed production artifact changed")
    project, _ = p.restore(identity, token, args.workspace)
    if args.mode == "prepare":
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            for k in ("main","run","artifact","digest"):
                f.write(k + "=" + identity[k] + "\n")
        return
    publish(sha, q, project, args.workspace, args.cli, token)

if __name__ == "__main__":
    try:
        main()
    except Exception:
        raise SystemExit("Batches 1–2 production release stopped. Inspect exact non-secret checkpoints and provider state before retry. No automatic database restore.") from None
