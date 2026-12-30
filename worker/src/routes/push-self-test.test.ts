import {describe,expect,it,vi,afterEach} from 'vitest';

// Only synthetic accounts and endpoints are used. Exercise the real route
// and real VAPID signing/encryption; intercept the outbound provider request.
vi.mock('../middleware',async(importOriginal)=>{
 const actual=await importOriginal<typeof import('../middleware')>();
 return {...actual,
  authMiddleware:async(c:any,next:any)=>{
   if(c.req.header('x-fixture-user')!=='member-test')return c.json({error:'Unauthorised'},401);
   c.set('userId','member-test');await next();
  },
  requireEventRole:async(_c:any,id:string)=>id==='room-test',
 };
});
import events from './events';
const endpoint='https://push.example.invalid/synthetic-device';
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
async function fixture(providerStatus=201){
 const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']) as CryptoKeyPair;
 const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']) as CryptoKeyPair;
 const publicVapid=b64(new Uint8Array(await crypto.subtle.exportKey('raw',vapid.publicKey) as ArrayBuffer));
 const privateVapid=(await crypto.subtle.exportKey('jwk',vapid.privateKey) as JsonWebKey).d!;
 const p256dh=b64(new Uint8Array(await crypto.subtle.exportKey('raw',receiver.publicKey) as ArrayBuffer));
 const auth_key=b64(crypto.getRandomValues(new Uint8Array(16)));
 const rate=new Map<string,string>();
 const put=vi.fn(async(key:string,value:string,options:{expirationTtl:number})=>{
  // Match actual Cloudflare KV semantics, not a permissive mock.
  if(options.expirationTtl<60)throw Error('Invalid KV expiry');
  expect(options.expirationTtl).toBe(60);rate.set(key,value);
 });
 const first=vi.fn(async()=>({endpoint,p256dh,auth_key}));
 const prepare=vi.fn((sql:string)=>{
  expect(sql).toContain('push_room_subscriptions');
  expect(sql).toContain('JOIN event_members');
  expect(sql).toContain('s.user_id=? AND s.endpoint=?');
  return {bind:(...args:unknown[])=>{expect(args).toEqual(['room-test','member-test',endpoint]);return {first}}};
 });
 const provider=vi.fn(async(url:string,opts:RequestInit)=>{
  expect(url).toBe(endpoint);expect(opts.method).toBe('POST');
  const headers=new Headers(opts.headers);
  expect(headers.get('content-encoding')).toBe('aes128gcm');
  expect(headers.get('authorization')).toContain('vapid t=');
  expect(headers.get('authorization')).toContain('k='+publicVapid);
  expect((opts.body as Uint8Array).byteLength).toBeGreaterThan(100);
  return new Response('',{status:providerStatus});
 });
 vi.stubGlobal('fetch',provider);
 const env:any={PKR_ENV:'production',PKR_PHONE_MEMBERS_V1:'1',PKR_PUSH_ROOMS_V2:'1',
  VAPID_PUBLIC_KEY:publicVapid,VAPID_PRIVATE_KEY:privateVapid,VAPID_EMAIL:'test@example.invalid',
  KV:{get:async(key:string)=>rate.get(key)||null,put},DB:{prepare}};
 const request=(room='room-test',user='member-test',url=endpoint)=>events.request('https://example.invalid/'+room+'/test-push',{
  method:'POST',headers:{'Content-Type':'application/json','x-fixture-user':user},body:JSON.stringify({endpoint:url}),
 },env);
 return {request,env,put,provider,prepare,first};
}
afterEach(()=>vi.unstubAllGlobals());
describe('real self-test notification route and Cloudflare expiry contract',()=>{
 it('passes the real KV constraint, encrypts and signs a push for the authenticated device, then limits repeat tests',async()=>{
  const f=await fixture();const r=await f.request();
  expect(r.status).toBe(200);expect(await r.json()).toMatchObject({accepted:true,meaning:'push_service_accepted_not_device_received'});
  expect(f.put).toHaveBeenCalledExactlyOnceWith('push-self-test:room-test:member-test','1',{expirationTtl:60});
  expect(f.provider).toHaveBeenCalledOnce();
  const repeated=await f.request();expect(repeated.status).toBe(429);expect(repeated.headers.get('retry-after')).toBe('60');
  expect(f.provider).toHaveBeenCalledOnce();
 });
 it('reports provider rejection without asserting delivery or changing the registration',async()=>{
  const f=await fixture(403);const r=await f.request();
  expect(r.status).toBe(503);expect(await r.json()).toMatchObject({accepted:false,error:'The push service did not accept this test. Reconnect notifications and retry.'});
  expect(f.provider).toHaveBeenCalledOnce();
 });
 it('reports a rate-limit store failure without attempting to send',async()=>{
  const f=await fixture();f.put.mockRejectedValueOnce(Error('Unavailable'));
  const r=await f.request();expect(r.status).toBe(503);expect(await r.json()).toMatchObject({error:'Notification test is temporarily unavailable. Your registration has not been changed. Please try again shortly.'});
  expect(f.provider).not.toHaveBeenCalled();expect(f.prepare).not.toHaveBeenCalled();
 });
 it('blocks staging, unauthenticated access and other clubs before sending or recording a test',async()=>{
  const f=await fixture();
  expect((await f.request('room-test','other')).status).toBe(401);
  expect((await f.request('other-room')).status).toBe(403);
  f.env.PKR_ENV='staging';expect((await f.request()).status).toBe(503);
  expect(f.provider).not.toHaveBeenCalled();expect(f.put).not.toHaveBeenCalled();
 });
});
