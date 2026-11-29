import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCents,parseCount,scheduleInput,verifyLive,canEdit,reviewedPlayer,buyinBody,cashoutBody,totals,auditChanges} from '../src/host-records.ts';
const player=(id,seat,extra={})=>({game_id:'g',user_id:id,display_name:id,seat_number:seat,buy_ins:1,buy_in_total:5000,cashout:6000,net:null,revision:4,...extra});
const game=(players=[player('p1',1),player('p2',2,{cashout:4000})],extra={})=>({id:'g',event_id:'room',scheduled_at:1700000000,location:'Fixture',seats:9,status:'active',format:'cash',results_token:null,players,...extra});
test('dollar input is exact integer cents and rejects invalid forms',()=>{
 for(const [v,n] of [['10',1000],['0.01',1],['0.1',10],['123.45',12345],['0',0]])assert.equal(parseCents(v),n);
 for(const v of ['','-1','1.999','1e2','NaN','Infinity','1,000','2.'])assert.throws(()=>parseCents(v));
 assert.throws(()=>parseCount('1.5'));assert.throws(()=>parseCount('16',2,15));
});
test('Brisbane schedule validates actual calendar and explicit future date',()=>{
 const value=scheduleInput('2027-02-28','19:00',' Venue ','Notes','9','cash','',Date.parse('2026-11-29T00:00:00Z'));
 assert.equal(value.scheduled_at,Date.parse('2027-02-28T19:00:00+10:00')/1000);
 assert.equal(value.location,'Venue');assert.equal(value.repeat,'none');
 for(const d of ['2027-02-30','2027-13-01','2025-01-01'])assert.throws(()=>scheduleInput(d,'19:00','','','9','cash','',Date.parse('2026-11-29T00:00:00Z')));
});
test('scope, duplicate seats and identity, malformed money and closed games',()=>{
 assert.equal(verifyLive(game(),'room','g').players.length,2);
 assert.throws(()=>verifyLive(game(),'other','g'));
 assert.throws(()=>verifyLive(game([player('a',1),player('b',1)]),'room','g'));
 assert.throws(()=>verifyLive(game([player('a',1),player('a',2)]),'room','g'));
 assert.throws(()=>verifyLive(game([player('a',1,{cashout:-10})]),'room','g'));
 for(const status of ['scheduled','settled','cancelled'])assert.equal(canEdit(game(undefined,{status})),false);
 assert.equal(canEdit(game(undefined,{format:'tournament'})),false);
 assert.equal(canEdit(game(undefined,{historical_import:true})),false);
});
test('writes carry exact original values and revision and reject stale record',()=>{
 const p=player('p1',1),g=game();
 assert.equal(reviewedPlayer(g,p).user_id,'p1');
 assert.deepEqual(buyinBody(p,'2','100.01'),{count:2,total:10001,expected_count:1,expected_total:5000,expected_revision:4});
 assert.deepEqual(cashoutBody(p,'90.00'),{cashout:9000,expected_cashout:6000,expected_revision:4});
 assert.deepEqual(cashoutBody(p,'',true),{cashout:null,expected_cashout:6000,expected_revision:4});
 assert.throws(()=>buyinBody(p,'0','50'));
 assert.throws(()=>buyinBody({...p,buy_in_total:null},'1','50'));
 assert.throws(()=>reviewedPlayer(game([player('p1',1,{revision:5}),player('p2',2)]),p),/changed/);
 assert.throws(()=>reviewedPlayer(game([player('p1',1,{cashout:7000}),player('p2',2)]),p),/changed/);
});
test('unrecorded cash-outs and unknown buy-ins cannot produce balanced result',()=>{
 assert.equal(totals(game()).balanced,true);
 const t=totals(game([player('p1',1,{cashout:null}),player('p2',2,{cashout:10000})]));
 assert.equal(t.difference,0);assert.equal(t.balanced,false);assert.equal(t.missingOut,1);
 assert.equal(totals(game([player('p1',1,{buy_in_total:null}),player('p2',2)])).balanced,false);
 assert.equal(totals(game([player('p1',1),player('p2',2,{cashout:0})])).balanced,false);
});
test('actor history exposes known before and after fields without inventing others',()=>{
 const r={old_json:JSON.stringify({buy_in_total:5000,whatsapp:'never show'}),new_json:JSON.stringify({buy_in_total:7500,whatsapp:'private'})};
 assert.deepEqual(auditChanges(r),[{label:'Recorded in',before:5000,after:7500,money:true}]);
});
