// Dedicated reviewed pre-game creation candidate only. Preserve all earlier
// protected runtime paths other than the explicitly scoped additive API.
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const base='09baf4352aa76ddb6bd0ab388ac7ab5e5026d5b8',git=args=>execFileSync('git',args,{encoding:'utf8'});
const allowed=['frontend/src/lib/api.ts','worker/src/routes/games.ts','worker/src/routes/game-create-repeat.test.ts','worker/src/tournament-creation.ts'];
const changed=git(['diff','--name-only',base,'HEAD','--','frontend','worker']).trim().split('\n').filter(Boolean);
assert.deepEqual(changed.sort(),allowed.sort(),'Unexpected gameplay or API path change');
const before=git(['show',base+':worker/src/routes/games.ts']),after=fs.readFileSync('worker/src/routes/games.ts','utf8');
const start="games.post('/events/:eventId/games',",end="/* ── Get single game (with players + rsvps) ── */";
assert.equal(after.slice(after.indexOf(end)),before.slice(before.indexOf(end)),'Existing gameplay and settlement routes changed');
assert.equal(after.slice(0,after.indexOf('// Only the pre-game creation path')).replace("import {tournamentCreation} from '../tournament-creation';\n",''),before.slice(0,before.indexOf(start)),'Existing game routes changed outside creation');
const api='frontend/src/lib/api.ts',source=fs.readFileSync(api,'utf8');
assert.equal(source.replace("    tournamentCreateCapabilities:(id:string)=>req<{event_id:string;version:number;atomic_configuration:boolean}>('/events/'+encodeURIComponent(id)+'/tournament-create-capabilities',{cache:'no-store'}),\n",''),git(['show',base+':'+api]),'Existing web API changed');
assert(after.includes("env.PKR_ENV==='staging'&&env.PKR_TOURNAMENT_LATE_POLICY_V1==='1'"),'New full setup must remain staging-only');
assert.equal(fs.readFileSync('native/src/tournament-create.ts','utf8'),fs.readFileSync('frontend-clean/app/tournament-create.ts','utf8'));
console.log('PASS pre-game-only tournament creation, original live routes and API unchanged');
