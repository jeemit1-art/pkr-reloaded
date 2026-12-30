'use strict';
// No provider, database or application writes; all records are fictional.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
function load(file){const source=fs.readFileSync(file,'utf8'),js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});assert.equal(js.diagnostics.length,0);const m={exports:{}};new Function('module','exports',js.outputText)(m,m.exports);return m.exports;}
const file=path.resolve(__dirname,'../src/lib/payment-state.ts'),native=path.resolve(__dirname,'../../native/src/payment-state.ts');
const web=load(file),mobile=load(native);
const t=(id,from,to,status,amount)=>Object.freeze({id,game_id:'fixture-game',from,to,status,amount});
const claim=t('fixture-125','alice','bob','payer_claimed',12500);
const original=Object.freeze([claim]);
test('P04: same transfer ID reproduces the prior My Clubs mismatch',()=>{
 // Exact old aggregation predicate: legacy was skipped, paid was skipped, and
 // every other state was counted as ordinary owed or due. Payment due used
 // only owed or not_received. The source traces are pinned in the evidence.
 const oldOwed=original.filter(r=>r.status!=='legacy'&&r.status!=='paid'&&r.from==='alice').reduce((n,r)=>n+r.amount,0);
 const oldDue=original.filter(r=>r.status==='owed'||r.status==='not_received').reduce((n,r)=>n+r.amount,0);
 const oldConfirmation=original.filter(r=>r.status==='payer_claimed').reduce((n,r)=>n+r.amount,0);
 assert.deepEqual([oldOwed,oldDue,oldConfirmation],[12500,0,12500]);
 assert.equal(claim.id,'fixture-125');
});
test('PAY01: identical web/native contract',()=>assert.equal(fs.readFileSync(file,'utf8'),fs.readFileSync(native,'utf8')));
for(const [name,lib] of [['web',web],['native',mobile]]){
 test(`${name}: all saved states have one bucket and meaningful label`,()=>{
  const expected={owed:['due','Outstanding'],payer_claimed:['confirmation','Awaiting confirmation'],not_received:['due','Reported not received'],paid:['paid','Recorded paid'],legacy:['unverified','Historical / unverified']};
  for(const [state,[bucket,label]] of Object.entries(expected)){assert.equal(lib.paymentBucket(state),bucket);assert.equal(lib.paymentStateLabel(state),label);assert.equal(lib.isOpenPayment(state),bucket==='due'||bucket==='confirmation');assert.equal(lib.isDuePayment(state),bucket==='due');}
  for(const bad of [null,undefined,'unknown','__proto__']){assert.equal(lib.knownPaymentState(bad),false);assert.equal(lib.isOpenPayment(bad),false);assert.equal(lib.paymentBucket(bad),'unverified');}
 });
 test(`${name}: $125 claim appears once for payer, recipient and club`,()=>{
  for(const id of ['alice','bob',undefined]){const p=lib.paymentProjection(original,id);assert.deepEqual([p.due,p.confirmation,p.open,p.paid,p.disputed,p.confirmationCount],[0,12500,12500,0,0,1]);}
  assert.equal(lib.paymentProjection(original,'alice').confirmationPay,12500);assert.equal(lib.paymentProjection(original,'bob').confirmationReceive,12500);
  assert.equal(lib.paymentProjection(original,'same-name-unrelated').open,0);
 });
 test(`${name}: $80 payable / $50 receivable reverses exactly with perspective`,()=>{
  const rows=Object.freeze([t('a','alice','bob','owed',8000),t('b','bob','alice','owed',5000)]);
  const a=lib.paymentProjection(rows,'alice'),b=lib.paymentProjection(rows,'bob');assert.deepEqual([a.payable,a.receivable,b.payable,b.receivable],[8000,5000,5000,8000]);
  assert.equal(lib.paymentDirection(rows[0],'alice'),'pay');assert.equal(lib.paymentDirection(rows[0],'bob'),'receive');assert.equal(lib.paymentDirection(rows[0],'other'),null);
  assert.equal(rows[0].amount,8000);assert.equal(rows[0].from,'alice');
 });
 test(`${name}: reported non-receipt moves from confirmations to disputed due`,()=>{
  const disputed=Object.freeze({...claim,status:'not_received'});const a=lib.paymentProjection([disputed],'alice'),b=lib.paymentProjection([disputed],'bob');
  assert.deepEqual([a.confirmation,a.disputed,a.disputedCount,a.due,a.open,a.paid,a.payable,b.receivable],[0,12500,1,12500,12500,0,12500,12500]);assert.equal(disputed.id,claim.id);assert.equal(claim.status,'payer_claimed');
 });
 test(`${name}: all five states, both directions, no duplicated dispute or unverified amount`,()=>{
  const rows=[t('a','alice','bob','owed',8000),t('b','bob','alice','not_received',5000),claim,t('c','alice','bob','paid',2000),t('d','bob','alice','legacy',9000)];const a=lib.paymentProjection(rows,'alice'),b=lib.paymentProjection(rows,'bob'),club=lib.paymentProjection(rows);
  assert.deepEqual([a.due,a.confirmation,a.paid,a.open,a.disputed,a.unverifiedCount],[13000,12500,2000,25500,5000,1]);assert.deepEqual([a.payable,a.receivable,b.payable,b.receivable,a.paidOut,b.paidIn],[8000,5000,5000,8000,2000,2000]);assert.equal(club.open,25500);assert.equal(club.dueCount,2);assert.equal(club.disputedCount,1);
 });
 test(`${name}: invalid, self-directed and overflow amounts do not become verified zero`,()=>{
  for(const amount of [0,-1,NaN,1.5,Number.MAX_SAFE_INTEGER+1])assert.equal(lib.paymentProjection([t('a','alice','bob','owed',amount)]),null);
  assert.equal(lib.paymentProjection([t('a','alice','alice','owed',100)]),null);
  assert.equal(lib.paymentProjection([t('a','alice','bob','owed',Number.MAX_SAFE_INTEGER),t('b','alice','bob','payer_claimed',1)]),null);
 });
}
