#!/usr/bin/env python3
"""Protected pre-game tournament staging update, with no database migrations or writes."""
import argparse
import importlib.util
import os
from pathlib import Path
import tempfile
import tomllib
import time

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
spec=importlib.util.spec_from_file_location("verified_coordination_release",HERE/"update-branded-stage-coordination.py")
c=importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
r=c.r
u=c.u
m=c.m
pub=c.pub
backend=c.backend
require=c.require
checkpoint=c.checkpoint
FILE=".github/pkr-branded-final-parity-update.json"
WORKFLOW=".github/workflows/branded-final-parity-update.yml"
OPERATION="existing_branded_staging_final_parity_pair"
CONTROLS_OPERATION="existing_branded_staging_review_controls_pair"
CONTROLS_BASE="1ba7ddcf4082f3eb20bb098dee02f0fac8bf953d"
CONTROLS_PATHS={"worker/scripts/check-launch-readiness.py","worker/scripts/test-launch-readiness.py","frontend/scripts/update-branded-stage-final-parity.py","frontend/tests/branded-final-parity-update.py",".github/workflows/branded-final-parity-update.yml",".github/workflows/production-cutover-regression.yml","docs/PKR_FINAL_LAUNCH_RUNBOOK.md",".github/pkr-branded-final-parity-update.json"}
API_PATHS={"worker/src/host-feature-release.test.ts","worker/src/host-feature-release.ts","worker/src/index.ts","worker/src/invitation-system.ts","worker/src/routes/club-coordination.test.ts","worker/src/routes/club-coordination.ts","worker/src/routes/events.ts","worker/src/routes/game-create-repeat.test.ts","worker/src/routes/games.ts","worker/src/routes/tournament-advanced.test.ts","worker/src/routes/tournament-advanced.ts","worker/src/types.ts"}
REQUIRED_FLAGS=("PKR_TOURNAMENT_ADVANCED_V1","PKR_CLUB_COORDINATION_V1","PKR_INVITATIONS_V1","PKR_RSVP_V2","PKR_TOURNAMENT_LATE_POLICY_V1","PKR_FINANCIAL_ACTOR_AUDIT")
SCHEMA_OBJECTS={"pkr_invitation_policy":"table","pkr_invitations":"table","idx_pkr_invites_club":"index","idx_pkr_invites_game":"index","pkr_invitation_claims":"table","idx_pkr_claims_user":"index","pkr_game_invite_access":"table","pkr_invitation_activity":"table","idx_pkr_invite_activity":"index","pkr_invitation_phone_accounts":"table","pkr_invitation_phone_claims":"table","pkr_phone_request_guard":"trigger","pkr_phone_decision_guard":"trigger","pkr_phone_cleanup":"trigger","pkr_phone_complete":"trigger","pkr_invite_scope_insert":"trigger","pkr_invite_claim_insert":"trigger","pkr_invite_claim_decision":"trigger","pkr_invite_grant_insert":"trigger","pkr_invite_grant_update":"trigger","pkr_invite_member_removed":"trigger","pkr_invite_capacity_rsvp_insert":"trigger","pkr_invite_capacity_rsvp_update":"trigger","pkr_invite_capacity_host_insert":"trigger","pkr_invite_seat_identity_insert":"trigger","pkr_invite_seat_identity_update":"trigger","pkr_invite_match_identity":"trigger","pkr_tournament_advanced_snapshots":"table","idx_pkr_advanced_event":"index","trg_pkr_advanced_immutable":"trigger","pkr_tournament_action_clock":"table","trg_pkr_advanced_scope":"trigger","trg_pkr_action_clock_scope_insert":"trigger","trg_pkr_action_clock_scope_update":"trigger","tournament_state":"table","tournament_levels":"table","tournament_registration_policy":"table","trg_pkr_registration_policy_insert":"trigger","trg_pkr_registration_policy_update":"trigger","pkr_club_announcements":"table","pkr_club_meal_choices":"table"}

