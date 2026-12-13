import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeCredentials,encodeCredentials,validRefreshToken,isRejectedDeviceCredential,parseDeviceRenewal,renewedCredentials} from '../src/device-credentials.ts';
const token='fixture.access.signature',rotated='fixture.rotated.signature',refresh='a'.repeat(64),next='b'.repeat(64);
test('existing JWT installations remain accessible and migrate to one secure record',()=>{
 assert.deepEqual(decodeCredentials(token),{token,refreshToken:null});
 const saved=encodeCredentials({token,refreshToken:refresh});
 assert.deepEqual(decodeCredentials(saved),{token,refreshToken:refresh});
 assert.deepEqual(decodeCredentials(encodeCredentials({token:rotated,refreshToken:next})),{token:rotated,refreshToken:next});
});
test('corrupt or incomplete stored credentials fail closed',()=>{
 for(const raw of [null,'','not a token','{}','{"version":2}',JSON.stringify({version:1,token,refreshToken:'invalid'}),JSON.stringify({version:1,token:'',refreshToken:refresh})])assert.equal(decodeCredentials(raw),null);
 assert.throws(()=>encodeCredentials({token,refreshToken:'wrong'}),/Invalid/);
 assert.equal(validRefreshToken('z'.repeat(64)),false);
});
test('only an explicit device rejection is allowed to invalidate a saved credential',()=>{
 for(const status of [429,500,502,503,504])assert.equal(isRejectedDeviceCredential(status,'Account no longer available'),false);
 assert.equal(isRejectedDeviceCredential(401,undefined),false);
 assert.equal(isRejectedDeviceCredential(401,'Your device session expired. Sign in to restore access.'),true);
 assert.equal(isRejectedDeviceCredential(401,'Account no longer available'),true);
});
test('renewal must supply both correctly formed credentials before replacing either',()=>{
 assert.equal(parseDeviceRenewal(null),null);
 assert.equal(parseDeviceRenewal({token:rotated}),null);
 assert.equal(parseDeviceRenewal({refresh_token:next}),null);
 assert.equal(parseDeviceRenewal({token:'invalid',refresh_token:next}),null);
 assert.deepEqual(parseDeviceRenewal({token:rotated,refresh_token:next}),{token:rotated,refreshToken:next});
});

test('offline recovery scope is stable on renewal but absent on a new sign-in',()=>{
 const offlineScope='a1234567-1234-4123-8123-123456789abc';
 const before=decodeCredentials(encodeCredentials({token,refreshToken:refresh,offlineScope}));
 assert.equal(before.offlineScope,offlineScope);
 assert.deepEqual(renewedCredentials(before,{token:rotated,refreshToken:next}),{token:rotated,refreshToken:next,offlineScope});
 assert.equal(decodeCredentials(encodeCredentials({token:rotated,refreshToken:next})).offlineScope,undefined);
 assert.throws(()=>encodeCredentials({token,refreshToken:refresh,offlineScope:'invalid'}));
});
