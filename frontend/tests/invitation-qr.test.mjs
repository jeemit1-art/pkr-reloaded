import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inviteQr} from '../src/lib/invitation-qr.ts';
const digest=s=>createHash('sha256').update(inviteQr(s).map(r=>r.map(Number).join('')).join('')).digest('hex');
test('QR matches independently generated Model 2 v8-L reference matrices',()=>{
 assert.equal(digest('https://staging.mypkr.app/invitations/accept/'+'abcdef0123456789'.repeat(4)),'e064b00e94d8891b673e3043b988e3fb7e862a30d9c92feaa6b3192d7e21223c');
 assert.equal(digest('https://mypkr.app/invitations/accept/'+'a'.repeat(64)),'a88def3759aa9a3222607467401597394c2d70c9b08b8bf311fca59af57bc1d6');
 assert.equal(digest('x'.repeat(192)),'47808a9ea0c76cad86929e105673b769f968b2bb2179c3c70017d4fe1d731572');
 assert.throws(()=>inviteQr('x'.repeat(193)));assert.throws(()=>inviteQr(''));assert.throws(()=>inviteQr('\u0100'));
});
