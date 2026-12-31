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
const d=load(resolve(dirname(fileURLToPath(import.meta.url)),'../src/lib/dashboard-insights.ts'));
const now=1798675200,room='a',member='me';
const g={id:'g',event_id:room,status:'settled',scheduled_at:now-600,player_count:2};
const other={game_id:'g',user_id:'other',net:-10000,buy_in_total:10000,cashout:0};
const me={game_id:'g',user_id:member,net:10000,buy_in_total:10000,cashout:20000};
const leader=(p)=>({user_id:p.user_id,games_played:1,games_won:p.net>0?1:0,total_net:p.net,source_game_players:[{game_id:p.game_id,user_id:p.user_id}]});
test('D08 signed private results, empty, loss, break-even and incomplete evidence',()=>{
 for(const net of [10000,-5000,0]){const p={...me,net,cashout:10000+net};const q={...other,net:-net,cashout:10000-net};const detail={...g,players:[p,q]};assert.deepEqual(d.verifiedPersonalPerformance(room,member,[g],[g],[leader(p),leader(q)],[detail]),{net,count:1,latest:{gameId:'g',net,scheduled_at:g.scheduled_at},period:'All time'});}
 assert.equal(d.verifiedPersonalPerformance(room,member,[g],[g],[leader(me),leader(other)],[]),null);
 assert.equal(d.verifiedPersonalPerformance(room,member,[g],[g],[leader(me)],[{...g,players:[me,other]}]),null);
 assert.equal(d.verifiedPersonalPerformance(room,member,[g],[g],[leader(me),leader(other)],[{...g,event_id:'b',players:[me,other]}]),null);
 assert.deepEqual(d.verifiedPersonalPerformance(room,member,[],[],[],[]),{net:0,count:0,latest:null,period:'All time'});
});
const tr={id:'t',game_id:'g',from:member,to:'other',amount:9000,status:'paid',created_at:now-500,paid_at:now-100};
test('D09 chronological saved activity, duplicate suppression and private payments',()=>{
 const r=d.recentActivity(room,member,[g],{games:[g],transfers:[tr,tr,{...tr,id:'secret',from:'x',to:'y'}]},[{id:member,role:'member',joined_at:now-900}],now);
 assert.deepEqual(r.rows.map(x=>x.id),['transfer:t:paid','transfer:t:created','game:g','membership:me']);
 assert.ok(!r.rows.some(x=>x.id.includes('secret')));
 assert.equal(d.recentActivity(room,member,[g],{games:[g],transfers:[{...tr,paid_at:null}]},null,now).partial,true);
});
test('D12 distinct balances and incomplete ledger rejection',()=>{
 assert.deepEqual(d.personalBalance({games:[g],transfers:[{...tr,status:'owed'}]},room,member,[g],[g]),{payable:9000,receivable:0,confirmation:0});
 assert.throws(()=>d.personalBalance({games:[g],transfers:[tr,tr]},room,member,[g],[g]));
 assert.throws(()=>d.personalBalance({games:[g],transfers:[{...tr,game_id:'wrong'}]},room,member,[g],[g]));
 assert.equal(d.personalBalance({games:[{...g,historical_import:true}],transfers:[]},room,member,[g],[g]),null);
});
test('D10 D13 scope, demotion, revoked clubs and safe removed-record destination',async()=>{
 let rooms=[{id:'a',name:'Same',role:'host'},{id:'b',name:'Same',role:'member'},{id:'c',name:'Closed',role:'host',status:'ended'}];
 const io={person:async()=>({id:member}),rooms:async()=>rooms,games:async()=>[]};
 const scope={roomId:room,memberId:member,role:'host'};
 assert.deepEqual(d.approvedClubs(rooms).map(r=>r.id),['a','b']);
 assert.notEqual(d.clubLabel(rooms[0],rooms),d.clubLabel(rooms[1],rooms));
 assert.deepEqual(await d.activityDestination(io,scope,{roomId:room,kind:'game',gameId:'removed'}),{kind:'games'});
 await assert.rejects(d.activityDestination(io,scope,{roomId:'b',kind:'payment'}));
 rooms=[{...rooms[0],role:'member'},rooms[1]];await assert.rejects(d.verifyDashboardScope(io,scope));
});
test('D15 central counts handle zero, one, many, unknown and invalid',()=>{
 for(const label of ['player','request','game','seat','session','pending task']){
 assert.equal(d.countLabel(0,label),'0 '+label+'s');assert.equal(d.countLabel(1,label),'1 '+label);assert.equal(d.countLabel(2,label),'2 '+label+'s');assert.match(d.countLabel(null,label),/unavailable$/);assert.match(d.countLabel(-1,label),/unavailable$/);}
});
