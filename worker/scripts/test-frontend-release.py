#!/usr/bin/env python3
"""Synthetic frontend release tests; no credentials or network."""
import importlib.util
from pathlib import Path
s=importlib.util.spec_from_file_location("frontend_gate",Path(__file__).with_name("check-frontend-release.py"))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
a,b="a"*40,"b"*40
uid="dpl_Synthetic123"
host="pkr-reloaded-synthetic-jeemit1-arts-projects.vercel.app"
d={"id":uid,"project":{"id":m.PROJECT},"name":"pkr-reloaded","readyState":"READY","target":None,"url":host,
   "meta":{"githubOrg":"jeemit1-art","githubRepo":"pkr-reloaded","githubCommitSha":a,"githubCommitRef":m.BRANCH}}
assert m.verify_deployment(d,a,"staging",uid)==(uid,host)
p={**d,"target":"production","meta":{**d["meta"],"githubCommitRef":"main"}}
assert m.verify_deployment(p,a,"production",uid)==(uid,host)

def rejects(fn):
    try:fn()
    except RuntimeError:return
    raise AssertionError("Unsafe release accepted")

for key,value in (("project",{"id":"other"}),("id","dpl_Other"),("name","other"),
                  ("target","production"),("readyState","BUILDING"),("url","example.com")):
    rejects(lambda:m.verify_deployment({**d,key:value},a,"staging",uid))
for key,value in (("githubCommitSha",b),("githubCommitRef","main"),("githubOrg","other"),("githubRepo","other")):
    rejects(lambda:m.verify_deployment({**d,"meta":{**d["meta"],key:value}},a,"staging",uid))
rejects(lambda:m.verify_deployment(d,a,"production",uid))
rejects(lambda:m.verify_deployment({**d,"gitSource":{"sha":b}},a,"staging",uid))
proof={"schema":1,"commit":a,"environment":"staging","api_origin":m.STAGING}
m.verify_proof(proof,a,"staging")
for key,value in (("commit",b),("environment","production"),("api_origin",m.PRODUCTION),("schema",2)):
    rejects(lambda:m.verify_proof({**proof,key:value},a,"staging"))
rejects(lambda:m.verify_proof({**proof,"extra":"unreviewed"},a,"staging"))
m.metadata=lambda lookup,token:d
m.read_proof=lambda *args:proof
m.verify_stage(a,uid,"synthetic",None)
m.metadata=lambda lookup,token:{**d,"id":"dpl_Wrong"} if lookup==m.STAGE_ALIAS else d
rejects(lambda:m.verify_stage(a,uid,"synthetic",None))
m.api=lambda *args,**kwargs:{"id":m.PROJECT,"autoAssignCustomDomains":False}
m.require_project_hold("synthetic")
m.api=lambda *args,**kwargs:{"id":m.PROJECT,"autoAssignCustomDomains":True}
rejects(lambda:m.require_project_hold("synthetic"))
m.api=lambda *args,**kwargs:{"id":m.PROJECT}
rejects(lambda:m.require_project_hold("synthetic"))
print("PASS exact project, target, commit, immutable and branch-alias proof, and production hold")

m.api=lambda *args,**kwargs:{"id":m.TEAM,"billing":{"plan":"pro"}}
m.require_commercial_hosting("synthetic")
for plan in ("hobby",None,"unknown"):
    m.api=lambda *args,**kwargs:{"id":m.TEAM,"billing":{"plan":plan}}
    rejects(lambda:m.require_commercial_hosting("synthetic"))
print("PASS commercial hosting preflight rejects Hobby before production mutation")
