#!/usr/bin/env python3
"""Copy reviewed KV aliases to indexed D1. No player or money writes.
Run only with the matching Worker in migrating mode and requests drained.
Default is a read-only verification. Never log provider responses or IDs.
"""
import argparse
import collections
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
ACCOUNT="4b4794b983d6966f4207d2ff4fd8c991"
TARGETS={
 "staging":("03577857-fc94-49ed-bd1b-5cd658aa0978","9e86adbcfb5d4817a32dfd4482d3dbf9","pkr-reloaded-worker-staging.jeemit1.workers.dev"),
 "production":("e21a4823-ef28-496a-9f49-fa3e04dc73bf","35132989116243c6b9a79f7a8151e328","pkr-reloaded-worker.jeemit1.workers.dev")
}
PREFIX="room-player-merge:v1:"
FIELDS=("from_user_id","to_user_id","from_name","to_name","created_at","created_by")
class Stop(Exception): pass
def require(ok,message):
 if not ok: raise Stop(message)
def main():
 p=argparse.ArgumentParser()
 p.add_argument("--environment",choices=TARGETS,required=True)
 p.add_argument("--apply",action="store_true")
 p.add_argument("--writes-frozen",action="store_true")
 a=p.parse_args()
 token=os.environ.get("CLOUDFLARE_API_TOKEN")
 require(token and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==ACCOUNT,"Expected scoped Cloudflare token and reviewed account.")
 db,kv,host=TARGETS[a.environment]
 root="https://api.cloudflare.com/client/v4/accounts/"+ACCOUNT
 def call(path,body=None,raw=False):
  req=urllib.request.Request(root+path,data=json.dumps(body).encode() if body is not None else None,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
  try:
   with urllib.request.urlopen(req,timeout=30) as res: data=json.loads(res.read())
  except (urllib.error.URLError,ValueError): raise Stop("Cloudflare API request failed; no private response logged.") from None
  if raw:return data
  require(isinstance(data,dict) and data.get("success") is True,"Cloudflare API did not confirm success.")
  return data
 def sql(query,params=()):
  result=call("/d1/database/"+db+"/query",{"sql":query,"params":list(params)})["result"]
  require(len(result)==1 and result[0].get("success") is True,"D1 query not confirmed.")
  return result[0].get("results",[])
 def mode():
  try:
   with urllib.request.urlopen("https://"+host+"/health",timeout=20) as response: h=json.loads(response.read())
  except Exception: raise Stop("Worker health not verified.") from None
  require(h.get("environment")==a.environment,"Worker environment mismatch.")
  return h.get("room_merge_store")
 if a.apply:require(a.writes_frozen and mode()=="migrating","Freeze merge writes, verify health, and drain old Worker requests first.")
 require(not sql("SELECT ready FROM pkr_room_merge_cutover WHERE id=1"),"Already cut over; do not recopy legacy records.")
 rooms={r["id"] for r in sql("SELECT id FROM events")}
 def inventory():
  result=[];cursor=None;seen=set()
  while True:
   args={"prefix":PREFIX,"limit":1000}
   if cursor:args["cursor"]=cursor
   page=call("/storage/kv/namespaces/"+kv+"/keys?"+urllib.parse.urlencode(args))
   for item in page["result"]:
    key=item["name"]
    require(key.startswith(PREFIX) and key not in seen,"Invalid or duplicated legacy key.")
    seen.add(key)
    v=call("/storage/kv/namespaces/"+kv+"/values/"+urllib.parse.quote(key,safe=""),raw=True)
    require(isinstance(v,dict) and all(k in v for k in FIELDS),"Invalid legacy alias record.")
    require(all(isinstance(v[k],str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}",v[k]) for k in ("from_user_id","to_user_id","created_by")),"Invalid alias identity.")
    require(v["from_user_id"]!=v["to_user_id"] and type(v["created_at"]) is int and 0<v["created_at"]<=9007199254740991,"Invalid alias metadata.")
    require(all(isinstance(v[k],str) and 0<len(v[k].strip()) and len(v[k])<=100 and not re.search(r"[\x00-\x1f\x7f<>]",v[k]) for k in ("from_name","to_name")),"Invalid alias name.")
    tail=":"+v["from_user_id"]
    require(key.endswith(tail),"Key/value identity mismatch.")
    event=key[len(PREFIX):-len(tail)]
    require(event in rooms,"Alias has no existing room.")
    result.append((event,)+tuple(v[k] for k in FIELDS))
   new=page.get("result_info",{}).get("cursor")
   if not new:break
   require(new!=cursor,"KV pagination stalled.")
   cursor=new
  counts=collections.Counter(x[0] for x in result)
  require(all(x<=80 for x in counts.values()) and len({x[:2] for x in result})==len(result),"Alias count or identity conflict.")
  return sorted(result)
 def copied():
  return sorted(tuple(r[k] for k in ("event_id",)+FIELDS) for r in sql("SELECT event_id,from_user_id,to_user_id,from_name,to_name,created_at,created_by FROM pkr_room_merges"))
 before=inventory()
 existing=copied()
 require(set(existing)<=set(before),"Unexpected SQL alias; reconcile before proceeding.")
 print("Verified source alias count:",len(before),"Existing matching SQL alias count:",len(existing),flush=True)
 if not a.apply:return
 for record in before:
  sql("INSERT INTO pkr_room_merges(event_id,from_user_id,to_user_id,from_name,to_name,created_at,created_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id,from_user_id) DO NOTHING",record)
 require(mode()=="migrating" and inventory()==before and copied()==before,"Source/copy changed; cutover withheld.")
 sql("INSERT INTO pkr_room_merge_cutover(id,ready,migrated_at) VALUES(1,1,unixepoch())")
 require(sql("SELECT ready FROM pkr_room_merge_cutover WHERE id=1")==[{"ready":1}],"Cutover marker not confirmed.")
 print("Exact alias copy verified. Set PKR_ROOM_MERGES_D1=1 only on this environment; then verify authenticated standings.",flush=True)
if __name__=="__main__":
 try:main()
 except (Stop,KeyError,TypeError,ValueError,TimeoutError) as e:
  print("STOP:",str(e) if isinstance(e,Stop) else "Unexpected private data or provider response; inspect securely.",file=sys.stderr)
  sys.exit(1)
