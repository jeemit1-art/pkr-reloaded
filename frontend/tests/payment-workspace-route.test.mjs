import test from 'node:test';
import assert from 'node:assert/strict';
import {gameScopedPaymentRows} from '../src/lib/payment-game-scope.ts';
test('game and transfer scope never broadens authorised rows',()=>{
 const rows=[{game:{id:'g1'},transfer:{id:'t1'}},{game:{id:'g1'},transfer:{id:'t2'}},{game:{id:'g2'},transfer:{id:'t1'}}];
 assert.deepEqual(gameScopedPaymentRows(rows,'g1'),rows.slice(0,2));
 assert.deepEqual(gameScopedPaymentRows(rows,'g1','t1'),[rows[0]]);
 assert.deepEqual(gameScopedPaymentRows(rows,'g2','t2'),[]);
 assert.deepEqual(gameScopedPaymentRows(rows,'','t1'),[]);
 assert.deepEqual(gameScopedPaymentRows([...rows,rows[0]],'g1','t1'),[]);
});
import {gamePaymentHref,paymentReturnOrigin} from '../src/lib/payment-workspace-route.ts';
test('canonical role-specific game and player routes',()=>{
 const mine=new URL(gamePaymentHref('room/1','game/2',false,'t3','private'),'https://pkr.invalid');
 assert.equal(mine.searchParams.get('room'),'room/1');
 assert.equal(mine.searchParams.get('paymentGame'),'game/2');
 assert.equal(mine.searchParams.get('paymentTransfer'),'t3');
 assert.equal(mine.searchParams.get('paymentsScope'),'mine');
 assert.equal(mine.searchParams.get('paymentSection'),'history');
 assert.equal(mine.searchParams.get('paymentPlayer'),null);
 const club=new URL(gamePaymentHref('r','g',true,'t','p'),'https://pkr.invalid');
 assert.equal(club.searchParams.get('paymentsScope'),'club');
 assert.equal(club.searchParams.get('paymentSection'),'reconciliation');
 assert.equal(club.searchParams.get('paymentPlayer'),'p');
 assert.equal(new URL(gamePaymentHref('r','',true,'t'),'https://pkr.invalid').searchParams.get('paymentTransfer'),null);
});
test('return origin cannot leave the authorised room or payments workspace',()=>{
 assert.equal(paymentReturnOrigin('https://evil.invalid/payments?room=r','r'),null);
 assert.equal(paymentReturnOrigin('/payments?room=other','r'),null);
 assert.equal(paymentReturnOrigin('/payments?room=r&room=other','r'),null);
 assert.equal(paymentReturnOrigin('/games/g','r'),null);
 assert.equal(paymentReturnOrigin('/payments?room=r&paymentSearch=Jordan&next=https://evil.invalid#pkr-settlement','r'),'/payments?paymentSearch=Jordan&room=r#pkr-settlement');
});
