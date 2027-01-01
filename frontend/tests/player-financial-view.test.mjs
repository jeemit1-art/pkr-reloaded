import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
const cache=new Map();
function load(file){
 if(cache.has(file))return cache.get(file).exports;
 const m={exports:{}};cache.set(file,m);
 const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)(name=>{assert.ok(name.startsWith('.'));return load(resolve(dirname(file),name.endsWith('.ts')?name:name+'.ts'))},m,m.exports);
 return m.exports;
}
const d=load(resolve(dirname(fileURLToPath(import.meta.url)),'../src/lib/player-financial-view.ts'));
const now=1798675200,room='club',a='player-a',b='player-b';
const active={id:'i',event_id:room,state:'active',expires_at:now+100,accepted:0,max_uses:1};
test('PL01 active invitation count excludes expired, revoked and used links',()=>{
 const row=(id,patch)=>({...active,id,...patch});
 const items=[active,row('expired',{expires_at:now}),row('revoked',{state:'revoked'}),row('used',{accepted:1}),row('closed',{state:'closed'})];
 assert.equal(d.activeIssuedInvitations({event_id:room,items},room,now),1);
 assert.equal(d.activeIssuedInvitations({event_id:room,items:[]},room,now),0);
 assert.equal(d.activeIssuedInvitations({event_id:room,items:[active,active]},room,now),null);
 assert.equal(d.activeIssuedInvitations({event_id:room,items:[{...active,event_id:'other'}]},room,now),null);
 const inbox={viewer_id:a,complete:true,items:[{id:'1',event_id:room,status:'not_requested',expires_at:now+1,revoked_at:null,link_state:'active'},{id:'2',event_id:room,status:'pending',expires_at:now+1,revoked_at:null,link_state:'active'},{id:'3',event_id:'other',status:'not_requested',expires_at:now+1,revoked_at:null,link_state:'active'}]};
 assert.equal(d.activeReceivedInvitations(inbox,room,a,now),1);
 assert.equal(d.activeReceivedInvitations(inbox,room,b,now),null);
});
test('PL04 authorised exact-account balances; unrelated members blocked',()=>{
 const club=role=>[{id:room,status:'active',role}];
 assert.equal(d.verifiedPlayerAccess(a,room,a,{id:a},club('member')),'member');
 assert.equal(d.verifiedPlayerAccess(a,room,b,{id:a},club('cohost')),'cohost');
 assert.throws(()=>d.verifiedPlayerAccess(a,room,b,{id:a},club('member')));
 assert.throws(()=>d.verifiedPlayerAccess(a,room,a,{id:b},club('host')));
 const rows=[{id:'1',game_id:'g',from:b,to:a,amount:10000,status:'owed'},{id:'2',game_id:'g',from:a,to:b,amount:2000,status:'not_received'},{id:'3',game_id:'h',from:b,to:a,amount:5000,status:'payer_claimed'}];
 const pa=d.playerSettlementProjection(rows,a,true),pb=d.playerSettlementProjection(rows,b,true);
 assert.equal(pa.receivable,10000);assert.equal(pa.payable,2000);assert.equal(pa.disputed,2000);assert.equal(pa.confirmation,5000);
 assert.equal(pb.payable,10000);assert.equal(pb.receivable,2000);assert.equal(pb.confirmation,5000);
 assert.equal(d.playerSettlementProjection(rows,a,false),null);assert.equal(d.playerSettlementProjection([...rows,rows[0]],a,true),null);
});
test('PL07 R08 game-scoped transfer evidence and confirmation do not rewrite saved net',()=>{
 const game={id:'g',net:10000};
 const tr={id:'t',game_id:game.id,from:b,to:a,amount:10000,status:'owed'};
 const other={...tr,id:'other',game_id:'h',amount:900};
 assert.equal(d.playerSettlementProjection([tr,other],a,true,'g').receivable,10000);
 const sent={...tr,status:'payer_claimed'};
 assert.equal(d.playerSettlementProjection([sent,other],a,true,'g').confirmation,10000);
 assert.equal(d.playerSettlementProjection([{...tr,status:'paid'},other],a,true,'g').receivable,0);
 assert.equal(game.net,10000);assert.equal(tr.id,'t');assert.equal(tr.amount,10000);
});
