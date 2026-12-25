#!/usr/bin/env python3
"""CL01 read-only evidence checker. No requests, credentials, deployments or money.
A structurally complete record is NOT independent proof that tests happened.
Run from the verification branch against the exact accepted release artifact.
"""
import argparse
import json
from pathlib import Path
import re
import sys

HOSTS={"staging.mypkr.app":"pkr-reloaded-frontend-branded-staging",
       "api-staging.mypkr.app":"pkr-reloaded-worker-staging"}
DEVICES=("iphone","android","tablet","desktop")
ROLES=("host_a","host_b","member","reviewer")
# IDs from worker/UAT_ACCEPTANCE.md, issue #116 and branded migration checks.
CASES={
 "B01":"Google sign-in on branded origin; exact staging account and callback",
 "B02":"Legacy pair remains usable; no session or account crossover",
 "B03":"Branded sign-out, refresh, expiry and account switching",
 "B04":"Fictional contact encryption/decryption and role restrictions",
 "D01":"iPhone installed PWA/Safari, light/dark/device, both home layouts, safe areas and notifications",
 "D02":"Android installed PWA/Chrome, WhatsApp return, system back and notifications",
 "D03":"Tablet and desktop layouts, Players/Results/Payments and ledger",
 "D04":"Independent host/cohost/member invite, approval, recovery and revoked access",
 "D05":"Fictional game create/edit/cancel, RSVP states, waitlist, 9/13 seats, view modes",
 "D06":"Test-only game settlement, positive/negative results, historical panel read-only",
 "D07":"Calendar and user-initiated WhatsApp draft; exact RSVP link; no private public broadcast",
 "D08":"Offline/online, PWA upgrade, session renewal and no duplicate transactions",
 "S01":"Concurrent game start: one succeeds; no duplicate seats or RSVPs",
 "S02":"Concurrent seat claim: one wins, other gets conflict",
 "F01":"Concurrent buy-in revision: one write, durable conflict",
 "F02":"ABA revision is rejected",
 "F03":"Offline cash-out survives reload/reconnect without duplicate",
 "F04":"Blocked or cleared storage fails closed",
 "F05":"Timeout after write and retry: exactly one transaction",
 "H01":"Confirm starting stacks before blind/straddle posting",
 "H02":"Cancel stack confirmation: no posting; resume or void safely",
 "H03":"Disconnect between mandatory blinds: betting blocked until complete",
 "H04":"Excess wager/false all-in rejected; pot unchanged",
 "H05":"Concurrent actions: one accepted; history conflict",
 "H06":"Stale board edit rejected and reloads authoritative board",
 "H07":"Side pots, folded dead money, refunds conserve chips",
 "H08":"Tied winners and odd-chip rule",
 "H09":"Stale undo preserves newer action/result",
 "H10":"Void retains history; hand number not recycled",
 "T01":"Double tap rebuy/add-on and offline retry: exactly one receipt/credit",
 "T02":"Concurrent blind advance: one advance, authoritative time",
 "T03":"Pause/resume across hosts: consistent time",
 "T04":"Concurrent eliminations: no duplicate finishing position",
 "T05":"Percentage payout with odd cents reconciles exactly",
 "R01":"Settle/reload; recorded buy-ins, cash-outs, net, transfers reconcile",
 "R02":"Independent isolated restore; schema, row counts, aggregates reconcile",
}
DUAL={"S01","S02","F01","F02","H05","H06","H09","T02","T03","T04"}
SHA=re.compile(r"[0-9a-f]{40}")
HASH=re.compile(r"[0-9a-f]{64}")
UUID=re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
REF=re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{5,159}")

def require(ok,reason):
    if not ok: raise ValueError(reason)

def matches(pattern,x):
    return isinstance(x,str) and pattern.fullmatch(x) is not None

def load(path):
    require(path.is_file() and path.stat().st_size<=1024*1024,"Missing or oversized JSON file")
    def unique(pairs):
        result={}
        for key,value in pairs:
            require(key not in result,"Duplicate JSON property")
            result[key]=value
        return result
    return json.loads(path.read_text(encoding="utf-8"),object_pairs_hook=unique)

