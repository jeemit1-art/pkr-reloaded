// Candidate-only additive API boundary. Keep the original clean-room
// gameplay guard unchanged for every other branch and original protected files.
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const original='4111aaca7962f6343fd4425c047fd60127b1ad53';
const reviewed='85862837488ce1b95499de4c3b639ec63a9f77ab';
const git=args=>execFileSync('git',args,{encoding:'utf8'});
const allowed=[
 'frontend/src/lib/api.ts',
 'worker/src/index.ts',
 'worker/src/types.ts',
 'worker/scripts/check-staging-queries.py',
 'worker/scripts/check-live-schema-parity.py',
 'worker/migrations/20261229_club_coordination.sql',
 'worker/src/routes/club-coordination.ts',
 'worker/src/routes/club-coordination.test.ts',
 'worker/scripts/test-club-coordination-migration.py',
];
const changed=git(['diff','--name-only',reviewed,'HEAD','--','frontend','worker']).trim().split('\n').filter(Boolean);
assert.deepEqual([...changed].sort(),[...allowed].sort(),'Unexpected original frontend/Worker path change');
// Prove the entire original protected tree is identical except the exact
// previously approved review-only build hook and the new coordination paths.
git(['diff','--exit-code',original,'HEAD','--','frontend','worker',':!frontend/scripts/build-cloudflare-candidate.sh',...allowed.map(p=>':!'+p)]);
const before=p=>git(['show',reviewed+':'+p]),now=p=>fs.readFileSync(p,'utf8');
const index='worker/src/index.ts',types='worker/src/types.ts',api='frontend/src/lib/api.ts',queries='worker/scripts/check-staging-queries.py',parity='worker/scripts/check-live-schema-parity.py';
assert.equal(now(index).replace("import clubCoordination from './routes/club-coordination';\n",'').replace("app.route('/',        clubCoordination);\n",''),before(index),'Original Worker routing changed');
assert.equal(now(types).replace('  PKR_CLUB_COORDINATION_V1?: string;\n',''),before(types),'Existing Worker bindings changed');
const source=now(api),start=source.indexOf('  clubCoordination:{\n'),end=source.indexOf('  clubExtras:{',start);
assert(start>=0&&end>start,'Missing additive API client namespace');
const tail=source.lastIndexOf('\nexport type ClubMealChoice=');
assert(tail>end,'Missing appended coordination types');
assert.equal(source.slice(0,start)+source.slice(end,tail),before(api),'Original API transport or existing methods changed');
assert.equal(now(queries).replace("    connection.executescript((ROOT / 'migrations/20261229_club_coordination.sql').read_text(encoding='utf-8'))\n",''),before(queries),'Original SQL verification changed');
assert.equal(now(parity).replace("    # Disposable rehearsal only; hosted databases untouched.\n    for _ in range(2):\n        db.executescript((ROOT/'migrations/20261229_club_coordination.sql').read_text())\n",''),before(parity),'Original parity verification changed');
const route=now('worker/src/routes/club-coordination.ts');
assert(route.includes("env.PKR_ENV==='staging'&&env.PKR_CLUB_COORDINATION_V1==='1'"),'Coordination must fail closed outside staging');
assert(!/PKR_CLUB_COORDINATION_V1\s*=/.test(now('worker/wrangler.staging.toml')),'Do not activate optional schema from source');
assert(!/\b(?:INSERT(?: OR IGNORE)? INTO|UPDATE|DELETE FROM)\s+(?!pkr_club_(?:announcements|meal_choices)\b)[a-z_]+/i.test(route),'Unexpected mutation of existing tables');
const migration=now('worker/migrations/20261229_club_coordination.sql');
assert(!/\b(?:DROP|ALTER|DELETE|UPDATE|INSERT)\s+(?:TABLE|INTO|FROM)\b/i.test(migration),'Migration must be additive');
console.log('PASS original runtime boundary with exact additive club-coordination API scope; existing gameplay and transport unchanged');
