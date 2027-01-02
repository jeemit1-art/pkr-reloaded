import test from 'node:test';import assert from 'node:assert/strict';
import {checkWorkspaceRelease,pendingLocalActions,refreshAppSafely,trackUpdateDrafts} from '../../frontend/src/lib/batch5-update-safety.ts';
const current='a'.repeat(40),latest='b'.repeat(40);
const proof=profile=>({schema:1,commit:latest,environment:profile,entry:profile==='staging'?'/pkr-review/index.html':'/pkr-app/index.html',api_origin:profile==='staging'?'https://api-staging.mypkr.app':'https://pkr-reloaded-worker.jeemit1.workers.dev',runtime:'actual-clean-workspace',sharedOrigin:true,gameplay:'existing',serviceWorkerMigration:false,billing:false,defaultDashboard:true});
test('hosted version comparison uses only the exact environment public release proof',async()=>{
 for(const [profile,path] of [['staging','/pkr-review/review-proof.json'],['production','/pkr-app/workspace-proof.json'],['production-rehearsal','/pkr-app/review-proof.json']]){
  const fetcher=async(url,opts)=>{assert.equal(url,path);assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');return new Response(JSON.stringify(proof(profile)),{headers:{'content-type':'application/json'}})};
  assert.deepEqual(await checkWorkspaceRelease(profile,current,fetcher),{current,latest,available:true});
  assert.equal((await checkWorkspaceRelease(profile,latest,fetcher)).available,false);
  for(const invalid of [{environment:'other'},{commit:'wrong'},{api_origin:'https://example.invalid'},{serviceWorkerMigration:true},{gameplay:'new'}])await assert.rejects(checkWorkspaceRelease(profile,current,async()=>new Response(JSON.stringify({...proof(profile),...invalid}),{headers:{'content-type':'application/json'}})));
 }
});
test('edited controls and opened dialogs block refresh until the screen is closed; no value is read',()=>{
 const handlers=new Map(),fields=[],dialogs=[];
 const doc={addEventListener:(k,f)=>handlers.set(k,f),removeEventListener:k=>handlers.delete(k),querySelectorAll:q=>q.startsWith('dialog')?dialogs:fields};
 const guard=trackUpdateDrafts(doc);assert.equal(guard.blocked(),false);
 const field={matches:q=>!q.includes('readonly'),get value(){throw Error('Private input value must never be read')}};
 fields.push(field);handlers.get('input')({target:field});assert.equal(guard.blocked(),true);
 fields.pop();assert.equal(guard.blocked(),false);dialogs.push({getClientRects:()=>[{}]});assert.equal(guard.blocked(),true);dialogs.pop();guard.dispose();assert.equal(handlers.size,0);
});
test('refresh never discards pending storage, live state, conflict or a retained draft',()=>{
 let reloads=0,confirms=0;
 const base={pathname:'/pkr-app/index.html',online:true,hasPendingActions:()=>false,hasUnsavedDraft:()=>false,confirm:()=>{confirms++;return true},reload:()=>{reloads++}};
 for(const path of ['/games/g/play','/games/g/tv','/games/live/g','/instant'])assert.equal(refreshAppSafely({...base,pathname:path}),'live-game');
 assert.equal(refreshAppSafely({...base,hasPendingActions:()=>pendingLocalActions({length:1,key:()=> 'pkr_pending_v2_other',getItem:()=> '[{}]'})}),'pending-actions');
 assert.equal(refreshAppSafely({...base,hasUnsavedDraft:()=>true}),'unsaved-draft');
 assert.equal(refreshAppSafely({...base,hasPendingActions:()=>{throw Error('unavailable')}}),'unverified');
 assert.equal(reloads,0);assert.equal(confirms,0);assert.equal(refreshAppSafely(base),'refreshed');assert.equal(reloads,1);
});