def validate_request(q,parent):
    require(isinstance(q,dict) and q.get("operation") in (OPERATION,CONTROLS_OPERATION) and q.get("allow_api_publish") is True
            and q.get("allow_database_migration") is False,"Exact isolated tournament pair required; migrations forbidden")
    old={k:v for k,v in q.items() if k!="allow_database_migration"}
    old.update(operation="update_existing_branded_frontend_only",allow_api_publish=False)
    u.validate_request(old,parent)
    require(q["previous_api"]["sha"]==q["previous_frontend"]["sha"],"Existing coordinated pair must be verified")
    if q["operation"]==CONTROLS_OPERATION:
        require(q["previous_api"]["sha"]==CONTROLS_BASE,"Review-control refresh must use the exact accepted runtime baseline")
    return q

def verify_source_scope(q,changes,all_changes=None):
    if q["operation"]==OPERATION:
        require(changes==API_PATHS,"Unexpected API runtime, migration, configuration or dependency changes")
    else:
        require(not changes and all_changes==CONTROLS_PATHS,"Review-control refresh may change only the reviewed release-control files; application runtime must be identical")

def context(env,git=pub.git,read=pub.read_request_json):
    sha=env.get("GITHUB_SHA","")
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")==pub.REPO and env.get("GITHUB_REF")==pub.REF
            and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_EVENT_NAME")=="push"
            and env.get("GITHUB_WORKFLOW_REF")==pub.REPO+"/"+WORKFLOW+"@"+pub.REF
            and pub.SHA.fullmatch(sha) and git("rev-parse","HEAD")==sha
            and not git("status","--porcelain","--untracked-files=no"),"Protected exact final parity staging request required")
    parent=git("rev-parse","HEAD^")
    require(pub.SHA.fullmatch(parent) and git("diff","--name-only",parent,sha)==FILE,"Request must be a single-file protected merge")
    event=read(env["GITHUB_EVENT_PATH"])
    require(event.get("before")==parent and event.get("after")==sha and event.get("ref")==pub.REF
            and (event.get("repository") or {}).get("id")==pub.REPO_ID
            and (event.get("repository") or {}).get("full_name")==pub.REPO
            and all(event.get(k) is False for k in ("forced","created","deleted")),"Stale or unapproved protected request")
    q=validate_request(read(ROOT/FILE),parent)
    changes=set(git("diff","--name-only",q["previous_api"]["sha"],sha,"--","worker/src","worker/migrations","worker/package.json","worker/package-lock.json","worker/wrangler.staging.toml","worker/wrangler.toml").splitlines())
    all_changes=set(git("diff","--name-only",q["previous_api"]["sha"],sha).splitlines()) if q["operation"]==CONTROLS_OPERATION else None
    verify_source_scope(q,changes,all_changes)
    tree=git("rev-parse","HEAD^{tree}")
    require(pub.SHA.fullmatch(tree),"Invalid exact candidate tree")
    return {"sha":sha,"tree":tree},q

def worker_config(sha,before):
    require("PKR_HOST_FEATURES_APPROVED_COMMIT" not in before and all(before.get(k)=="1" for k in REQUIRED_FLAGS) and before.get("PKR_ENV")=="staging"
            and before.get("PKR_STRIPE_NEW_CHECKOUT_V1")=="0","Preserve existing staging feature flags; paid checkout remains disabled")
    raw=backend.validate_config((backend.ROOT/"wrangler.staging.toml").read_text(),sha,backend.BRANDED_FRONTEND,branded=True)
    # These three live flags were enabled by earlier protected releases and are
    # deliberately absent from the checked-in baseline. Preserve them explicitly.
    cfg=raw.replace("[vars]\n","[vars]\nPKR_CLUB_COORDINATION_V1 = \"1\"\nPKR_INVITATIONS_V1 = \"1\"\nPKR_RSVP_V2 = \"1\"\nPKR_TOURNAMENT_ADVANCED_V1 = \"1\"\n",1)
    parsed=tomllib.loads(cfg)
    expected={**before,"PKR_RELEASE_COMMIT":sha}
    require(parsed["name"]==m.API and parsed["d1_databases"]==[{"binding":"DB","database_name":r.DB_NAME,"database_id":backend.DB}]
            and parsed["kv_namespaces"]==[{"binding":"KV","id":backend.KV}]
            and all(expected.get(k)==v for k,v in parsed["vars"].items())
            and all(parsed["vars"].get(k)=="1" for k in REQUIRED_FLAGS),"Unsafe generated staging Worker config")
    return cfg,expected