def rollout_identity(rollout,sha,tree):
    require(matches(SHA,sha) and matches(SHA,tree),"Exact expected release SHA and tree required")
    require(isinstance(rollout,dict) and rollout.get("schema")==1 and rollout.get("sha")==sha
            and rollout.get("tree")==tree,"Rollout does not match the exact expected source")
    require(rollout.get("state")=="public_staging_verified"
            and rollout.get("hostedRuntimeAccepted") is True
            and rollout.get("legacyFrontendUnchanged") is True
            and rollout.get("paidCheckoutEnabled") is False
            and rollout.get("commercialApproval") is False
            and rollout.get("target")==HOSTS["staging.mypkr.app"],"Hosted isolated rollout not accepted")
    domains=rollout.get("createdDomains")
    require(isinstance(domains,dict) and set(domains)==set(HOSTS),"Both exact branded domains required")
    for host,service in HOSTS.items():
        row=domains[host]
        require(isinstance(row,dict) and row.get("service")==service
                and row.get("zone_id")=="2e05133f01553b43ae8a493c247994f6"
                and matches(re.compile(r"[0-9a-f-]{32,36}"),row.get("id")),"Unexpected domain evidence")
    for key in ("brandedFrontend","brandedApi"):
        row=rollout.get(key)
        require(isinstance(row,dict) and all(matches(UUID,row.get(k)) for k in ("deploymentId","versionId")),
                "Missing exact deployed version evidence")
    require(all(matches(re.compile(r"[1-9][0-9]*"),rollout.get(k)) for k in ("run","artifact"))
            and matches(HASH,rollout.get("digest")),"Missing verified package identity")
    return {k:rollout[k] for k in ("sha","tree","run","artifact","digest","brandedFrontend","brandedApi","createdDomains")}

def template(identity):
    return {"schema":1,"scope":"branded_staging_fictional_uat_only","rollout":identity,
            "no_real_funds":True,"no_production_data":True,"review_reference":None,
            "devices":{d:{"model":None,"os":None,"browser":None} for d in DEVICES},
            "roles":{r:None for r in ROLES},
            "cases":{c:{"status":"pending","devices":[],"roles":[],"evidence_reference":None} for c in CASES}}

def validate(record,identity):
    require(isinstance(record,dict) and set(record)==set(template(identity)) and record.get("schema")==1
            and record.get("scope")=="branded_staging_fictional_uat_only"
            and record.get("rollout")==identity,"Wrong exact rollout or receipt scope")
    require(record.get("no_real_funds") is True and record.get("no_production_data") is True,
            "Fictional isolated acceptance only")
    require(matches(REF,record.get("review_reference")),"Private independent review reference required")
    devices=record.get("devices")
    require(isinstance(devices,dict) and set(devices)==set(DEVICES),"All required device classes need evidence")
    for d in DEVICES:
        row=devices[d]
        require(isinstance(row,dict) and set(row)=={"model","os","browser"}
                and all(isinstance(v,str) and 0<len(v.strip())<=100 for v in row.values()),"Incomplete device identity: "+d)
    roles=record.get("roles")
    require(isinstance(roles,dict) and set(roles)==set(ROLES) and all(matches(REF,v) for v in roles.values())
            and len(set(roles.values()))==len(ROLES),"Independent fictional role aliases required")
    cases=record.get("cases")
    require(isinstance(cases,dict) and set(cases)==set(CASES),"Missing or unknown acceptance case")
    for case in CASES:
        row=cases[case]
        require(isinstance(row,dict) and set(row)=={"status","devices","roles","evidence_reference"}
                and row.get("status")=="pass" and matches(REF,row.get("evidence_reference")),
                "Case not passed with evidence: "+case)
        ds=row["devices"];rs=row["roles"]
        require(isinstance(ds,list) and ds and all(d in DEVICES for d in ds) and len(ds)==len(set(ds))
                and isinstance(rs,list) and rs and all(r in ROLES for r in rs) and len(rs)==len(set(rs)),
                "Invalid device/role coverage: "+case)
        if case in DUAL:require(len(ds)>=2 and {"host_a","host_b"}<=set(rs),"Two independent hosts/devices required: "+case)
        if case=="D01":require("iphone" in ds,"Physical iPhone required")
        if case=="D02":require("android" in ds,"Physical Android required")
        if case=="D03":require({"tablet","desktop"}<=set(ds),"Tablet and desktop required")
        if case=="D04":require({"host_a","host_b","member"}<=set(rs) and len(ds)>=2,"Host/cohost/member acceptance required")
        if case=="R02":require("reviewer" in rs,"Independent restore reviewer required")
    return len(CASES)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--rollout",required=True,type=Path)
    p.add_argument("--sha",required=True);p.add_argument("--tree",required=True)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write-template",type=Path);mode.add_argument("--receipt",type=Path)
    a=p.parse_args()
    try:
        identity=rollout_identity(load(a.rollout),a.sha,a.tree)
        if a.write_template:
            with a.write_template.open("x",encoding="utf-8") as file:
                json.dump(template(identity),file,indent=2);file.write("\n")
            print("Private pending receipt created. No acceptance claimed.")
        else:
            n=validate(load(a.receipt),identity)
            print("Complete structured private receipt: "+str(n)+" cases. Independent verification and approval still required.")
    except (OSError,ValueError,TypeError,KeyError):
        # Never print private values, JSON or provider payloads.
        print("Acceptance receipt incomplete or invalid; no approval.",file=sys.stderr)
        return 1
    return 0

if __name__=="__main__":
    sys.exit(main())
