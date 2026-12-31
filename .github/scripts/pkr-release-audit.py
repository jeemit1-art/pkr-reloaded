#!/usr/bin/env python3
"""Read-only release verification and diagnostics: T02, T03 and T07.
Use exact, independently restored candidate evidence. Never changes a deployment,
requests approval, writes application data, or treats a candidate as publication.
Existing release-proof.json, app-version.json and manifest.json stay unchanged.
"""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import importlib.util

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('pkr_release_summary', HERE / 'pkr-release-summary.py')
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)
REPO = summary.REPO
SHA = re.compile(r'[0-9a-f]{40}\Z')
DIGEST = re.compile(r'[0-9a-f]{64}\Z')
REF = re.compile(r'refs/heads/[A-Za-z0-9._/-]{1,200}\Z')
FILES = ('release-proof.json', 'app-version.json', 'manifest.json')
TARGETS = {
    'development': ('http://127.0.0.1:3000', 'local', None),
    'staging': ('https://staging.mypkr.app', 'staging', 'https://api-staging.mypkr.app'),
    'production': ('https://mypkr.app', 'production', 'https://pkr-reloaded-worker.jeemit1.workers.dev'),
}
MAX_JSON = 1024 * 1024

class AuditError(Exception):
    pass

def require(condition, message):
    if not condition:
        raise AuditError(message)

def sha256(data):
    return hashlib.sha256(data).hexdigest()

def iso(value):
    if not isinstance(value, str) or len(value) > 40:
        return None
    try:
        parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
        if parsed.tzinfo is None:
            return None
        return parsed.astimezone(dt.timezone.utc)
    except (ValueError, OverflowError):
        return None

def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()

def clean_json(raw):
    require(isinstance(raw, bytes) and 0 < len(raw) <= MAX_JSON, 'Invalid JSON size')
    try:
        d = json.loads(raw)
    except (UnicodeError, ValueError):
        raise AuditError('Invalid JSON document') from None
    require(isinstance(d, dict), 'Invalid JSON object')
    return d

def read_file(path, maximum=MAX_JSON):
    p = Path(path)
    require(p.is_file() and not p.is_symlink() and 0 < p.stat().st_size <= maximum, 'Missing or invalid approved file')
    return p.read_bytes()

def safe_relative(value):
    require(isinstance(value, str) and '\\' not in value and '\x00' not in value, 'Unsafe inventory path')
    p = PurePosixPath(value)
    require(not p.is_absolute() and p.parts and all(x not in ('', '.', '..') for x in value.split('/')), 'Unsafe inventory path')
    return p

def proof_identity(env, documents):
    _, label, api = TARGETS[env]
    release = clean_json(documents['release-proof.json'])
    version = clean_json(documents['app-version.json'])
    manifest = clean_json(documents['manifest.json'])
    require(release == {'schema': 1, 'commit': release.get('commit'), 'environment': label, 'api_origin': api}, 'Wrong release environment or provenance')
    require(isinstance(release.get('commit'), str) and SHA.fullmatch(release['commit']), 'Missing exact commit')
    require(set(version) == {'schema', 'version'} and version['schema'] == 1 and isinstance(version['version'], str) and DIGEST.fullmatch(version['version']), 'Invalid app version')
    require(bool(manifest.get('name')) and isinstance(manifest.get('start_url'), str), 'Invalid published app manifest')
    return {'commit': release['commit'], 'app_version': version['version'], 'manifest_sha256': sha256(documents['manifest.json'])}

