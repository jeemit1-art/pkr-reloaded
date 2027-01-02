#!/usr/bin/env python3
import importlib.util
import json
from pathlib import Path
spec=importlib.util.spec_from_file_location("ops",Path(__file__).with_name("batch6-ops-report.py"))
ops=importlib.util.module_from_spec(spec);spec.loader.exec_module(ops)
sha="a"*40;now=1800000000000;ref="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
base={"kind":"PKR_JOB_V1","release":sha,"environment":"production","reference":ref,"job":"payment_reminders","scheduled_ms":now-1000,"observed_ms":now-500,"counts":{k:None for k in ops.COUNTS}}
def row(phase,**changes):return {**base,"phase":phase,**changes}
started=row("started")
finished=row("finished",counts={**base["counts"],"eligible":0,"failed":0})
assert ops.summary([],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="unverified"
assert ops.summary([started],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="incomplete"
assert ops.summary([started,finished],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="ran_no_eligible"
assert ops.summary([started,finished],sha,now+7200001)["scheduled_jobs"]["payment_reminders"]["state"]=="missed_or_stale"
assert ops.summary([started,row("failed")],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="failed"
assert ops.summary([started,finished,finished],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="ambiguous"
assert ops.summary([started,row("finished",counts={**base["counts"],"eligible":2,"unconfirmed":1})],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="attention"
read={"kind":"PKR_OPERATION_V1","environment":"production","release":sha,"client":"worker","method":"GET","area":"reporting","reference":ref,"status":200,"elapsed_ms":10,"response_bytes":100,"raw_private":"never-export"}
report=ops.summary([started,finished,read,{**read,"elapsed_ms":30,"status":503,"response_bytes":None}],sha,now)
assert report["read_performance"]["reporting"]=={"samples":2,"errors":1,"median_ms":20,"p95_ms":30,"known_response_bytes_samples":1,"max_known_response_bytes":100}
assert report["read_performance"]["account"]["p95_ms"] is None and report["production_release_authorised"] is False
assert "never-export" not in json.dumps(report) and ref not in json.dumps(report)
assert ops.summary([row("finished",release="b"*40)],sha,now)["scheduled_jobs"]["payment_reminders"]["state"]=="unverified"
print("PASS operational log rehearsal: missing, stale, incomplete, failure, duplicate and empty jobs; safe latency report")
