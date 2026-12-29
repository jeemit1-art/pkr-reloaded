import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const app=require('../app.json').expo;
const config=require('../app.config.js');
const eas=require('../eas.json');
function resolve(profile,platform){
 const before={...process.env};
 try{
  Object.assign(process.env,eas.build[profile].env||{},platform==='ios'?{PKR_NATIVE_BUILD_PLATFORM:'ios'}:{PKR_NATIVE_BUILD_PLATFORM:'android',EAS_BUILD_PLATFORM:'android'});
  return config({config:app});
 }finally{
  for(const key of Object.keys(process.env))if(!(key in before))delete process.env[key];
  Object.assign(process.env,before);
 }
}
test('TestFlight and Play test builds are signed-store candidates isolated from production',()=>{
 for(const [profile,platform] of [['testflight','ios'],['playtest','android']]){
  const resolved=resolve(profile,platform);
  assert.equal(eas.build[profile].distribution,'store');
  assert.equal(resolved.extra.environment,'staging');
  assert.equal(resolved.ios.bundleIdentifier,'app.mypkr.mobile.staging');
  assert.equal(resolved.android.package,'app.mypkr.mobile.staging');
  assert.equal(resolved.name,'PKR Test');
  assert.ok(resolved.scheme.includes('app.mypkr.mobile.staging'));
  assert.ok(!resolved.scheme.includes('app.mypkr.mobile'));
 }
 assert.equal(eas.build.playtest.android.buildType,'app-bundle');
});
test('production uses the separate live identity and correct API',()=>{
 const resolved=resolve('production','ios');
 assert.equal(resolved.extra.environment,'production');
 assert.ok(resolved.scheme.includes('app.mypkr.mobile'));
 assert.ok(!resolved.scheme.includes('app.mypkr.mobile.staging'));
 assert.equal(resolved.ios.bundleIdentifier,'app.mypkr.mobile');
 assert.equal(resolved.android.package,'app.mypkr.mobile');
 assert.equal(eas.build.production.distribution,'store');
 assert.equal(eas.build.production.android.buildType,'app-bundle');
});
test('rejects cross-environment store configuration',()=>{
 const before={...process.env};
 try{
  Object.assign(process.env,{PKR_RELEASE_CHANNEL:'testflight',EXPO_PUBLIC_API_URL:eas.build.production.env.EXPO_PUBLIC_API_URL});
  assert.throws(()=>config({config:app}),/do not match/);
 }finally{
  for(const key of Object.keys(process.env))if(!(key in before))delete process.env[key];
  Object.assign(process.env,before);
 }
});

test('branded staging is a private staging app and cannot enter an unreviewed store profile',()=>{
 const before={...process.env};
 try{
  delete process.env.PKR_RELEASE_CHANNEL;
  process.env.EXPO_PUBLIC_API_URL='https://api-staging.mypkr.app';
  const resolved=config({config:app});
  assert.equal(resolved.extra.environment,'staging');
  assert.equal(resolved.name,'PKR Test');
  assert.equal(resolved.ios.bundleIdentifier,'app.mypkr.mobile.staging');
  assert.equal(resolved.android.package,'app.mypkr.mobile.staging');
  for(const channel of ['production','testflight','playtest']){
   process.env.PKR_RELEASE_CHANNEL=channel;
   assert.throws(()=>config({config:app}),/do not match/);
  }
 }finally{
  for(const key of Object.keys(process.env))if(!(key in before))delete process.env[key];
  Object.assign(process.env,before);
 }
});