def load_approved(env, restored_root, inventory_path, inventory_digest, branch, built_at, build_run):
    """Read only the three assets from an independently verified restore.
    The expected inventory hash must be supplied from the approved artifact
    evidence, not calculated from live assets. Existing package verifiers retain
    responsibility for exact run/attempt/tree and whole-archive restoration.
    A local build can use its own recorded output inventory with the same schema.
    """
    require(env in TARGETS, 'Unknown environment')
    require(isinstance(inventory_digest, str) and DIGEST.fullmatch(inventory_digest), 'Approved inventory digest required')
    require(isinstance(branch, str) and REF.fullmatch(branch) and '..' not in branch and '//' not in branch, 'Exact build branch required')
    require(iso(built_at) is not None, 'Recorded build completion time required')
    require(type(build_run) is int and build_run > 0 or env == 'development' and build_run is None, 'Recorded build run required')
    inventory_raw = read_file(inventory_path, 8 * MAX_JSON)
    require(sha256(inventory_raw) == inventory_digest, 'Approved inventory digest mismatch')
    try:
        inventory = json.loads(inventory_raw)
    except (ValueError, UnicodeError):
        raise AuditError('Invalid approved inventory') from None
    if isinstance(inventory, dict):
        if 'sourceRef' in inventory:
            require(inventory['sourceRef'] == branch, 'Build branch differs from approved package')
        if 'runId' in inventory:
            require(str(inventory['runId']) == str(build_run), 'Build run differs from approved package')
        rows = inventory.get('files')
    else:
        rows = inventory
    require(isinstance(rows, list) and 0 < len(rows) <= 20000, 'Invalid approved inventory')
    root = Path(restored_root).resolve(strict=True)
    selected = {}
    seen = set()
    for row in rows:
        require(isinstance(row, dict) and set(row) == {'path','bytes','sha256'}, 'Invalid inventory row')
        p = safe_relative(row['path'])
        require(str(p) not in seen and type(row['bytes']) is int and 0 <= row['bytes'] and isinstance(row['sha256'], str) and DIGEST.fullmatch(row['sha256']), 'Invalid or duplicate inventory entry')
        seen.add(str(p))
        if p.name not in FILES:
            continue
        # All three public assets must be in one and only one reviewed asset root.
        selected.setdefault(str(p.parent), {})[p.name] = row
    roots = [v for v in selected.values() if set(v) == set(FILES)]
    require(len(roots) == 1, 'Expected exactly one approved public asset root')
    documents = {}
    for name, row in roots[0].items():
        p = safe_relative(row['path'])
        candidate = root.joinpath(*p.parts)
        require(candidate.resolve(strict=True).is_relative_to(root) and not any(root.joinpath(*p.parts[:i]).is_symlink() for i in range(1,len(p.parts)+1)), 'Unsafe approved asset path')
        raw = read_file(candidate)
        require(len(raw) == row['bytes'] and sha256(raw) == row['sha256'], 'Restored approved asset differs from inventory')
        documents[name] = raw
    identity = proof_identity(env, documents)
    if isinstance(inventory, dict) and 'sourceSha' in inventory:
        require(inventory['sourceSha'] == identity['commit'], 'Approved package commit differs')
    return {'environment': env, 'branch': branch, 'built_at': iso(built_at).isoformat(), 'build_run': build_run,
            'inventory_sha256': inventory_digest, **identity, 'asset_sha256': {k:sha256(v) for k,v in documents.items()}}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def public_read(env, asset):
    require(env in TARGETS and asset in FILES, 'Unapproved read')
    url = TARGETS[env][0] + '/' + asset
    opener = urllib.request.build_opener(NoRedirect, urllib.request.ProxyHandler({}))
    request = urllib.request.Request(url, headers={'Accept':'application/json, application/manifest+json','Cache-Control':'no-cache'}, method='GET')
    try:
        with opener.open(request, timeout=10) as r:
            require(r.status == 200 and r.geturl() == url, 'Unexpected HTTP response')
            ct = r.headers.get_content_type()
            require(ct in ('application/json','application/manifest+json'), 'Unexpected response type')
            # Existing PKR runtime checks require non-stale app assets. A release
            # proof served without no-store is not sufficient for live acceptance.
            if asset == 'release-proof.json':
                require('no-store' in r.headers.get('Cache-Control','').lower(), 'Cached release proof')
            raw = r.read(MAX_JSON + 1)
            clean_json(raw)
            return raw
    except (urllib.error.URLError, TimeoutError, OSError):
        raise AuditError('Endpoint unavailable') from None

