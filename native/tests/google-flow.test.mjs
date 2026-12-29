import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeCallback,base64url,decodePending,parseGoogleReturn,googleMessage} from '../src/google-flow.ts';
const origin=nativeCallback('staging'),other=nativeCallback('production'),state='s'.repeat(43),verifier='v'.repeat(43),code='c'.repeat(43),now=1000000;
test('native Google uses stable separate app callback identities and secure proof encoding',()=>{
 assert.equal(origin,'app.mypkr.mobile.staging://oauth/complete');
 assert.equal(other,'app.mypkr.mobile://oauth/complete');
 assert.equal(nativeCallback('unconfigured'),null);
 const bytes=Uint8Array.from({length:32},(_,i)=>i*7%256);
 assert.equal(base64url(bytes),Buffer.from(bytes).toString('base64url'));
 assert.equal(base64url(bytes).length,43)
});
test('pending flow rejects expired, wrong-environment and malformed credentials',()=>{
 const p={version:1,origin,state,verifier,expires:now+600000,expectedUser:null};
 assert.deepEqual(decodePending(JSON.stringify(p),origin,now),p);
 assert.equal(decodePending(JSON.stringify(p),other,now),null);
 assert.equal(decodePending(JSON.stringify({...p,expires:now}),origin,now),null);
 assert.equal(decodePending(JSON.stringify({...p,verifier:'weak'}),origin,now),null);
 assert.equal(decodePending(JSON.stringify({...p,expectedUser:''}),origin,now),null)
});
test('accepts only exact opaque code/state and rejects foreign deep links and credentials',()=>{
 const suffix='#pkr_google_state='+state+'&pkr_google_code='+code;
 assert.deepEqual(parseGoogleReturn(origin+suffix,origin),{state,code,error:null});
 assert.equal(parseGoogleReturn(other+suffix,origin),null);
 assert.equal(parseGoogleReturn(origin+'/extra'+suffix,origin),null);
 assert.equal(parseGoogleReturn(origin+suffix+'&token=secret',origin),null);
 assert.equal(parseGoogleReturn(origin+'?token=secret'+suffix,origin),null);
 assert.equal(parseGoogleReturn(origin+'#pkr_google_state='+state+'&pkr_google_code=weak',origin),null);
 assert.deepEqual(parseGoogleReturn(origin+'#pkr_google_state='+state+'&pkr_google_error=cancelled',origin),{state,code:null,error:'cancelled'});
 assert.ok(googleMessage('link_required').includes('original membership'));
 assert.equal(googleMessage('constructor'),'Google sign-in was not completed.')
});
