import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertNoRetainedRecovery,recoveryPointerKeys} from '../src/batch6-account-safety.ts';
import * as native from '../src/batch6-support.ts';
import * as web from '../../frontend/src/lib/batch6-support.ts';
test('A10 account exit never clears retained or unreadable native recovery pointers',async()=>{
 const keys=recoveryPointerKeys('staging');assert.equal(keys.length,25);assert.equal(new Set(keys).size,25);
 for(const key of keys){const store=new Map([[key,'possibly-damaged-private-record']]);await assert.rejects(assertNoRetainedRecovery('staging',async k=>store.get(k)??null),/review and reconcile/i);assert.equal(store.get(key),'possibly-damaged-private-record')}
 await assert.rejects(assertNoRetainedRecovery('production',async()=>{throw Error('locked')}),/could not be checked/);
 await assertNoRetainedRecovery('production',async()=>null);assert.throws(()=>recoveryPointerKeys('other'));
});
for(const [label,m] of [['web',web],['native',native]])test(label+' A11 support summary contains only allow-listed categories and public version',()=>{
 const now=1800000000000,base={area:'payments',issue:'unexpected',platform:'ios',environment:'production',build:'0.3.0'};
 const summary=m.safeSupportSummary({...base,accountId:'PRIVATE-ID',token:'PRIVATE-TOKEN',error:'PRIVATE-ERROR',payment:'PRIVATE-PAYMENT'},now);
 assert(summary.includes('Saved payments and balances'));assert(summary.includes('Build: 0.3.0'));assert(!summary.includes('PRIVATE'));
 assert(m.safeSupportSummary({...base,build:'https://invalid.example/private?token=secret'},now).includes('Build: Not verified'));
 for(const k of ['area','issue','platform','environment'])assert.throws(()=>m.safeSupportSummary({...base,[k]:'PRIVATE'},now));
 assert.equal(m.safeSupportSummary({...base,build:'a'.repeat(40)},now).includes('a'.repeat(40)),true);
});
