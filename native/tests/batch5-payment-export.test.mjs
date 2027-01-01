import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPaymentExport,paymentExportCsv} from '../src/batch5-payment-export.ts';
import {initialFilters} from '../src/payment-workspace.ts';
const g={id:'game',event_id:'club',scheduled_at:1798800000,status:'settled',results_token:'PRIVATE-TOKEN',location:'Venue',seats:8};
const t={id:'transfer',game_id:'game',from:'a',to:'b',from_name:'=Formula',to_name:'B, "two"',amount:12501,status:'owed',paid_at:null,payment_revision:'r1'};
const unrelated={...t,id:'other',from:'b',to:'c'};
const ledger={games:[g],transfers:[t,unrelated]},roster={id:'club',members:[{id:'a',role:'host'}]};
const mine={roomId:'club',viewer:'a',scope:'mine',gameId:'',section:'outstanding',filters:initialFilters('outstanding')},club={...mine,scope:'club'};
const row={game:g,transfer:t},other={game:g,transfer:unrelated};
test('personal export never includes another member’s transfer and preserves exact AUD and escaped names',()=>{
 const r=reviewPaymentExport(mine,[row],ledger,[g]);assert.equal(r.partial,false);assert.equal(r.rows.length,1);
 const csv=paymentExportCsv(mine,r,'2027-01-01T00:00:00Z');assert.match(csv,/125\.01/);assert.match(csv,/"'=Formula"/);assert.match(csv,/"B, ""two"""/);assert.match(csv,/"Pay"/);assert(!csv.includes('PRIVATE-TOKEN'));assert(!csv.includes('"other"'));assert(!csv.includes('r1'));
});
test('club export requires a verified manager, refuses stale amount, status, revision and additional matching records',()=>{
 const expected=[other,row];assert.throws(()=>reviewPaymentExport(club,expected,ledger,[g]));assert.throws(()=>reviewPaymentExport(club,expected,ledger,[g],{...roster,members:[{id:'a',role:'member'}]}));
 const r=reviewPaymentExport(club,expected,ledger,[g],roster);assert.equal(r.rows.length,2);
 assert.throws(()=>reviewPaymentExport(club,[row],ledger,[g],roster));
 for(const changed of [{...t,amount:12502},{...t,status:'paid',paid_at:1798801000},{...t,payment_revision:'r2'}])assert.throws(()=>reviewPaymentExport(mine,[row],{...ledger,transfers:[changed,unrelated]},[g]));
 assert.throws(()=>reviewPaymentExport(mine,[row],{...ledger,games:[{...g,event_id:'foreign'}]},[g]));
});
test('missing and imported historical evidence is explicitly incomplete and never inferred as zero',()=>{
 const r=reviewPaymentExport(mine,[row],ledger,null);assert.equal(r.partial,true);assert.match(paymentExportCsv(mine,r,'2027-01-01T00:00:00Z'),/Incomplete or unverified history/);
 const old={...g,id:'older',scheduled_at:g.scheduled_at-86400,historical_import:true,payment_history:'unverified'};
 assert.equal(reviewPaymentExport(mine,[row],{...ledger,games:[g,old]},[g,old]).partial,true);
 assert.equal(reviewPaymentExport({...mine,gameId:'game'},[row],{...ledger,games:[g,old]},[g,old]).partial,false);
});
