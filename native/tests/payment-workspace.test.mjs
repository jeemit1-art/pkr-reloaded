import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialFilters,nativePaymentCoverage,nativePaymentSummary,nativePaymentRows,nativePlayerBalances,validDates,eligibleCorrection,samePayment,exactProfileTransfer} from '../src/payment-workspace.ts';
const game={id:'g',event_id:'club',status:'settled',scheduled_at:Date.parse('2026-11-26T14:00:00Z')/1000,results_token:'saved'};
const row=(id,from,to,status,amount=2500)=>({game,transfer:{id,game_id:game.id,from,to,from_name:'Example',to_name:'Example',status,amount}});
const rows=[row('out','a','b','owed'),row('in','b','a','payer_claimed'),row('paid','b','a','paid'),row('legacy','a','b','legacy'),row('unrelated','c','b','owed')];
test('canonical sections and immutable identity',()=>{
 const ids=(section,scope='mine',patch={})=>nativePaymentRows(rows,'a',scope,section,{...initialFilters(section),...patch}).map(r=>r.transfer.id);
 assert.deepEqual(ids('outstanding'),['out']);assert.deepEqual(ids('confirmations'),['in']);assert.deepEqual(ids('history'),['paid']);
 assert.deepEqual(ids('history','mine',{status:'all'}),['in','legacy','out','paid']);
 assert.deepEqual(ids('reconciliation'),[]);assert.deepEqual(ids('reconciliation','club',{playerId:'c'}),['unrelated']);
 assert.deepEqual(ids('outstanding','mine',{from:'2026-11-27',to:'2026-11-27'}),['out']);
 assert.equal(validDates('2026-02-30',''),false);assert.equal(validDates('2026-11-28','2026-11-27'),false);
});
test('balances use original open records; historical records cannot be corrected',()=>{
 const a=nativePlayerBalances(rows).find(x=>x.id==='a');assert.equal(a.payable,2500);assert.equal(a.receivable,0);assert.equal(a.awaiting,2500);
 assert.equal(eligibleCorrection(rows[0]),true);assert.equal(eligibleCorrection(rows[3]),false);
 assert(samePayment(rows[0],rows[0]));assert(!samePayment(rows[0],{...rows[0],transfer:{...rows[0].transfer,amount:1}}));
});

test('selected game summary, missing and historical evidence, and no-transfer games',()=>{
 const other={...game,id:'other'},empty={...game,id:'empty'},historical={...game,id:'old',historical_import:true};
 const otherRow={game:other,transfer:{...row('other-t','a','b','owed',9000).transfer,game_id:other.id}};
 const fixture=[...rows.filter(r=>r.transfer.status!=='legacy'),otherRow],games=[game,other,empty,historical];
 const mine=nativePaymentSummary(fixture,games,'club','g','a');
 assert.equal(mine.partial,false);assert.equal(mine.projection.payable,2500);assert.equal(mine.projection.confirmation,2500);assert.equal(mine.projection.paid,2500);assert.equal(mine.rows.length,3);
 const club=nativePaymentSummary(fixture,games,'club','g');assert.equal(club.projection.due,5000);assert.equal(club.projection.open,7500);
 assert.deepEqual(nativePaymentSummary(fixture,games,'club','empty','a').projection.open,0);
 assert.equal(nativePaymentSummary(fixture,games,'club','empty','a').partial,false);
 for(const id of ['foreign','old']){const result=nativePaymentSummary(fixture,games,'club',id,'a');assert.equal(result.partial,true);assert.equal(result.rows.length,0);}
 assert.equal(nativePaymentSummary(fixture,[...games,{...game,event_id:'another'}],'club','g','a').projection,null);
 assert.equal(nativePaymentSummary(fixture,games,'club','','a').partial,true);
 assert.equal(nativePaymentSummary(fixture,[game,other,empty],'club','','a').projection.payable,11500);
});
test('confirmation direction filters the verified payer and recipient independently',()=>{
 const inbound=row('inbound','b','a','payer_claimed'),outbound=row('outbound','a','b','payer_claimed');
 const f=initialFilters('confirmations');
 assert.deepEqual(nativePaymentRows([inbound,outbound],'a','mine','confirmations',{...f,direction:'pay'}).map(r=>r.transfer.id),['outbound']);
 assert.deepEqual(nativePaymentRows([inbound,outbound],'a','mine','confirmations',{...f,direction:'receive'}).map(r=>r.transfer.id),['inbound']);
});

test('profile coverage requires the same authorised selected game in all saved sources',()=>{
 const other={...game,id:'other'},empty={...game,id:'empty'},old={...game,id:'old',historical_import:true};
 const all=[game,other,empty,old],history=[...all],ledger=[...all];
 assert.equal(nativePaymentCoverage(all,history,ledger,'club','g'),true);
 assert.equal(nativePaymentCoverage(all,history,ledger,'club','empty'),true);
 assert.equal(nativePaymentCoverage(all,history,ledger,'club','missing'),false);
 assert.equal(nativePaymentCoverage(all,history,ledger,'club','old'),false);
 assert.equal(nativePaymentCoverage(all,history,ledger,'club'),false);
 assert.equal(nativePaymentCoverage([game,other],[game,other],[game,other],'club'),true);
 assert.equal(nativePaymentCoverage(all,history,[game,empty],'club','g'),true);
 assert.equal(nativePaymentCoverage(all,history,[game,empty],'club','other'),false);
 assert.equal(nativePaymentCoverage(all,history,[{...game,scheduled_at:game.scheduled_at+1}],'club','g'),false);
 assert.equal(nativePaymentCoverage(all,[...history,game],ledger,'club','g'),false);
 assert.equal(nativePaymentCoverage(all,[{...game,event_id:'foreign'}],ledger,'club','g'),false);
 assert.equal(nativePaymentCoverage([game],[{...game,payment_history:'unverified'}],[game],'club','g'),false);
});

test('profile transfer drilldown verifies exact game, transfer and player',()=>{
 assert.equal(exactProfileTransfer(rows,'club','g','out','a'),rows[0].transfer);
 assert.equal(exactProfileTransfer(rows,'club','g','unrelated','a'),null);
 assert.equal(exactProfileTransfer(rows,'club','other','out','a'),null);
 assert.equal(exactProfileTransfer(rows,'other','g','out','a'),null);
 assert.equal(exactProfileTransfer([...rows,rows[0]],'club','g','out','a'),null);
 assert.equal(exactProfileTransfer(rows,'club','g','missing','a'),null);
 assert.equal(exactProfileTransfer([{...rows[0],game:{...game,historical_import:true}}],'club','g','out','a'),null);
});
