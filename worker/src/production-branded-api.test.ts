import {afterEach,describe,expect,it,vi} from 'vitest';
import worker from './index';
import type {Env} from './types';
import {verifyJWT} from './jwt';

// Exercise the real Worker routing and authentication handler. All Google,
// D1 and KV access is fictional; no actual production credential or account.
const front='https://mypkr.app';
const hosts=['https://pkr-reloaded-worker.jeemit1.workers.dev','https://api.mypkr.app'];
const ctx={} as ExecutionContext;
function fixture(){
 const account={id:'fictional-existing-member',google_sub:'1234567890',name:'Test Member',email:'fictional@example.test',trial_started_at:1234};
 const queries:string[]=[];
 const kv=new Map<string,string>();
 const db={prepare(sql:string){
   queries.push(sql);
   return {bind(...args:unknown[]){
     return {
       async first(){
         if(sql==='SELECT * FROM users WHERE google_sub=?'){expect(args).toEqual([account.google_sub]);return account;}
         throw Error('Unexpected fixture SELECT');
       },
       async run(){
         if(sql==='UPDATE users SET name=?,avatar_url=? WHERE id=?'){
           expect(args).toEqual([account.name,'https://example.test/fictional.png',account.id]);
           return {meta:{changes:1}};
         }
         throw Error('Unexpected fixture write');
       }
     };
   }};
 }};
 const env={PKR_ENV:'production',FRONTEND_URL:front,GOOGLE_CLIENT_ID:'fictional-client',
   GOOGLE_CLIENT_SECRET:'fictional-secret',JWT_SECRET:'fictional-session-key',
   PKR_STRIPE_NEW_CHECKOUT_V1:'0',PKR_NATIVE_GOOGLE:'1',DB:db,
   KV:{async put(key:string,value:string,options:{expirationTtl:number}){expect(options.expirationTtl).toBe(60);kv.set(key,value);},
      async get(key:string){return kv.get(key)??null;},async delete(key:string){kv.delete(key);}}
 } as unknown as Env;
 return {account,queries,env,kv};
}
const req=(url:string,env:Env,init:RequestInit={})=>worker.fetch(new Request(url,init),env,ctx);
async function begin(host:string,env:Env){
 const res=await req(host+'/auth/google',env,{headers:{'X-Forwarded-Host':'untrusted.example.test','X-Forwarded-Proto':'http'}});
 expect(res.status).toBe(302);
 const location=new URL(res.headers.get('Location')!);
 expect(location.origin).toBe('https://accounts.google.com');
 expect(location.searchParams.get('redirect_uri')).toBe(host+'/auth/callback');
 expect(location.searchParams.get('scope')).toBe('openid email profile');
 expect(location.searchParams.get('client_id')).toBe('fictional-client');
 const state=location.searchParams.get('state')!;
 const cookie=res.headers.get('Set-Cookie')!;
 expect(state.length).toBeGreaterThan(15);
 expect(cookie).toContain('__Host-pkr_oauth_state='+state+';');
 for(const attribute of ['Path=/','Secure','HttpOnly','SameSite=Lax'])expect(cookie).toContain(attribute);
 expect(cookie).not.toMatch(/;\s*Domain=/i);
 return {state,cookie:cookie.split(';')[0]};
}
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
describe('production API domain migration compatibility',()=>{
 it.each(hosts)('preserves the existing account and exact OAuth callback on %s',async(host)=>{
  const f=fixture();
  const google=vi.fn(async(input:unknown,init?:RequestInit)=>{
   if(String(input)==='https://oauth2.googleapis.com/token'){
    expect(init?.method).toBe('POST');
    const body=init?.body as URLSearchParams;
    expect(body.get('redirect_uri')).toBe(host+'/auth/callback');
    expect(body.get('client_id')).toBe(f.env.GOOGLE_CLIENT_ID);
    expect(body.get('code')).toBe('fictional-code');
    return new Response(JSON.stringify({access_token:'fictional-google-access-token'}));
   }
   if(String(input)==='https://www.googleapis.com/oauth2/v2/userinfo'){
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fictional-google-access-token');
    return new Response(JSON.stringify({id:f.account.google_sub,email:f.account.email,name:f.account.name,picture:'https://example.test/fictional.png'}));
   }
   throw Error('Unexpected outbound request');
  });
  vi.stubGlobal('fetch',google);
  const start=await begin(host,f.env);
  expect(google).not.toHaveBeenCalled();
  const callback=await req(host+'/auth/callback?code=fictional-code&state='+start.state,f.env,{headers:{Cookie:start.cookie}});
  expect(callback.status).toBe(302);
  const redirect=new URL(callback.headers.get('Location')!);
  expect(redirect.origin).toBe(front);expect(redirect.pathname).toBe('/dashboard');
  const code=redirect.searchParams.get('code')!;
  expect(code).toBeTruthy();expect(google).toHaveBeenCalledTimes(2);
  expect(f.queries).toEqual(['SELECT * FROM users WHERE google_sub=?','UPDATE users SET name=?,avatar_url=? WHERE id=?']);
  const exchange=await req(host+'/auth/token?code='+code,f.env);
  expect(exchange.status).toBe(200);
  const {token}=await exchange.json() as {token:string};
  const payload=await verifyJWT(token,f.env.JWT_SECRET);
  expect(payload?.sub).toBe(f.account.id);expect(f.kv.size).toBe(0);
  expect((await req(host+'/auth/token?code='+code,f.env)).status).toBe(404);
 });
 it.each(hosts)('rejects invalid OAuth state before any provider or database access on %s',async(host)=>{
  const f=fixture();const google=vi.fn(async()=>{throw Error('Unexpected network');});vi.stubGlobal('fetch',google);
  const start=await begin(host,f.env);
  for(const [state,cookie] of [['wrong',start.cookie],[start.state,'']]){
    const result=await req(host+'/auth/callback?code=fictional&state='+state,f.env,{headers:{Cookie:cookie}});
    expect(result.status).toBe(302);expect(result.headers.get('Location')).toBe(front+'/?error=oauth_denied');
  }
  expect(google).not.toHaveBeenCalled();expect(f.queries).toEqual([]);expect(f.kv.size).toBe(0);
 });
 it.each(hosts)('preserves production-only browser CORS, anonymous rejection and native identity on %s',async(host)=>{
  const f=fixture();const google=vi.fn(async()=>{throw Error('Unexpected network');});vi.stubGlobal('fetch',google);
  for(const origin of [front,'https://staging.mypkr.app','https://pkr-reloaded-frontend-staging.jeemit1.workers.dev','https://pkr-reloaded-test-jeemit1-arts-projects.vercel.app',front+'.evil.test']){
   const res=await req(host+'/auth/me',f.env,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET'}});
   expect(res.status).toBe(204);expect(res.headers.get('Access-Control-Allow-Origin')).toBe(front);
   if(origin!==front)expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe(origin);
  }
  const anonymous=await req(host+'/auth/me',f.env,{headers:{Origin:front}});
  expect(anonymous.status).toBe(401);
  const makeNative=(origin:string)=>host+'/auth/google?'+new URLSearchParams({native_origin:origin,native_state:'s'.repeat(43),native_challenge:'v'.repeat(43)});
  const native=await req(makeNative('app.mypkr.mobile://oauth/complete'),f.env);
  expect(native.status).toBe(302);
  const nativeRedirect=new URL(native.headers.get('Location')!);
  expect(nativeRedirect.origin).toBe('https://accounts.google.com');
  expect(nativeRedirect.searchParams.get('redirect_uri')).toBe(host+'/auth/callback');
  expect(nativeRedirect.searchParams.get('code_challenge_method')).toBe('S256');
  expect(native.headers.get('Set-Cookie')).toContain('__Host-pkr_native_oauth=');
  expect((await req(makeNative('app.mypkr.mobile.staging://oauth/complete'),f.env)).status).toBe(400);
  expect((await req(makeNative('app.mypkr.mobile://oauth/complete'),{...f.env,PKR_NATIVE_GOOGLE:'0'})).status).toBe(503);
  expect(google).not.toHaveBeenCalled();expect(f.queries).toEqual([]);expect(f.kv.size).toBe(0);
 });
});
