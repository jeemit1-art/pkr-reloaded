import {test} from 'node:test';
import assert from 'node:assert/strict';
import {paymentGameEntry,paymentGameSelection,clearPaymentGame} from '../src/native-payment-navigation.ts';
test('cleared selected game stays clear across My/Club remount without remounting current view',()=>{
 const scope='account:club',first=paymentGameEntry(scope,'game1');
 assert.deepEqual(paymentGameSelection(first,scope),{gameId:'game1',entryKey:'game1:1'});
 const cleared=clearPaymentGame(first,scope,'game1');
 assert.deepEqual(paymentGameSelection(cleared,scope),{gameId:'',entryKey:'game1:1'});
 assert.deepEqual(paymentGameSelection(cleared,'account:other'),{gameId:'',entryKey:''});
 assert.deepEqual(paymentGameSelection(cleared,'other:club'),{gameId:'',entryKey:''});
 assert.equal(clearPaymentGame(first,'other:club','game1'),first);
 assert.equal(clearPaymentGame(first,scope,'other'),first);
 assert.deepEqual(paymentGameSelection(paymentGameEntry(scope,'game2'),scope),{gameId:'game2',entryKey:'game2:1'});
 assert.equal(paymentGameEntry(scope,''),null);
 const reopened=paymentGameEntry(scope,'game1',cleared);
 assert.deepEqual(paymentGameSelection(reopened,scope),{gameId:'game1',entryKey:'game1:2'},'A fresh alert for a cleared game must reopen that exact game');
 assert.deepEqual(paymentGameSelection(paymentGameEntry('other:club','game1',reopened),'other:club'),{gameId:'game1',entryKey:'game1:1'});
});
