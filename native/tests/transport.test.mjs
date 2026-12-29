import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestFailure,refreshRequiresSignIn,isAuthenticationRejection,responseError,fetchWithDeadline} from '../src/transport.ts';
test('service failures are distinguishable from invalid account credentials',()=>{
 for(const status of [403,429,500,502,503,504])assert.equal(refreshRequiresSignIn(status,undefined),false);
 assert.equal(refreshRequiresSignIn(401,undefined),false);
 assert.equal(refreshRequiresSignIn(401,'Invalid or expired token'),true);
 assert.equal(refreshRequiresSignIn(401,'Unauthorized'),true);
 assert.equal(refreshRequiresSignIn(404,'User not found'),true);
 assert.equal(isAuthenticationRejection(401,'Wrong password'),false);
 assert.equal(isAuthenticationRejection(401,'Code expired or invalid.'),false);
});
test('non-JSON gateway responses preserve status and never expose raw error bodies',async()=>{
 const error=await responseError(new Response('<html>gateway failure</html>',{status:503}));
 assert.equal(error,undefined);
 assert.match(requestFailure(503,error),/503/);
 assert.match(requestFailure(503,error,'POST'),/not confirmed/);
 assert.match(requestFailure(429,undefined,'PUT'),/Refresh its current status/);
 assert.equal(requestFailure(409,'Refresh the saved game.','PUT'),'Refresh the saved game.');
});
test('network failure and deadlines are not reported as saved writes',async()=>{
 const saved=globalThis.fetch;
 try{
  let count=0;
  globalThis.fetch=async()=>{count++;throw Error('network');};
  await assert.rejects(fetchWithDeadline('https://example.invalid',{method:'POST'}),/not confirmed/);
  assert.equal(count,1);
  globalThis.fetch=async(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('abort')),{once:true}));
  await assert.rejects(fetchWithDeadline('https://example.invalid',{method:'GET'},5),/did not respond in time/);
 }finally{globalThis.fetch=saved;}
});
