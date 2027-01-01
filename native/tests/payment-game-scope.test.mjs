import test from 'node:test';
import assert from 'node:assert/strict';
import {gameScopedPaymentRows} from '../src/payment-game-scope.ts';
test('game and transfer scope never broadens authorised rows',()=>{
 const rows=[{game:{id:'g1'},transfer:{id:'t1'}},{game:{id:'g1'},transfer:{id:'t2'}},{game:{id:'g2'},transfer:{id:'t1'}}];
 assert.deepEqual(gameScopedPaymentRows(rows,'g1'),rows.slice(0,2));
 assert.deepEqual(gameScopedPaymentRows(rows,'g1','t1'),[rows[0]]);
 assert.deepEqual(gameScopedPaymentRows(rows,'g2','t2'),[]);
 assert.deepEqual(gameScopedPaymentRows(rows,'','t1'),[]);
 assert.deepEqual(gameScopedPaymentRows([...rows,rows[0]],'g1','t1'),[]);
});
