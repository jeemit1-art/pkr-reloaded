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

test('Home performance: 49 saved sessions in one versioned page, 51 in two; exact signed cents and no individual reads',async()=>{
 for(const count of [49,51]){
  const games=Array.from({length:count},(_,i)=>({...g,id:'saved-'+String(i).padStart(3,'0'),scheduled_at:now-count+i}));
  const details=games.map((game,i)=>{const net=i%3===0?-5000:i%3===1?0:10000;return {...game,players:[{...me,game_id:game.id,net,cashout:10000+net},{...other,game_id:game.id,net:-net,cashout:10000-net}]}});
  const leaders=[member,'other'].map(user_id=>{const rows=details.map(x=>x.players.find(p=>p.user_id===user_id));return {user_id,games_played:rows.length,games_won:rows.filter(p=>p.net>0).length,total_net:rows.reduce((s,p)=>s+p.net,0),source_game_players:rows.map(p=>({game_id:p.game_id,user_id}))}});
  const reads=[],version='a'.repeat(64),scope={roomId:room,memberId:member,role:'host'};
  const io={person:async()=>({id:member}),rooms:async()=>[{id:room,name:'A',role:'host'}],games:async()=>games,history:async()=>games,leaders:async()=>leaders,ledger:async()=>({games,transfers:[]}),members:async()=>({id:room,members:[]}),detail:async()=>{throw Error('Versioned transport must not fetch individual sessions')},reportPage:async(id,offset,v)=>{assert.equal(id,room);assert.equal(v,offset?version:null);reads.push(offset);return {event_id:room,version,total_games:count,offset,next_offset:offset+50<count?offset+50:null,games:details.slice(offset,offset+50)}}};
  const out=await d.readDashboardInsights(io,scope,()=>true,now);assert.deepEqual(reads,count===49?[0]:[0,50]);assert.equal(out.performance?.net,leaders[0].total_net);assert.equal(out.performance?.count,count);
  let detailReads=0;
  const mismatch={...io,detail:async()=>{detailReads++;return details[0]},reportPage:async(id,offset,v)=>({...await io.reportPage(id,offset,v),event_id:'wrong-club'})};
  assert.equal((await d.readDashboardInsights(mismatch,scope,()=>true,now)).performance,null);assert.equal(detailReads,0,'Invalid versioned data must not silently fall back');
  const badTotals={...io,leaders:async()=>[{...leaders[0],total_net:leaders[0].total_net+1},leaders[1]]};assert.equal((await d.readDashboardInsights(badTotals,scope,()=>true,now)).performance,null);
  const legacy={...io,reportPage:undefined,detail:async id=>details.find(x=>x.id===id)};assert.deepEqual((await d.readDashboardInsights(legacy,scope,()=>true,now)).performance,out.performance);
 }
});
test('Dashboard loading, slow, failed, review and verified-empty are mutually exclusive',()=>{
 assert.equal(d.dashboardPerformanceView(null,true,false,false).state,'loading');
 assert.equal(d.dashboardPerformanceView(null,true,true,false).state,'slow');
 assert.equal(d.dashboardPerformanceView(null,false,false,true).state,'failed');
 assert.equal(d.dashboardPerformanceView(null,false,false,false).state,'review');
 assert.equal(d.dashboardPerformanceView({net:0,count:0,latest:null,period:'All time'},false,false,false).state,'empty');
 assert.equal(d.dashboardPerformanceView({net:0,count:1,latest:null,period:'All time'},false,false,false).state,'ready');
 for(const slow of [false,true])assert(!d.dashboardPerformanceView(null,true,slow,false).message.includes('unavailable'));
});
test('Hung dashboard request exits within budget, aborts work and rejects a cancelled generation',async()=>{
 const cancel=new AbortController();let signal;
 await assert.rejects(d.readDashboardWithDeadline(s=>{signal=s;return new Promise(()=>{})},cancel.signal,15),/too long/);
 assert(signal.aborted);
 const next=new AbortController();let finish;
 const pending=d.readDashboardWithDeadline(()=>new Promise(ok=>{finish=ok}),next.signal,1000);
 await Promise.resolve();next.abort();await assert.rejects(pending,/cancelled/);finish('stale');
 const current=new AbortController();assert.equal(await d.readDashboardWithDeadline(async()=>123,current.signal,1000),123);
});