def check_release(env, approved, read=public_read, clock=now):
    require(env in TARGETS and isinstance(approved, dict) and approved.get('environment') == env, 'Wrong approved environment')
    require(isinstance(approved.get('commit'),str) and SHA.fullmatch(approved['commit']) and isinstance(approved.get('app_version'),str) and DIGEST.fullmatch(approved['app_version']), 'Missing exact approved identity')
    digests = approved.get('asset_sha256',{})
    require(set(digests) == set(FILES) and all(isinstance(v,str) and DIGEST.fullmatch(v) for v in digests.values()), 'Missing approved asset inventory')
    result = {'environment':env, 'checked_at':clock(), 'status':'unknown', 'commit':None, 'app_version':None,
              'manifest_sha256':None, 'branch':None, 'built_at':None, 'build_run':None, 'reason':'Endpoint unavailable'}
    try:
        documents = {name:read(env,name) for name in FILES}
        actual = proof_identity(env,documents)
    except (AuditError, TimeoutError, OSError, ValueError, KeyError, TypeError):
        return result
    result.update(actual)
    mismatch = [name for name in FILES if sha256(documents[name]) != digests[name]]
    if mismatch or actual['commit'] != approved['commit'] or actual['app_version'] != approved['app_version'] or actual['manifest_sha256'] != approved.get('manifest_sha256'):
        result.update(status='mismatch', reason='Published assets differ: '+', '.join(mismatch or ['release identity']))
        return result
    result.update(status='verified',reason='Exact approved release proof, installed-app version and manifest match',
                  branch=approved.get('branch'), built_at=approved.get('built_at'),build_run=approved.get('build_run'),
                  approved_inventory_sha256=approved.get('inventory_sha256'))
    return result

def update_last_good(previous, result):
    """Last good is independently keyed by environment; never copy across envs."""
    state = dict(previous or {})
    env = result['environment']
    require(env in TARGETS, 'Unknown environment')
    if result['status'] == 'verified':
        state[env] = {k:result[k] for k in ('environment','checked_at','commit','app_version','manifest_sha256','branch','built_at','build_run','approved_inventory_sha256')}
    return state

def environment_report(approved_by_env, previous=None, read=public_read, clock=now):
    previous = previous or {}
    state = {k:v for k,v in previous.items() if k in TARGETS and isinstance(v,dict) and v.get('environment') == k}
    rows = []
    for env in TARGETS:
        approved = approved_by_env.get(env)
        if approved is None:
            row = {'environment':env,'status':'unknown','reason':'No approved build evidence', 'commit':None,'app_version':None,'manifest_sha256':None,'branch':None,'built_at':None,'build_run':None,'checked_at':clock()}
        else:
            row = check_release(env,approved,read,clock)
        state = update_last_good(state,row)
        row['last_verified'] = state.get(env)
        rows.append(row)
    return {'environments':rows,'last_good':state,
            'rollback_instructions':'On mismatch or unavailable readback, stop release acceptance. Preserve the previous verified reference; inspect the protected release and Cloudflare active frontend/API version IDs. Obtain owner approval for any code rollback to the previously reviewed pair, then independently repeat readback. Never restore or mutate live data as part of this report.'}

# Report only pre-reviewed step names. Unknown workflow steps are identified by
# ordinal and job link, never raw logs, dynamic labels, commands or env values.
KNOWN_JOBS = {'release-safety','preflight-diagnostic','deploy-settlement-v2','build','independent-restore','verify-controls','verified-build-ready','publish-staging','publish-production'}
STEP_REMEDIATION = {
 'Require Cloudflare Actions token before doing work':'Confirm the required protected Actions setting is present; do not paste or print its value. Keep deployment held.',
 'Install locked Worker dependencies for offline audit':'Review the pinned lockfile and dependency availability in an isolated checkout; do not loosen dependency or security checks.',
 'Run bash frontend/scripts/build-production-workspace-rehearsal.sh --candidate':'Reproduce the candidate build locally at this commit and inspect the first safe compiler/build diagnostic.',
 'Run python3 frontend/scripts/package-production-candidate.py --self-test':'Reproduce the packaging self-test locally; preserve exact archive, source and integrity controls.',
 'Locate successful exact-source artifacts and verify staging before requesting approval':'Check exact staging publication, source and artefact availability before requesting protected approval. Do not bypass staging.',
 'Publish exact existing isolated staging pair':'Inspect retained staging checkpoint and active versions; do not retry publication blindly.',
 'Publish existing production pair after protected staging acceptance':'Inspect retained protected checkpoint and active versions; do not retry or roll back without approval.',
 'Verify Cloudflare candidate and current production routing before any mutation':'Review exact candidate provenance and routing baseline without mutation.',
 'Download exact attempt and verify original bytes':'Review the exact run attempt, digest and restore evidence; reject a different candidate.',
}

