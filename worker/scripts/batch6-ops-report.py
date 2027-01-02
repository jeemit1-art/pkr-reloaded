#!/usr/bin/env python3
"""Read-only report from PRIVATE, already-redacted PKR_OPERATION_V1/PKR_JOB_V1 JSONL.
No network, customer records, provider calls, secret access or alert sending.
A missing or incomplete record is never represented as a healthy service.
"""
import argparse
import json
import math
import re
import statistics
import time
from pathlib import Path

INTERVALS={"tournament_clock":60000,"historical_cleanup":60000,"native_receipts":3600000,"payment_reminders":3600000,"game_reminders":3600000}
AREAS={"account","billing","membership","reporting","payments","invitations","notifications","games","availability","other"}
COUNTS=("scanned","eligible","attempted","accepted","suppressed","failed","unconfirmed","backlog")
PHASES={"started","finished","failed"}
def whole(x):
    return type(x) is int and x>=0
def reference(x):
    return isinstance(x,str) and re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}",x) is not None
def summary(records,release,now):
    if not isinstance(release,str) or re.fullmatch(r"[a-f0-9]{40}",release) is None or not whole(now):
        raise ValueError("Exact candidate and observation time required")
    jobs={k:[] for k in INTERVALS}
    reads={k:[] for k in AREAS}
    invalid=0
    for row in records:
        if not isinstance(row,dict): invalid+=1;continue
        if row.get("release")!=release or row.get("environment")!="production":continue
        if not reference(row.get("reference")):invalid+=1;continue
        if row.get("kind")=="PKR_JOB_V1":
            job=row.get("job");at=row.get("scheduled_ms");seen=row.get("observed_ms");counts=row.get("counts")
            if job not in jobs or row.get("phase") not in PHASES or not whole(at) or not whole(seen) or not at<=seen<=now or not isinstance(counts,dict) or any(k not in counts or counts[k] is not None and not whole(counts[k]) for k in COUNTS):
                invalid+=1;continue
            jobs[job].append({"reference":row["reference"],"scheduled_ms":at,"observed_ms":seen,"phase":row["phase"],"counts":{k:counts[k] for k in COUNTS}})
        elif row.get("kind")=="PKR_OPERATION_V1" and row.get("client")=="worker" and row.get("method")=="GET":
            area=row.get("area");elapsed=row.get("elapsed_ms");status=row.get("status");size=row.get("response_bytes")
            if area not in reads or not whole(elapsed) or not whole(status) or not 100<=status<=599 or size is not None and not whole(size):
                invalid+=1;continue
            reads[area].append((elapsed,status,size))
    observations={}
    for job,rows in jobs.items():
        if not rows:observations[job]={"state":"unverified","last_scheduled_ms":None,"counts":None};continue
        slot=max(r["scheduled_ms"] for r in rows)
        latest=[r for r in rows if r["scheduled_ms"]==slot]
        refs={r["reference"] for r in latest}
        terminals=[r for r in latest if r["phase"]!="started"]
        terminal=terminals[0] if len(terminals)==1 and len(refs)==1 and any(r["phase"]=="started" for r in latest) else None
        counts=terminal["counts"] if terminal else None
        if now-slot>2*INTERVALS[job]:state="missed_or_stale"
        elif len(refs)!=1 or len(terminals)>1:state="ambiguous"
        elif not terminal:state="incomplete"
        elif terminal["phase"]=="failed" or (counts["failed"] or 0)>0:state="failed"
        elif (counts["unconfirmed"] or 0)>0 or (counts["backlog"] or 0)>0:state="attention"
        elif counts["eligible"]==0:state="ran_no_eligible"
        else:state="ran_counts_partial"
        observations[job]={"state":state,"last_scheduled_ms":slot,"counts":counts}
    performance={}
    for area,rows in reads.items():
        times=sorted(r[0] for r in rows);sizes=[r[2] for r in rows if r[2] is not None]
        performance[area]={"samples":len(rows),"errors":sum(r[1]>=500 for r in rows),"median_ms":statistics.median(times) if times else None,"p95_ms":times[math.ceil(.95*len(times))-1] if times else None,"known_response_bytes_samples":len(sizes),"max_known_response_bytes":max(sizes) if sizes else None}
    return {"schema":1,"release":release,"as_of_ms":now,"source":"supplied_private_redacted_log_export_only","invalid_records":invalid,"scheduled_jobs":observations,"read_performance":performance,"operator_review_required":True,"production_release_authorised":False}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--records",type=Path,required=True);p.add_argument("--release",required=True);p.add_argument("--now-ms",type=int,default=None);args=p.parse_args()
    if not args.records.is_file() or args.records.stat().st_size>32*1024*1024:raise ValueError("A bounded private redacted JSONL file is required")
    with args.records.open(encoding="utf-8") as f:
        rows=[]
        for line in f:
            if not line.strip():continue
            try:rows.append(json.loads(line))
            except ValueError:rows.append(None)
    print(json.dumps(summary(rows,args.release,args.now_ms if args.now_ms is not None else int(time.time()*1000)),indent=2))
if __name__=="__main__":
    try:main()
    except (ValueError,OSError,TypeError):raise SystemExit("Operational report unavailable; no health or release acceptance inferred") from None
