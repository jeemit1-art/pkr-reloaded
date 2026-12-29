#!/usr/bin/env python3
"""Verify and retain the exact tested production-target ASSETS-only frontend.
No provider credentials, deployment, domain changes or activation."""
import gzip, importlib.util, json, os, re, shutil, sys, tarfile, tempfile, unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent
def load(n,p):
    spec=importlib.util.spec_from_file_location(n,HERE/p)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
p=load("candidate_pack","package-cloudflare-stage.py")
pub=load("candidate_config","publish-cloudflare-stage.py")
require=p.require
TARGET="pkr-reloaded-frontend"
API="https://pkr-reloaded-worker.jeemit1.workers.dev"
ARCHIVE="production-build-output-v1.tar.gz"
REPO="jeemit1-art/pkr-reloaded"
BRANCHES={"refs/heads/development/pkr-production-release-engineering-20261229","refs/heads/release/pkr-store-beta-preflight-20261211","refs/heads/main"}
SUITES={(e,r,w) for e in ("chromium","webkit") for r in ("host","member") for w in ("390","1440")}
def identity(env):
    require(env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REF") in BRANCHES and env.get("GITHUB_EVENT_NAME")=="push" and env.get("CI")=="true","Exact candidate CI context required")
    require(env.get("GITHUB_REF")!="refs/heads/main" or env.get("GITHUB_REF_PROTECTED")=="true","Protected main candidate required")
    for k in ("GITHUB_SHA","PKR_SOURCE_TREE"):require(re.fullmatch(r"[a-f0-9]{40}",env.get(k,"")),"Exact source and tree required")
    for k in ("GITHUB_RUN_ID","GITHUB_RUN_ATTEMPT"):require(re.fullmatch(r"[1-9][0-9]*",env.get(k,"")),"Exact workflow run/attempt required")
    require(not any(env.get(k) for k in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_API_KEY","VERCEL_TOKEN","STRIPE_SECRET_KEY","JWT_SECRET","GOOGLE_CLIENT_SECRET")),"Credential-free candidate required")
    return {"sourceSha":env["GITHUB_SHA"],"sourceTree":env["PKR_SOURCE_TREE"],"sourceRef":env["GITHUB_REF"],"runId":env["GITHUB_RUN_ID"],"runAttempt":env["GITHUB_RUN_ATTEMPT"]}
def read_json(path,max_size=8*1024*1024):
    require(path.is_file() and not path.is_symlink() and 0<path.stat().st_size<=max_size,"Invalid JSON evidence file")
    return json.loads(path.read_bytes())
def output_inventory(root,source):
    rows=p.inventory(root)
    require(read_json(root/"config.json")==pub.EXPECTED_ROOT,"Unexpected build root")
    require(read_json(root/"workers/default/worker.config.json")=={**pub.EXPECTED_WORKER,"name":TARGET},"Production target or private binding mismatch")
    require({x.name for x in root.iterdir()}=={"config.json","workers"} and {x.name for x in (root/"workers").iterdir()}=={"default"},"Unexpected worker output")
    require((root/"workers/default/bundle/index.js").is_file(),"Missing compiled Worker")
    releases=workspaces=0
    for row in rows:
        name=row["path"];parts=Path(name).parts
        require("pkr-review" not in parts and "review-proof.json" not in parts,"Staging or rehearsal output cannot enter production candidate")
        if parts[-1]=="release-proof.json":
            require(read_json(root/name,4096)=={"schema":1,"commit":source,"environment":"production","api_origin":API},"Wrong production release proof")
            releases+=1
        if parts[-2:]==("pkr-app","workspace-proof.json"):
            expected={"schema":1,"commit":source,"environment":"production","publicationAuthorised":False,"api_origin":API,"entry":"/pkr-app/index.html","runtime":"actual-clean-workspace","sharedOrigin":True,"gameplay":"existing","serviceWorkerMigration":False,"billing":False,"defaultDashboard":True,"manifestStartUrl":"/dashboard"}
            require(read_json(root/name,4096)==expected,"Wrong production workspace proof")
            html=(root/name).parent/"index.html";require(html.is_file() and html.stat().st_size<1024*1024,"Missing compiled private workspace")
            text=html.read_text()
            require("/pkr-app/assets/" in text and "noindex" in text and 'src="/entry.tsx"' not in text,"Unexpected private workspace HTML")
            workspaces+=1
    require(releases>0 and workspaces>0,"Missing production or workspace proof")
    return rows
def check_reports(directory,source):
    audit=read_json(directory/"dependency-audit.json")
    v=audit.get("metadata",{}).get("vulnerabilities",{})
    require(all(type(v.get(k)) is int and v[k]==0 for k in ("high","critical")),"Dependency security gate failed")
    log=(directory/"runtime-checks.txt").read_text()
    lines=[line for line in log.splitlines() if line.startswith("PASS isolated production origin, existing authenticated handoff and responsive workspace ")]
    passed=[tuple(line.split()[-3:]) for line in lines]
    require(len(passed)==8 and set(passed)==SUITES,"Incomplete Chromium/WebKit host/member coverage")
    require(read_json(directory/"release-proof.json",4096)=={"schema":1,"commit":source,"environment":"production","api_origin":API},"Runtime proof differs")
    for name in ("prebuilt-dry-run.txt","public-legal-checks.txt","brand-runtime-checks.txt"):
        f=directory/name;require(f.is_file() and 0<f.stat().st_size<2*1024*1024,"Missing required local verification report")
    return {name:p.sha256_file(directory/name) for name in ("dependency-audit.json","runtime-checks.txt","release-proof.json","workspace-proof.json","prebuilt-dry-run.txt","public-legal-checks.txt","brand-runtime-checks.txt")}
def write_archive(root,rows,archive):
    with archive.open("xb") as raw,gzip.GzipFile(fileobj=raw,filename="",mode="wb",mtime=0) as gz,tarfile.open(fileobj=gz,mode="w",format=tarfile.PAX_FORMAT) as tar:
        for row in rows:
            src=root/row["path"];info=tar.gettarinfo(str(src),arcname="production-output/"+row["path"])
            require(info.isfile() and info.size==row["bytes"],"Output changed during packaging")
            info.uid=info.gid=0;info.uname=info.gname="";info.mtime=0;info.mode=0o644
            with src.open("rb") as stream:tar.addfile(info,stream)
def restore_archive(archive,rows,dest):
    require(isinstance(rows,list) and 0<len(rows)<=p.MAX_FILES,"Invalid output inventory")
    expected={}
    for row in rows:
        require(set(row)=={"path","bytes","sha256"} and type(row["bytes"]) is int and row["bytes"]>=0 and re.fullmatch(r"[a-f0-9]{64}",row["sha256"]),"Invalid output inventory entry")
        name=row["path"];p.safe_relative(name);key="production-output/"+name
        require(key not in expected,"Duplicate output entry");expected[key]=row
    require(sum(row["bytes"] for row in rows)<=p.MAX_BYTES,"Output exceeds review bounds")
    dest.mkdir(parents=True,exist_ok=False);seen=set()
    with tarfile.open(archive,mode="r|gz") as tar:
        for entry in tar:
            row=expected.get(entry.name)
            require(row is not None and entry.name not in seen and entry.isfile() and entry.size==row["bytes"],"Unexpected archive member")
            path=dest.joinpath(*p.safe_relative(row["path"]).parts);path.parent.mkdir(parents=True,exist_ok=True)
            with tar.extractfile(entry) as src,path.open("xb") as out:shutil.copyfileobj(src,out,1024*1024)
            require(path.stat().st_size==row["bytes"] and p.sha256_file(path)==row["sha256"],"Restored file differs")
            seen.add(entry.name)
    require(seen==set(expected) and p.inventory(dest)==rows,"Incomplete restored production output")
def verify(package,dest,expected):
    manifest=read_json(package/"manifest.json")
    require(all(manifest.get(k)==v for k,v in expected.items()) and manifest.get("schema")==1 and manifest.get("repository")==REPO and manifest.get("target")==TARGET and manifest.get("archive")==ARCHIVE and manifest.get("lockSha256")==p.LOCK,"Wrong candidate identity")
    require(all(manifest.get(k) is True for k in ("syntheticBrowserAccepted","localRuntimeVerified","prebuiltDryRunPassed")) and all(manifest.get(k) is False for k in ("publicationAuthorised","remoteDeployment","authenticatedAcceptance","commercialApproval")),"Incomplete or overstated candidate evidence")
    archive=package/ARCHIVE
    require(archive.is_file() and not archive.is_symlink() and archive.stat().st_size==manifest.get("archiveBytes") and 0<archive.stat().st_size<=p.MAX_BYTES and p.sha256_file(archive)==manifest.get("archiveSha256"),"Candidate archive digest differs")
    reports=package/"reports";require(check_reports(reports,expected["sourceSha"])==manifest.get("reportSha256"),"Candidate review reports changed")
    rows=manifest["files"];restore_archive(archive,rows,dest)
    require(output_inventory(dest,expected["sourceSha"])==rows,"Restored config or proof differs")
    return manifest
def package(root,snapshot,reports,out,env):
    exact=identity(env);source=exact["sourceSha"]
    rows=output_inventory(root,source);require(rows==snapshot,"Compiled output changed after tests")
    checks=check_reports(reports,source)
    require(p.sha256_file(Path("package-lock.json"))==p.LOCK,"Reviewed dependency lock changed")
    out.mkdir(parents=True,exist_ok=False);archive=out/ARCHIVE
    write_archive(root,rows,archive)
    require(output_inventory(root,source)==rows,"Compiled output changed during packaging")
    (out/"reports").mkdir()
    for name in checks:shutil.copyfile(reports/name,out/"reports"/name)
    manifest={"schema":1,"repository":REPO,**exact,"target":TARGET,"lockSha256":p.LOCK,"archive":ARCHIVE,"archiveBytes":archive.stat().st_size,"archiveSha256":p.sha256_file(archive),"files":rows,"reportSha256":checks,"syntheticBrowserAccepted":True,"localRuntimeVerified":True,"prebuiltDryRunPassed":True,"publicationAuthorised":False,"remoteDeployment":False,"authenticatedAcceptance":False,"commercialApproval":False}
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    with tempfile.TemporaryDirectory() as tmp:verify(out,Path(tmp)/"restored",exact)
    print("PASS independently restored exact production candidate; no publication or authenticated acceptance")
def self_test():
    source="a"*40
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)/"output";bundle=root/"workers/default/bundle";workspace=bundle/"assets/pkr-app";workspace.mkdir(parents=True)
        (bundle/"index.js").write_text("export default {}")
        (root/"config.json").write_text(json.dumps(pub.EXPECTED_ROOT));(root/"workers/default/worker.config.json").write_text(json.dumps({**pub.EXPECTED_WORKER,"name":TARGET}))
        release=workspace.parent/"release-proof.json";release.write_text(json.dumps({"schema":1,"commit":source,"environment":"production","api_origin":API}))
        (workspace/"workspace-proof.json").write_text(json.dumps({"schema":1,"commit":source,"environment":"production","publicationAuthorised":False,"api_origin":API,"entry":"/pkr-app/index.html","runtime":"actual-clean-workspace","sharedOrigin":True,"gameplay":"existing","serviceWorkerMigration":False,"billing":False,"defaultDashboard":True,"manifestStartUrl":"/dashboard"}))
        (workspace/"index.html").write_text('<meta name="robots" content="noindex"><script src="/pkr-app/assets/app.js"></script>')
        rows=output_inventory(root,source);archive=Path(tmp)/ARCHIVE;write_archive(root,rows,archive);restore_archive(archive,rows,Path(tmp)/"restored")
        def rejects(fn):
            try:fn()
            except ValueError:return
            raise AssertionError("Unsafe candidate accepted")
        release.write_text(json.dumps({"schema":1,"commit":source,"environment":"production-rehearsal","api_origin":API}));rejects(lambda:output_inventory(root,source))
        release.write_text(json.dumps({"schema":1,"commit":source,"environment":"production","api_origin":API}))
        (workspace/"review-proof.json").write_text("{}");rejects(lambda:output_inventory(root,source));(workspace/"review-proof.json").unlink()
        (root/"workers/default/worker.config.json").write_text(json.dumps({**pub.EXPECTED_WORKER,"name":p.TARGET}));rejects(lambda:output_inventory(root,source))
        bad=Path(tmp)/"bad.tar.gz"
        with tarfile.open(bad,"w:gz") as tar:
            member=tarfile.TarInfo("../outside");member.size=0;tar.addfile(member)
        rejects(lambda:restore_archive(bad,rows,Path(tmp)/"bad"))
    print("PASS production candidate target, proof, private workspace, archive restoration and rejection fixtures")
if __name__=="__main__":
    a=sys.argv[1:]
    try:
        if a==["--self-test"]:self_test()
        elif len(a)==3 and a[0]=="snapshot":Path(a[2]).write_text(json.dumps(output_inventory(Path(a[1]),identity(os.environ)["sourceSha"]),indent=2)+"\n")
        elif len(a)==5 and a[0]=="package":package(Path(a[1]),read_json(Path(a[2])),Path(a[3]),Path(a[4]),os.environ)
        elif len(a)==3 and a[0]=="verify":verify(Path(a[1]),Path(a[2]),identity(os.environ));print("PASS restored production candidate and all eight browser results")
        else:raise ValueError("Invalid command")
    except (OSError,ValueError,KeyError,TypeError,AttributeError,tarfile.TarError) as e:raise SystemExit("Production candidate stopped: "+str(e)) from None
