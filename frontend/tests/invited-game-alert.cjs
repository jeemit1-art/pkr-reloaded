'use strict';
// Local fixture regression: execute the actual shared saved-alert resolver.
// No real users, database, notification delivery or financial operations.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require('typescript'),assert=require('node:assert/strict'),{test}=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../src/lib/invited-game-alert.ts'),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
assert.equal(code.diagnostics.length,0);
const exportsObject={};vm.runInNewContext(code.outputText,{exports:exportsObject});
const {invitedGameAlertPath,verifySavedInvitedGameAlert}=exportsObject;
const target='/invited-games/game-A',kind='waitlist_offer';
test('N02: accepts only the intended private waitlist route',()=>{assert.equal(invitedGameAlertPath(target,kind),target);assert.equal(invitedGameAlertPath(target,kind,'game-A'),target);for(const p of ['https://mypkr.app'+target,'//evil.test'+target,target+'?room=other',target+'#x',target+'/play','/invited-games/%2e%2e','/invited-games/a%2fb','/invited-games/../game-A','/invited-games/'])assert.equal(invitedGameAlertPath(p,kind),null);assert.equal(invitedGameAlertPath(target,'game_scheduled'),null);assert.equal(invitedGameAlertPath(target,kind,'other-game'),null)});
test('N02: saved alert resolves through the exact authorised game API',async()=>{let calls=0;const path=await verifySavedInvitedGameAlert(target,kind,'club-A',async id=>{calls++;assert.equal(id,'game-A');return {game:{id,event_id:'club-A'},club_access:true}});assert.equal(path,target);assert.equal(calls,1)});
test('N02: revoked or expired unclaimed access, wrong club and mismatched ID fail closed',async()=>{const readbacks=[()=>Promise.reject(Error('Revoked: private synthetic record')),()=>Promise.reject(Error('Expired invitation')),async()=>({game:{id:'game-A',event_id:'club-B'},club_access:true}),async()=>({game:{id:'other',event_id:'club-A'},club_access:true}),async()=>({game:{id:'game-A',event_id:'club-A'},club_access:false})];for(const read of readbacks)await assert.rejects(verifySavedInvitedGameAlert(target,kind,'club-A',read),e=>e.message==='This invited game is no longer available for this club. Refresh your alerts or contact the host.');let calls=0;await assert.rejects(verifySavedInvitedGameAlert(target+'?token=bad',kind,'club-A',async()=>{calls++;throw Error()}),/no longer available/);assert.equal(calls,0)});
