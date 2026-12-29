"""Mandatory M0 production preservation milestone; pure receipt and private
record comparison helpers. No network, live writes, backup export or secrets."""
import json,os,re,stat,time
from pathlib import Path
from hosting_parity_guard import (PRODUCTION_DB,PRODUCTION_KV,original_columns,
    private_record_snapshot,require,require_records_preserved)
from invitation_migration_rehearsal import verify_integrity
MILESTONE=270
CHECKPOINT="refs/heads/milestone/pkr-pre-cloudflare-production-20261229"
WORKFLOW="jeemit1-art/pkr-reloaded/.github/workflows/deploy-cloudflare-production.yml@refs/heads/main"
POLICY="pkr_invitation_policy"
FIELDS={"schema","milestone","main","stage","previous_live","previous_api","previous_frontend_deployment","database","kv","backup_bookmark","backup_created","backup_verified","retained_until","encrypted_backup_id","encrypted_backup_sha256","owner_controlled","independent_restore_verified","maintenance_window_confirmed","offline_sync_drained","billing_webhooks_reconciled","kv_and_secret_recovery_confirmed"}
APPROVALS=("owner_controlled","independent_restore_verified","maintenance_window_confirmed","offline_sync_drained","billing_webhooks_reconciled","kv_and_secret_recovery_confirmed")
def sha(x):return isinstance(x,str) and re.fullmatch(r"[a-f0-9]{40}",x)
def bookmark(x):return isinstance(x,str) and re.fullmatch(r"[0-9a-fA-F-]{24,128}",x)
def validate_receipt(q,cutover,now):
    require(isinstance(q,dict) and set(q)==FIELDS and q["schema"]==1 and q["milestone"]==MILESTONE,"Exact M0 receipt required")
    require(all(sha(q[k]) and q[k]==cutover.get(k) for k in ("main","stage","previous_live")) and q["previous_api"]==cutover.get("previous_api"),"M0 receipt release identity mismatch")
    require(q["database"]==PRODUCTION_DB and q["kv"]==PRODUCTION_KV,"M0 must preserve original D1 and KV")
    require(isinstance(q["previous_frontend_deployment"],str) and re.fullmatch(r"dpl_[A-Za-z0-9]+",q["previous_frontend_deployment"]),"Vercel rollback deployment required")
    require(bookmark(q["backup_bookmark"]),"Owner backup recovery bookmark required")
    for key in ("backup_created","backup_verified","retained_until"):
        require(type(q[key]) is int,"M0 timestamps must be UTC epoch seconds")
    require(now-24*3600<=q["backup_created"]<=q["backup_verified"]<=now and q["retained_until"]>=now+30*86400,"Fresh verified retained backup required")
    require(isinstance(q["encrypted_backup_id"],str) and re.fullmatch(r"[A-Za-z0-9_.:-]{8,160}",q["encrypted_backup_id"]),"Opaque owner-vault backup reference required")
    require(isinstance(q["encrypted_backup_sha256"],str) and re.fullmatch(r"[a-f0-9]{64}",q["encrypted_backup_sha256"]),"Encrypted archive digest required")
    require(all(q[k] is True for k in APPROVALS),"M0 owner recovery and maintenance approvals incomplete")
    return q
def context(env,now=None):
    now=int(time.time()) if now is None else now
    require(env.get("CI")=="true" and env.get("GITHUB_REPOSITORY")=="jeemit1-art/pkr-reloaded" and env.get("GITHUB_REF")=="refs/heads/main" and env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_WORKFLOW_REF")==WORKFLOW,"M0 protected main workflow required")
    raw=env.get("PKR_M0_PRESERVATION_RECEIPT","");cutover_raw=env.get("PKR_CLOUDFLARE_CUTOVER_RECEIPT","")
    require(0<len(raw)<=16000 and 0<len(cutover_raw)<=16000,"M0 protected receipt missing")
    cutover=json.loads(cutover_raw)
    q=validate_receipt(json.loads(raw),cutover,now)
    require(q["main"]==env.get("GITHUB_SHA")==env.get("PKR_PRODUCTION_M0_APPROVED_SHA") and q["stage"]==env.get("PKR_ACCEPTED_STAGE_SHA"),"Exact M0 approval required")
    require(re.fullmatch(r"[1-9][0-9]*",env.get("GITHUB_RUN_ID","")) and re.fullmatch(r"[1-9][0-9]*",env.get("GITHUB_RUN_ATTEMPT","")),"Exact production run required")
    return q
def private_state_path(env):
    require(bool(env.get("RUNNER_TEMP")),"Private runner directory required")
    root=Path(env["RUNNER_TEMP"]);require(root.is_absolute() and root.is_dir() and not root.is_symlink(),"Invalid private runner directory")
    return root/"pkr-m0-private"/"baseline.json"
def snapshot(db):
    verify_integrity(db)
    cols={k:v for k,v in original_columns(db).items() if not k.startswith("_cf_")}
    require({"users","events","event_members","games","game_players","settlement_transfers","settlements","hands"}<=set(cols),"Incomplete production database snapshot")
    if POLICY in cols:
        require(cols[POLICY]==("id","enabled") and db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall() in ([(1,0)],[(1,1)]),"Unexpected original invitation policy")
        cols.pop(POLICY)
    return {"columns":{k:list(v) for k,v in cols.items()},"records":{k:list(v) for k,v in private_record_snapshot(db,cols).items()}}
def compare(db,baseline,activated):
    verify_integrity(db)
    cols=baseline["columns"];records={k:tuple(v) for k,v in baseline["records"].items()}
    require_records_preserved(db,cols,records)
    if activated:require(db.execute("SELECT id,enabled FROM pkr_invitation_policy").fetchall()==[(1,1)],"Expected invitation policy activation absent")
def write_state(path,state):
    path.parent.mkdir(mode=0o700)
    require(not path.parent.is_symlink() and stat.S_IMODE(path.parent.stat().st_mode)==0o700,"Private baseline directory required")
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w",encoding="utf-8") as f:json.dump(state,f,separators=(",",":"))
def read_state(env,q):
    path=private_state_path(env)
    require(path.is_file() and not path.is_symlink() and not path.parent.is_symlink() and stat.S_IMODE(path.stat().st_mode)==0o600 and stat.S_IMODE(path.parent.stat().st_mode)==0o700 and 0<path.stat().st_size<2*1024*1024,"Fresh private M0 baseline required")
    state=json.loads(path.read_text())
    require(state.get("main")==q["main"] and state.get("stage")==q["stage"] and state.get("run")==env.get("GITHUB_RUN_ID") and state.get("attempt")==env.get("GITHUB_RUN_ATTEMPT") and state.get("bookmark")==q["backup_bookmark"],"M0 baseline belongs to a different release or backup")
    require(type(state.get("captured")) is int and int(time.time())-7200<=state["captured"]<=int(time.time()),"M0 baseline expired")
    require(state.get("phase") in ("captured","verified"),"M0 baseline incomplete")
    return state
def require_gate(env,verified=False):
    # Existing authorised legacy workflows have their own controls; this
    # helper is mandatory for the coordinated Cloudflare release only.
    q=context(env);state=read_state(env,q)
    require(not verified or state["phase"]=="verified","Independent post-migration M0 verification required")
    return q,state
