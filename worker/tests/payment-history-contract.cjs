'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.join(__dirname,'../..');
const web=fs.readFileSync(path.join(root,'frontend/src/lib/payment-history-contract.ts'),'utf8'),native=fs.readFileSync(path.join(root,'native/src/payment-history-contract.ts'),'utf8');
assert.equal(web,native,'web/native history contract differs');
const moduleObject={exports:{}};new Function('module','exports',ts.transpileModule(web,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(moduleObject,moduleObject.exports);
const {verifyPaymentHistory,historyActor,historyAction,validCorrectionReason}=moduleObject.exports;
const scope={roomId:'room',gameId:'game',transferId:'transfer',memberId:'member'},e={id:'e1',action:'sent',previous_status:'owed',new_status:'payer_claimed',created_at:1700000000,actor_id:'member',actor_name:'Test Payer',actor_role:'member',actor_capacity:'payer',reason:null};
const page={event_id:'room',game_id:'game',transfer_id:'transfer',viewer_id:'member',current_status:'payer_claimed',metadata_enabled:true,history_may_be_incomplete:true,missing_details:false,events:[e],next_cursor:null};
test('PAY07: exact scope and event order are required',()=>{assert.equal(verifyPaymentHistory(page,scope),page);for(const key of ['event_id','game_id','transfer_id','viewer_id'])assert.throws(()=>verifyPaymentHistory({...page,[key]:'other'},scope));assert.throws(()=>verifyPaymentHistory({...page,events:[e,e]},scope));assert.throws(()=>verifyPaymentHistory({...page,events:[e,{...e,id:'e2',created_at:1}]},scope));});
test('PAY07/PAY09: source role and capacity labels; unidentified history remains unidentified',()=>{assert.equal(historyActor(e),'Test Payer · Member · Payer claim');assert.equal(historyActor({...e,actor_id:null,actor_name:null,actor_role:null,actor_capacity:null}),'Unidentified historical actor · Role not recorded · Action capacity not recorded');assert.equal(historyAction('host_override'),'Administrative correction');});
test('PAY08: only a nonblank reason up to 500 characters enables a reviewed correction',()=>{for(const v of [null,undefined,0,'','   ','a'.repeat(501)])assert.equal(validCorrectionReason(v),false);assert.equal(validCorrectionReason(' Verified actual payment '),true);});

const {mergePaymentHistoryPages}=moduleObject.exports;
const rev='a'.repeat(64),versioned={...page,history_revision:rev,next_cursor:'1700000000:1'};
const second={...page,history_revision:rev,events:[{...e,id:'e2',created_at:e.created_at+1}],next_cursor:null};
test('PAY07: a second page must have the same saved revision, exact scope and chronological boundary',()=>{
 const merged=mergePaymentHistoryPages(versioned,second);assert.equal(merged.events.length,2);assert.equal(merged.next_cursor,null);
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,history_revision:'b'.repeat(64)}));
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,viewer_id:'other'}));
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,events:[{...second.events[0],created_at:e.created_at-1}]}));
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,events:[e]}));
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,events:[]}));
 assert.throws(()=>mergePaymentHistoryPages({...versioned,history_revision:undefined},second));
 assert.throws(()=>mergePaymentHistoryPages(versioned,{...second,history_revision:undefined}));
});
test('PAY07: older responses can display their first page but cannot append unversioned history',()=>{
 assert.equal(verifyPaymentHistory(page,scope),page);
 assert.equal(verifyPaymentHistory({...page,history_revision:rev},scope).history_revision,rev);
 assert.throws(()=>verifyPaymentHistory({...page,history_revision:'invalid'},scope));
 assert.throws(()=>mergePaymentHistoryPages({...page,next_cursor:'1700000000:1'},second));
});
