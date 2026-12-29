"""Exact production host feature configuration and the one permitted policy row.
Offline helpers; remote mutation is owned by the guarded deployment script."""
import re
from hosting_parity_guard import original_columns,private_record_snapshot,require_records_preserved,require
from invitation_migration_rehearsal import inventory,verify_integrity
FLAGS=("PKR_INVITATIONS_V1","PKR_CLUB_COORDINATION_V1","PKR_TOURNAMENT_ADVANCED_V1","PKR_TOURNAMENT_LATE_POLICY_V1")
APPROVAL="PKR_HOST_FEATURES_APPROVED_COMMIT"
def release_vars(commit,env):
    require(isinstance(commit,str) and re.fullmatch(r"[a-f0-9]{40}",commit) and env.get("PKR_PRODUCTION_HOST_FEATURES_APPROVED_SHA")==commit,"Exact private host feature approval required")
    return {APPROVAL:commit,**{k:"1" for k in FLAGS}}
def verify_bindings(bindings):
    require(isinstance(bindings,list),"Production settings not available")
    by={}
    for b in bindings:
        if not isinstance(b,dict):raise RuntimeError("Invalid production binding")
        k=b.get("name")
        if k in (*FLAGS,APPROVAL,"PKR_CONTACT_KEY","PKR_RSVP_V2"):
            require(k not in by,"Duplicate production feature binding")
            by[k]=b.get("type")
    require(by.get("PKR_CONTACT_KEY")=="secret_text" and by.get("PKR_RSVP_V2") in ("secret_text","plain_text"),"Existing private membership credentials and RSVP binding must be present")
    require(all(by.get(k) in (None,"plain_text") for k in (*FLAGS,APPROVAL)),"Feature binding type conflict; preserve secrets")
def policy_state(db):
    rows=db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()
    require(rows in ([(1,0)],[(1,1)]),"Unexpected invitation policy")
    return rows[0][1]
def policy_snapshot(db):
    verify_integrity(db);value=policy_state(db)
    columns=original_columns(db)
    require(columns.get("pkr_invitation_policy")==("id","enabled"),"Unexpected policy schema")
    columns.pop("pkr_invitation_policy")
    return {"policy":value,"schema":inventory(db),"columns":columns,"records":private_record_snapshot(db,columns)}
def verify_policy_activation(db,before):
    verify_integrity(db)
    require(policy_state(db)==1 and inventory(db)==before["schema"],"Exact activated policy and unchanged schema required")
    require_records_preserved(db,before["columns"],before["records"])