def schema_inventory(read=r.read_sql):
    rows=read("SELECT name,type,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name")
    require(isinstance(rows,list) and all(isinstance(row,dict) and isinstance(row.get("name"),str) and isinstance(row.get("sql"),str) for row in rows),"Unexpected isolated schema inventory")
    indexed={row["name"]:row for row in rows}
    require(len(indexed)==len(rows) and all(indexed.get(k,{}).get("type")==v for k,v in SCHEMA_OBJECTS.items()),"Existing tournament or coordination schema missing")
    return indexed

def verify_capabilities(sha,read=pub.diag.read_public_json):
    # Poll reads only; never retry deployment or mutate data.
    for attempt in range(24):
        try:
            for kind in ("api-health","branded-api-health"):
                data,_=read(kind)
                features=data.get("host_features",{})
                require(data.get("ok") is True and data.get("environment")=="staging" and data.get("release_commit")==sha
                        and data.get("staging_commit")==sha and data.get("features",{}).get("new_paid_checkout_configured") is False
                        and features.get("version")==1 and all(features.get(k) is True for k in ("custom_tournament","coordination","advanced_tournament","invitations")),
                        "Exact staged host capabilities not verified")
            return
        except (RuntimeError,ValueError,OSError):
            if attempt==23:raise
            time.sleep(5)

def verify_remediated_secret_types():
    bindings=m.result(m.cloud,m.SCRIPTS+"/"+m.API+"/settings")["bindings"]
    backend.verify_secret_bindings(bindings)
    for key in ("GOOGLE_CLIENT_SECRET","JWT_SECRET","PKR_CONTACT_KEY"):
        require([b.get("type") for b in bindings if b.get("name")==key]==["secret_text"],"Remediated staging secret type changed")

