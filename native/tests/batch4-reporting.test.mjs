import {test} from 'node:test';import assert from 'node:assert/strict';import * as web from '../../frontend/src/lib/batch4-reporting.ts';import * as native from '../src/batch4-reporting.ts';
for(const [platform,m] of [['web',web],['native',native]]){
 const local=(s)=>Date.parse(s+'+10:00')/1000;
 test(platform+' report periods preserve Brisbane timestamps and inclusive end dates',()=>{
 const now=local('2026-07-15T12:00:00');const range={from:'2026-07-01',to:'2026-07-03'};
 assert.equal(m.withinReportPeriod(local('2026-07-03T23:59:59'),'Custom',now,range),true);
 assert.equal(m.withinReportPeriod(local('2026-07-04T00:00:00'),'Custom',now,range),false);
 assert.equal(m.reportWindow('Custom',now,{from:'2026-02-30',to:'2026-03-01'}),null);
 assert.equal(m.reportWindow('Custom',now,{from:'2026-07-03',to:'2026-07-01'}),null);
 assert.equal(m.withinReportPeriod(local('2026-06-30T23:59:59'),'Financial year',now),false);
 assert.equal(m.withinReportPeriod(local('2027-06-30T23:59:59'),'Financial year',now),true);
 assert.equal(m.withinReportPeriod(local('2026-10-01T00:00:00'),'Quarter',now),false);
 assert.equal(m.reportDate(local('2026-10-04T00:00:00')),'2026-10-04');
 });
 test(platform+' signed stats and ties',()=>{const n=m.netStatistics([3000,-1000,0]);assert.deepEqual(n,{total:2000,count:3,wins:1,losses:1,draws:1,average:667,winRate:100/3,best:3000,worst:-1000});assert.equal(m.netStatistics([]).average,null);assert.equal(m.netStatistics([Number.MAX_SAFE_INTEGER,1]),null);assert.equal(m.tiedRank([{net:20},{net:20},{net:10}],1,r=>r.net),1);assert.equal(m.tiedRank([{net:20},{net:20},{net:10}],2,r=>r.net),3);});
 test(platform+' directory values missing last, no ambiguous identity ranking',()=>{const a=[{id:'c',name:'C'},{id:'a',name:'A'},{id:'b',name:'B'}],ls=[{user_id:'a',games_played:1,total_net:20},{user_id:'b',games_played:2,total_net:10}];assert.deepEqual(m.orderedDirectory(a,ls,'games').map(x=>x.id),['b','a','c']);assert.equal(m.directoryEvidence([...ls,ls[0]],'a'),null);});
 test(platform+' export signed cents, blank unknown values and inert text',()=>{const row={id:'g1',date:local('2026-07-03T23:00:00'),venue:'=SUM(1,2)',net:-1234,buyin:null,cashout:0,historical:true};const csv=m.personalResultsCsv([row]);assert.ok(csv.includes('"\'=SUM(1,2)",-12.34,,0.00,Historical import'));assert.throws(()=>m.personalResultsCsv([row,row]));});
}
