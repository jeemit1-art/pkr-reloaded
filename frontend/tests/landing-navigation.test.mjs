import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parsePublicInvitation,checkedHostLogin} from '../src/lib/landing-navigation.ts';
const site='https://mypkr.app';
test('only private invitation routes within the current environment',()=>{
 assert.equal(parsePublicInvitation(site+'/phone-invite/ABC_123',site),'/phone-invite/ABC_123');
 assert.equal(parsePublicInvitation(site+'/invite/token-1',site),'/invite/token-1');
 for(const url of ['','https://example.com/invite/abc','https://mypkr.app.evil/invite/abc','https://name@mypkr.app/invite/abc','/invite/abc','https://mypkr.app/invite/abc?next=evil','https://mypkr.app/anything','javascript:alert(1)'])assert.throws(()=>parsePublicInvitation(url,site));
});
test('host authentication must use the intended PKR Worker',()=>{
 const prod='https://pkr-reloaded-worker.jeemit1.workers.dev/auth/google';
 const stage='https://pkr-reloaded-worker-staging.jeemit1.workers.dev/auth/google';
 assert.equal(checkedHostLogin(prod,site),prod);
 assert.equal(checkedHostLogin(stage,'http://127.0.0.1:3000'),stage);
 assert.throws(()=>checkedHostLogin(stage,site));
 assert.throws(()=>checkedHostLogin('http://localhost:8787/auth/google',site));
 assert.throws(()=>checkedHostLogin('https://example.com/auth/google',site));
});
