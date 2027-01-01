"""Fixed-label stage diagnostics. Never relay exception messages, bodies or credentials."""
import re
import urllib.error
import json
import os
import subprocess
from pathlib import Path

LABELS=frozenset((
    "request_context","trusted_artifact","restore_package","backend_preflight",
    "frontend_baseline","current_head","frontend_publish","frontend_readback",
    "backend_context","backend_checkout","backend_config","database_identity",
    "database_schema","database_revisions","worker_settings","worker_secret_types",
    "worker_d1_binding","worker_kv_binding","worker_environment","worker_origin",
    "hosted_frontend_proof","worker_active_version","worker_dry_run",
    "backend_current_head","worker_unchanged","backend_publish","backend_health",
    "branded_context","branded_ready","branded_package_identity","branded_restore",
    "branded_zone","branded_dns","branded_routes","branded_domains","branded_workers",
    "branded_legacy_version","branded_api_version","branded_legacy_bindings",
    "branded_inventory","branded_api_settings","branded_previous_health","branded_config",
    "branded_frontend_dry_run","branded_frontend_publish","branded_api_publish",
    "branded_attach_api","branded_attach_frontend","branded_public_checks","branded_preflight",
    "branded_cli","branded_head","branded_settings_match",
    "branded_existing_api_health","branded_hosted_frontend_suite","branded_legacy_api_suite",
    "existing_batch12_schema","unchanged_batch12_schema",
    "invitation_api_publish",
    "invitation_context",
    "invitation_exact_candidate",
    "invitation_frontend_dry_run",
    "invitation_frontend_publish",
    "invitation_migrate_disabled",
    "invitation_migration_rehearsal",
    "invitation_post_migration_restore",
    "invitation_private_restore",
    "invitation_export_cli",
    "invitation_export_api",
    "invitation_restore_sql",
    "invitation_restore_integrity",
    "invitation_restore_inventory",
    "invitation_publish",
    "invitation_restore_package",
    "invitation_worker_dry_run",
))
CODES=frozenset(("REJECTED","INVALID_DATA","IO_ERROR","TIMEOUT","COMMAND_FAILED","UNEXPECTED"))
class ReadFailure(RuntimeError):
    def __init__(self,status):
        super().__init__("Protected read failed")
        self.status=status

def failure_code(exc):
    if isinstance(exc,ReadFailure) and type(exc.status) is int and 100<=exc.status<=599:
        return "HTTP_"+str(exc.status)
    if isinstance(exc,TimeoutError):return "TIMEOUT"
    if isinstance(exc,(ValueError,KeyError,TypeError,AttributeError)):return "INVALID_DATA"
    if isinstance(exc,OSError):return "IO_ERROR"
    if isinstance(exc,RuntimeError):return "REJECTED"
    return "UNEXPECTED"

def phase(label,action,*args,**kwargs):
    if label not in LABELS:raise ValueError("Unknown diagnostic phase")
    print("PKR_STAGE_CHECK "+label+" START",flush=True)
    try:result=action(*args,**kwargs)
    except Exception as exc:
        print("PKR_STAGE_CHECK "+label+" FAIL "+failure_code(exc),flush=True)
        raise
    print("PKR_STAGE_CHECK "+label+" PASS",flush=True)
    return result

def safe_lines(output):
    if not isinstance(output,str):return []
    rows=[]
    for line in output.splitlines():
        match=re.fullmatch(r"PKR_STAGE_CHECK ([a-z_]+) (START|PASS|FAIL(?: (?:[A-Z_]+|HTTP_[1-5][0-9]{2})))",line)
        if not match or match[1] not in LABELS:continue
        state=match[2]
        if state.startswith("FAIL "):
            code=state[5:]
            if code not in CODES and not re.fullmatch(r"HTTP_[1-5][0-9]{2}",code):continue
        rows.append(line)
        if len(rows)>=256:break
    return rows

def read_public_json(kind,runner=subprocess.run):
    """Use the previously successful Node public-probe transport, not provider auth."""
    if kind not in ("frontend-proof","api-health","branded-frontend-proof","branded-api-health","branded-worker-proof"):
        raise ValueError("Unknown public staging check")
    child={"PATH":os.environ.get("PATH","")}
    try:
        result=runner(["node",str(Path(__file__).with_name("stage-public-probe.cjs")),kind],
                      env=child,capture_output=True,text=True,timeout=30)
        if result.returncode!=0 or len(result.stdout)>65536:
            raise ValueError("Public staging probe did not complete")
        data=json.loads(result.stdout)
        status=data.get("status")
        if type(status) is not int or not 100<=status<=599:
            raise ValueError("Invalid public probe status")
        if status!=200:raise ReadFailure(status)
        if set(data)!={"status","cacheControl","body"} or not isinstance(data["body"],dict) or not isinstance(data["cacheControl"],str) or len(data["cacheControl"])>1024:
            raise ValueError("Invalid public probe result")
        return data["body"],{"Cache-Control":data["cacheControl"]}
    except ReadFailure:raise
    except subprocess.TimeoutExpired:raise TimeoutError("Public staging probe timed out") from None
    except Exception:raise RuntimeError("Public staging probe failed; no response or credential details logged") from None