def publish(identity,q,project,output,work,cli,token):
    require(os.environ.get("PKR_STAGE_FRONTEND_RELEASE_ENABLED")=="1" and cli.is_absolute() and cli.is_file(),
            "Protected staging release and reviewed CLI required")
    sha=identity["sha"];old=m.baseline_ids(q["previous_frontend"])
    m.current(sha,token);u.inventory(q,old);u.api_baseline(q)
    if q["operation"]==CONTROLS_OPERATION:verify_remediated_secret_types()
    before=r.plain_bindings();cfg,expected=worker_config(sha,before)
    backend.schema();backend.health(q["previous_api"]["sha"]);r.policy(1)
    baseline=checkpoint("existing_schema",schema_inventory)
    u.verify_frontend(q["previous_frontend"]["sha"]);backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
    evidence={"schema":1,**identity,"target":m.TARGET,"previous_frontend":q["previous_frontend"],"previous_api":q["previous_api"],
              "legacy_frontend":q["legacy_frontend"],"production":q["production"],"domains":q["domains"],
              "state":"preflight","hostedRuntimeAccepted":False,"authenticatedAcceptance":False,
              "paidCheckoutEnabled":False,"productionUnchanged":True,"databaseMigration":False,
              "existingSchemaPreserved":False,"coordinationEnabled":True,"advancedTournamentEnabled":True,"hostFeaturesVerified":False}
    ep=work/"rollout-evidence.json";m.save(ep,evidence)
    with tempfile.NamedTemporaryFile("w",suffix=".toml",prefix="pkr-final-parity-staging-",dir=backend.ROOT,delete=False) as f:
        f.write(cfg);config=Path(f.name)
    try:
        with tempfile.TemporaryDirectory() as bundle:
            checkpoint("worker_dry_run",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars","--dry-run","--outdir",bundle)
        checkpoint("frontend_dry_run",m.cli_command,[str(cli),"deploy","--prebuilt","--dry-run","--no-provision"],project)
        m.current(sha,token);u.inventory(q,old);require(r.plain_bindings()==before and schema_inventory()==baseline,"Staging variables or schema changed")
        r.policy(1)
        evidence["state"]="api_publish_requested";m.save(ep,evidence)
        checkpoint("api_publish",backend.command,"npx","--no-install","wrangler","deploy","--config",config.name,"--keep-vars")
        new_api=m.active(m.cloud,m.API)
        require(new_api!=m.baseline_ids(q["previous_api"]) and r.plain_bindings()==expected,"New API and exact variables not verified")
        backend.settings();backend.schema();checkpoint("host_capabilities",verify_capabilities,sha);backend.health(sha);r.policy(1)
        if q["operation"]==CONTROLS_OPERATION:verify_remediated_secret_types()
        require(schema_inventory()==baseline,"Existing staging schema changed")
        current={**q,"previous_api":{"sha":sha,**new_api}}
        u.inventory(current,old)
        evidence.update(state="api_published",brandedApi=new_api,existingSchemaPreserved=True);m.save(ep,evidence)
        m.current(sha,token);u.inventory(current,old)
        evidence["state"]="frontend_publish_requested";m.save(ep,evidence)
        checkpoint("frontend_publish",m.cli_command,[str(cli),"deploy","--prebuilt","--no-provision",
                   "--message","PKR final staging parity "+sha,"--tag",sha],project,True)
        new_frontend=m.active(m.cloud,m.TARGET)
        require(new_frontend!=old,"New frontend deployment not verified")
        u.inventory(current,new_frontend)
        evidence.update(state="frontend_published",brandedFrontend=new_frontend);m.save(ep,evidence)
        checkpoint("public_pair",r.public_pair,sha,q["previous_frontend"]["sha"],output)
        m.current(sha,token);u.inventory(current,new_frontend)
        require(r.plain_bindings()==expected and schema_inventory()==baseline,"Staging variables or schema changed")
        r.policy(1);backend.verify_cloudflare_frontend(q["legacy_frontend"]["sha"])
        checkpoint("final_capabilities",verify_capabilities,sha)
        if q["operation"]==CONTROLS_OPERATION:verify_remediated_secret_types()
        evidence.update(state="public_staging_verified",hostedRuntimeAccepted=True,hostFeaturesVerified=True);m.save(ep,evidence)
        print("PASS protected tournament staging publication; authenticated host and device acceptance still required.",flush=True)
    finally:
        config.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("prepare","publish"));p.add_argument("--workspace",type=Path,required=True)
    p.add_argument("--cli",type=Path);a=p.parse_args()
    identity,q=checkpoint("context",context,os.environ)
    token=os.environ.get("PKR_STAGE_GITHUB_READ_TOKEN","")
    require(bool(token),"Scoped GitHub read token required")
    identity,size,outer=checkpoint("exact_candidate",m.ready,identity,token,a.mode=="prepare")
    if a.mode=="prepare":
        require(not any(os.environ.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY")),"Credential-free preparation required")
        identity,_,_=checkpoint("restore_package",m.verified_package,identity,size,outer,token,a.workspace)
        with open(os.environ["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:
            for k in ("sha","run","artifact","digest"):f.write(k+"="+identity[k]+"\n")
        return
    require(a.cli is not None and all(identity[k]==os.environ.get(v) for k,v in (("sha","EXPECTED_COMMIT"),("run","BUILD_RUN_ID"),("artifact","BUILD_ARTIFACT_ID")))
            and pub.HASH.fullmatch(os.environ.get("BUILD_ARCHIVE_SHA256","")),"Protected package identity changed")
    identity,project,output=checkpoint("restore_package",m.verified_package,identity,size,outer,token,a.workspace,os.environ["BUILD_ARCHIVE_SHA256"])
    checkpoint("publish",publish,identity,q,project,output,a.workspace,a.cli,token)

if __name__=="__main__":
    try:main()
    except Exception:
        raise SystemExit("Protected final parity release stopped. Review retained non-secret evidence and actual isolated provider state before retrying; do not restore or roll back accepted records automatically.") from None
