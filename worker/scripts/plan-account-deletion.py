#!/usr/bin/env python3
"""Read-only account deletion discovery on an independently restored SQLite copy.
No row contents, identity values, live D1 access, deletion or request completion.
The output is a preliminary inventory, never an approved retention decision.
"""
import argparse
import json
import sqlite3
from pathlib import Path

def ident(value):
    return '"' + value.replace('"','""') + '"'

def rows(db,sql,args=()):
    return db.execute(sql,args).fetchall()

def inventory(db,request_id):
    db.execute("PRAGMA query_only=ON")
    db.row_factory=sqlite3.Row
    requests=rows(db,"SELECT user_id,status FROM pkr_account_deletion_requests WHERE id=?",(request_id,))
    if len(requests)!=1 or requests[0]["status"] not in ("requested","processing"):
        raise ValueError("An active, independently verified deletion request is required.")
    actor=requests[0]["user_id"]
    user=rows(db,"SELECT id,email,stripe_customer_id,stripe_subscription_id FROM users WHERE id=?",(actor,))
    if len(user)!=1:
        raise ValueError("The active request does not identify a current account; reconcile separately.")
    account=user[0]
    tables=rows(db,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    inventory=[]
    for table_row in tables:
        table=table_row["name"]
        columns=rows(db,"PRAGMA table_info("+ident(table)+")")
        foreign=rows(db,"PRAGMA foreign_key_list("+ident(table)+")")
        refs={r["from"] for r in foreign if r["table"]=="users" and r["to"]=="id"}
        direct=[]
        other=[]
        for col in columns:
            name=col["name"]
            lower=name.lower()
            # Deliberately include conventional actor/host/player references as
            # well as declared FKs; legacy game records do not all use FKs.
            by_id=(name in refs or lower in ("user_id","host_id","player_id","actor_id","created_by","updated_by","owner_id","member_id","from_user_id","to_user_id","payer_id","payee_id","invited_by","approved_by","target_user_id","requested_by","sender_id","recipient_id") or lower.endswith("_user_id") or (table=="users" and name=="id"))
            by_email="email" in lower
            by_customer=lower=="stripe_customer_id"
            by_subscription=lower=="stripe_subscription_id"
            value=actor if by_id else account["email"] if by_email else account["stripe_customer_id"] if by_customer else account["stripe_subscription_id"] if by_subscription else None
            if by_id or by_email or by_customer or by_subscription:
                count=0 if value is None or value=="" else rows(db,"SELECT COUNT(*) AS n FROM "+ident(table)+" WHERE "+ident(name)+"=?",(value,))[0]["n"]
                direct.append({"column":name,"matching_rows":count,"declared_user_fk":name in refs})
            else:
                other.append(name)
        # Counts are per column and may overlap. Never aggregate them as a
        # count of distinct records or decide retention from names alone.
        inventory.append({"table":table,"direct_reference_counts":direct,"other_columns_requiring_review":other})
    return {"schema":1,"request_status":requests[0]["status"],"read_only":True,"request_completion_authorised":False,
            "account_has_billing_customer":bool(account["stripe_customer_id"]),
            "account_has_subscription_reference":bool(account["stripe_subscription_id"]),
            "table_inventory":inventory,
            "required_review":["Confirm requester and account identity; review host transfers, active games and shared settlement/audit references.",
              "Review indirect references, embedded JSON, contact/profile records, phone identifiers, historical names, duplicate accounts and all unclassified columns.",
              "Determine deletion or lawful retention per data category; never cascade shared records indiscriminately.",
              "Verify KV, local device storage, Google identity, push providers, Stripe cancellation/deletion and backups separately.",
              "Rehearse approved removal/anonymisation on a restored copy; preserve other members' records and reconcile exact-cent financial totals.",
              "Confirm actual removal, retained categories, backup handling and notification before an authorised operator completes the request."]}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--restored-sqlite",required=True,help="Independently restored, private local SQLite file only")
    parser.add_argument("--request-id",required=True,help="Independently verified active request identifier; never publish")
    args=parser.parse_args()
    path=Path(args.restored_sqlite).resolve(strict=True)
    if not path.is_file(): raise SystemExit("A restored local SQLite file is required.")
    try:
        with sqlite3.connect(path.as_uri()+"?mode=ro",uri=True) as db:
            result=inventory(db,args.request_id)
        print(json.dumps(result,indent=2))
    except (sqlite3.Error,ValueError):
        raise SystemExit("Deletion inventory could not be verified. No deletion or request completion was performed.") from None

if __name__=="__main__":
    main()