def diagnostics(run, jobs_document):
    run = summary.exact_run(run,run['id'])
    jobs = summary.exact_jobs(jobs_document,run)
    env = ('production' if run['head_branch']=='main' and summary.WORKFLOWS[run['path']]!='candidate'
           else 'staging' if run['head_branch']==summary.STAGING_BRANCH else 'development')
    if summary.WORKFLOWS[run['path']]=='candidate':
        # Candidate targets production, but is an isolated build, not a live environment.
        env='development'
    failures=[]
    for job in jobs.values():
        if job.get('conclusion')!='failure': continue
        steps = [s for s in job.get('steps',[]) if isinstance(s,dict) and s.get('conclusion')=='failure']
        step = min(steps,key=lambda s:s.get('number') if type(s.get('number')) is int else 10**9) if steps else {}
        started = iso(step.get('started_at')) or iso(job.get('started_at'))
        ended = iso(step.get('completed_at')) or iso(job.get('completed_at'))
        elapsed = round((ended-started).total_seconds(),3) if started and ended and ended>=started else None
        jobid = job.get('id')
        require(type(jobid) is int and jobid>0,'Invalid job ID')
        label = step.get('name')
        number = step.get('number') if type(step.get('number')) is int and step['number']>0 else None
        safe_label = label if label in STEP_REMEDIATION else ('Step '+str(number) if number else 'Failed step not available')
        row={'job':job['name'] if job['name'] in KNOWN_JOBS else 'Failed job','step':safe_label,'step_number':number,
             'elapsed_seconds':elapsed,'elapsed_basis':'step' if iso(step.get('started_at')) and iso(step.get('completed_at')) else 'job',
             'job_url':f'https://github.com/{REPO}/actions/runs/{run["id"]}/job/{jobid}',
             'remediation':STEP_REMEDIATION.get(label,'Inspect the first failure privately and reproduce against the exact source. Keep protected publication held.'),
             'started_at':started.isoformat() if started else None}
        failures.append(row)
    # If timing is unavailable, do not claim a chronological order.
    ordered=sorted(failures,key=lambda row:row['started_at'] or '9999')
    return {'environment':env,'commit':run['head_sha'],'run_id':run['id'],'run_attempt':run['run_attempt'],
            'workflow_conclusion':run['conclusion'],'first_failure':ordered[0] if ordered and all(x['started_at'] for x in ordered) else None,
            'failed_jobs':ordered,'chronology_verified':bool(ordered) and all(x['started_at'] for x in ordered),
            'approval':'Not granted by this report','release_state':'Unverified; independent readback required'}

def atomic_json(path,data):
    path=Path(path)
    require(not path.is_symlink(),'Invalid output path')
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix='.pkr-report-',dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as stream:
            json.dump(data,stream,indent=2,sort_keys=True);stream.write('\n')
            stream.flush();os.fsync(stream.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    d=sub.add_parser('diagnose');d.add_argument('--run-id',type=int,required=True)
    v=sub.add_parser('versions');v.add_argument('--approved-config',required=True,type=Path);v.add_argument('--last-good',required=True,type=Path);v.add_argument('--report',required=True,type=Path)
    args=parser.parse_args()
    try:
        if args.command=='diagnose':
            require(args.run_id>0,'Invalid run ID')
            run=summary.exact_run(summary.gh_get(f'repos/{REPO}/actions/runs/{args.run_id}'),args.run_id)
            jobs=summary.gh_get(f'repos/{REPO}/actions/runs/{args.run_id}/attempts/{run["run_attempt"]}/jobs?per_page=100')
            print(json.dumps(diagnostics(run,jobs),indent=2));return
        require(args.last_good.resolve()!=args.report.resolve() and args.approved_config.resolve() not in (args.last_good.resolve(),args.report.resolve()),'Separate report and evidence paths required')
        config=clean_json(read_file(args.approved_config))
        require(set(config)<=set(TARGETS),'Unknown approved environment')
        approved={}
        for env,row in config.items():
            approved[env]=load_approved(env,row['restored_root'],row['inventory_path'],row['inventory_digest'],row['branch'],row['built_at'],row.get('build_run'))
        previous=clean_json(read_file(args.last_good)) if args.last_good.exists() else {}
        report=environment_report(approved,previous)
        atomic_json(args.report,report);atomic_json(args.last_good,report['last_good'])
        print(json.dumps(report,indent=2))
        if any(r['status']!='verified' for r in report['environments'] if r['environment'] in approved):raise SystemExit(1)
    except (AuditError,summary.EvidenceError,OSError,ValueError,TypeError,KeyError):
        # No environment values, raw exceptions, payloads or credentials.
        print('UNVERIFIED: exact approved evidence or readback unavailable; existing release protections unchanged.')
        raise SystemExit(1)

if __name__=='__main__': main()
