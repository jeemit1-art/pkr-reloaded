#!/usr/bin/env python3
"""Synthetic fixtures: no network, credentials or real customer data."""
import importlib.util
from pathlib import Path
from copy import deepcopy

def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+".py"))
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

gate=load("check-commercial-release")
prod=load("deploy-settlement-v2-production")
a,b="a"*40,"b"*40
env={"GITHUB_REPOSITORY":"jeemit1-art/pkr-reloaded","GITHUB_REF":"refs/heads/main",
     "GITHUB_REF_PROTECTED":"true","GITHUB_SHA":a,"PKR_ACCEPTED_STAGE_SHA":b}
staging={"ok":True,"environment":"staging","service":"pkr-reloaded-worker",
         "staging_commit":b,"release_commit":b,"offline_pilot":dict.fromkeys(gate.PILOT,True)}
def git(*args):
    if args[0]=="ls-remote": return a+"\trefs/heads/main"
    return "" if args[0]=="status" else a if args[1]=="HEAD" else "tree"
assert gate.verify_candidate(env,git,lambda _:staging)==a

def reject(fn):
    try: fn()
    except (RuntimeError,prod.Stop): return
    raise AssertionError("Unsafe release accepted")

for key,value in (("GITHUB_REF_PROTECTED","false"),("GITHUB_REF","refs/heads/release"),
                  ("GITHUB_REPOSITORY","other/repo"),("PKR_ACCEPTED_STAGE_SHA","main"),
                  ("GITHUB_SHA","c"*40)):
    reject(lambda:gate.verify_candidate({**env,key:value},git,lambda _:staging))
for key,value in (("environment","production"),("release_commit",a),("staging_commit",a),
                  ("offline_pilot",{}),("ok",False)):
    reject(lambda:gate.verify_candidate(env,git,lambda _:{**staging,key:value}))
reject(lambda:gate.verify_candidate(env,lambda *x:"different" if x[-1]==b+"^{tree}" else git(*x),lambda _:staging))
reject(lambda:gate.verify_candidate(env,lambda *x:"M changed" if x[0]=="status" else git(*x),lambda _:staging))
reject(lambda:gate.verify_candidate(env,lambda *x:b+"\trefs/heads/main" if x[0]=="ls-remote" else git(*x),lambda _:staging))
live={"ok":True,"environment":"production","service":"pkr-reloaded-worker",
      "release_commit":a,"features":{"settlement_v2":True,"new_paid_checkout_configured":False}}
gate.verify_production(live,a)
reject(lambda:gate.verify_production(live,b))
reject(lambda:gate.verify_production({**live,"features":{}},a))
reject(lambda:gate.verify_production({**live,"features":{"settlement_v2":True,"new_paid_checkout_configured":True}},a))

objects=[{"name":n,"type":"table"} for n in ("pkr_room_merges","pkr_room_merge_cutover","pkr_room_merge_audit","pkr_account_deletion_requests")]+[
    {"name":n,"type":"index"} for n in ("idx_pkr_room_merge_audit","idx_pkr_deletion_open","idx_pkr_deletion_user")]
prod.remote_query=lambda _:objects
assert prod.mobile_schema_state()
prod.remote_query=lambda _:objects[:-1]
assert not prod.mobile_schema_state()
prod.remote_query=lambda _:[{"name":"pkr_room_merges","type":"view"}]
reject(prod.mobile_schema_state)
print("PASS: protected main, exact accepted staging tree, dirty checkout rejection, production identity, and mobile migration skip guards")

import sqlite3
db=sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript("CREATE TABLE users(id TEXT PRIMARY KEY,plan TEXT,stripe_customer_id TEXT,stripe_subscription_id TEXT,plan_expires_at INTEGER);"
                 "INSERT INTO users VALUES('synthetic','pro','cus_test','sub_test',1800000000);")
def query(sql):
    cur=db.execute(sql)
    return [dict(zip([c[0] for c in cur.description],r)) for r in cur.fetchall()]
assert not prod.billing_schema_state(query)
prod.rehearse_billing_migrations(db)
assert prod.billing_schema_state(query)
prod.rehearse_billing_migrations(db)
assert db.execute("SELECT plan FROM users").fetchone()==("pro",)
bad=sqlite3.connect(":memory:")
bad.executescript("CREATE TABLE pkr_billing_event_receipts(event_id TEXT PRIMARY KEY)")
def bad_query(sql):
    cur=bad.execute(sql)
    return [dict(zip([c[0] for c in cur.description],r)) for r in cur.fetchall()]
reject(lambda:prod.billing_schema_state(bad_query))
print("PASS billing schema backup rehearsal, idempotence, existing entitlement preservation and incompatible-schema rejection")

scope=load("check-launch-readiness")
hs=scope.HOSTING_STAGE;ht=scope.HOSTING_STAGE_TREE
he={**env,"PKR_HOSTING_MIGRATION_ONLY":"1","PKR_ACCEPTED_STAGE_SHA":hs}
def hgit(*args):
    if args[0]=="ls-remote":return hs+" refs/heads/"+scope.BRANCH if args[-1]=="refs/heads/"+scope.BRANCH else a+" refs/heads/main"
    if args[0]=="status":return ""
    if args[0]=="diff":return "\n".join(sorted(scope.HOSTING_CONTROL_DIFF))
    if args[1]=="HEAD":return a
    return ht if args[1]==hs+"^{tree}" else "d"*40
hstage={**staging,"staging_commit":hs,"release_commit":hs}
assert gate.verify_candidate(he,hgit,lambda _:hstage)==a
reject(lambda:gate.verify_candidate({**he,"PKR_HOSTING_MIGRATION_ONLY":"0"},hgit,lambda _:hstage))
reject(lambda:gate.verify_candidate(he,lambda *x:hgit(*x)+"\nM\tfrontend-clean/app/workspace.tsx" if x[0]=="diff" else hgit(*x),lambda _:hstage))
print("PASS hosting candidate gate rejects runtime changes and commercial scope fallback")
