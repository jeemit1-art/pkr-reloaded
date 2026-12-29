import {afterEach,describe,expect,it,vi} from 'vitest';
import {beginNativeGoogle,completeNativeGoogle,exchangeNativeGoogle,startNativeLink,nativeOrigin,nativeStatus,isNativeGoogleCallback,isNativeGoogleRequest} from './native-auth';
import {signJWT,verifyJWT} from './jwt';
import type {Env} from './types';
const origin='app.mypkr.mobile.staging://oauth/complete',worker='https://worker.fixture.test',clientState='s'.repeat(43),verifier='v'.repeat(43);
const b64=(data:Uint8Array)=>btoa(String.fromCharCode(...data)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const hash=async(value:string)=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
type Account={id:string;google_sub:string;email:string;name:string};
function fixture(){
 const users:Account[]=[{id:'existing-host',google_sub:'111',email:'host@example.test',name:'Original Host'},{id:'existing-player',google_sub:'approval:old',email:'',name:'Original Player'}];
 const codes=new Map<string,{origin:string;challenge:string;client_state:string;user_id:string;google_sub:string;google_email:string;link_expected_sub:string|null;expires_at:number;consumed_at?:number}>();
 const queries:string[]=[];
 const db={
  prepare(sql:string){
   queries.push(sql);
   const bound=(...args:any[])=>({args,sql,async first(){
    if(sql.includes('FROM users WHERE google_sub='))return users.find(u=>u.google_sub===args[0])||null;
    if(sql.includes('FROM users WHERE id='))return users.find(u=>u.id===args[0])||null;
    if(sql.includes('FROM event_members WHERE user_id='))return users.find(u=>u.id===args[0])?{user_id:args[0]}:null;
    if(sql.startsWith('UPDATE pkr_native_oauth_codes')){
     const row=codes.get(args[0]);if(!row||row.origin!==args[1]||row.challenge!==args[2]||row.client_state!==args[3]||row.expires_at<=Date.now()/1000||row.consumed_at)return null;
     row.consumed_at=Date.now();return row
    }
    return null
   },async run(){
    if(sql.startsWith('UPDATE users SET google_sub=')){
     const user=users.find(u=>u.id===args[2]&&u.google_sub===args[3]&&u.google_sub.startsWith('approval:'));
     if(!user||users.some(u=>u.id!==user.id&&u.google_sub===args[0]))return {meta:{changes:0}};
     user.google_sub=args[0];user.email=args[1];return {meta:{changes:1}}
    }
    return {meta:{changes:0}}
   }});
   return {...bound(),bind:bound}
  },
  async batch(statements:any[]){
   for(const s of statements)if(s.sql.startsWith('INSERT INTO pkr_native_oauth_codes')){
    const [key,origin,challenge,client_state,user_id,google_sub,google_email,link_expected_sub,expires_at]=s.args;
    codes.set(key,{origin,challenge,client_state,user_id,google_sub,google_email,link_expected_sub,expires_at})
   }
   return statements.map(()=>({meta:{changes:1}}))
  }
 };
 const env={DB:db,KV:{put:vi.fn(async()=>{}),get:vi.fn(async()=>null),delete:vi.fn(async()=>{})},PKR_NATIVE_GOOGLE:'1',PKR_ENV:'staging',JWT_SECRET:'fictional-secret-only',GOOGLE_CLIENT_ID:'fictional-client',GOOGLE_CLIENT_SECRET:'fictional-google-secret',FRONTEND_URL:'https://fixture.test'} as unknown as Env;
 return {env,users,codes,queries}
}
async function begin(env:Env,requestedOrigin=origin){
 const url=new URL(worker+'/auth/google');url.search=new URLSearchParams({native_origin:requestedOrigin,native_state:clientState,native_challenge:await hash(verifier)}).toString();
 return beginNativeGoogle(new Request(url),env)
}
function provider(sub:string){
 return vi.spyOn(globalThis,'fetch').mockImplementation(async(url)=>{
  if(String(url)==='https://oauth2.googleapis.com/token')return new Response(JSON.stringify({access_token:'synthetic-google-token'}));
  if(String(url)==='https://www.googleapis.com/oauth2/v2/userinfo')return new Response(JSON.stringify({id:sub,email:'fixture@example.test',verified_email:true}));
  throw Error('unexpected network')
 })
}
async function callback(env:Env,start:Response,stateOverride?:string){
 const state=new URL(start.headers.get('Location')!).searchParams.get('state')!;
 const cookie=start.headers.get('Set-Cookie')!.split(';')[0];
 return completeNativeGoogle(new Request(worker+'/auth/callback?code=fixture&state='+encodeURIComponent(stateOverride||state),{headers:{Cookie:cookie}}),env)
}
const fragment=(res:Response)=>new URLSearchParams(new URL(res.headers.get('Location')!).hash.slice(1));
const exchange=(env:Env,code:string,proof=verifier,state=clientState,redirectOrigin=origin,token?:string)=>exchangeNativeGoogle(new Request(worker+'/auth/native/exchange',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({origin:redirectOrigin,code,verifier:proof,state})}),env);
afterEach(()=>vi.restoreAllMocks());
describe('PKR Native Google login',()=>{
 it('is explicitly gated and rejects an unregistered origin; legacy route stays distinct',async()=>{
  const f=fixture();const disabled={...f.env,PKR_NATIVE_GOOGLE:'0'};
  expect(nativeOrigin(disabled)).toBeNull();expect(nativeOrigin({...f.env,PKR_ENV:'production'})).toBe('app.mypkr.mobile://oauth/complete');expect(nativeOrigin({...f.env,PKR_ENV:undefined})).toBeNull();expect((await begin(disabled)).status).toBe(503);
  expect((await begin(f.env,'app.mypkr.mobile://oauth/complete')).status).toBe(400);
  expect(isNativeGoogleRequest(new Request(worker+'/auth/google'))).toBe(false);
  expect(isNativeGoogleCallback(new Request(worker+'/auth/callback?state=legacy-state'))).toBe(false);
  expect((await nativeStatus(new Request(worker+'/auth/native/status?origin='+encodeURIComponent(origin)),f.env).json() as any).available).toBe(true)
 });
 it('binds both OAuth exchanges to PKCE and returns the exact existing account only once',async()=>{
  const f=fixture(),net=provider('111'),start=await begin(f.env);
  expect(start.status).toBe(302);expect(start.headers.get('Set-Cookie')).toContain('HttpOnly; SameSite=Lax');
  const authorization=new URL(start.headers.get('Location')!);expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
  expect((await callback(f.env,start,'wrong')).status).toBe(400);expect(net).not.toHaveBeenCalled();
  const finish=await callback(f.env,start),params=fragment(finish),code=params.get('pkr_google_code')!;
  expect(params.get('pkr_google_error')).toBeNull();expect(params.get('pkr_google_state')).toBe(clientState);expect(code).toHaveLength(43);expect(finish.headers.get('Location')!.split('#')[0]).toBe(origin);
  expect(net.mock.calls[0][1]?.body?.toString()).toContain('code_verifier=');
  expect((await exchange(f.env,code,'x'.repeat(43))).status).toBe(401);
  expect((await exchange(f.env,code,verifier,'x'.repeat(43))).status).toBe(401);
  expect((await exchange(f.env,code,verifier,clientState,'https://other.example.test')).status).toBe(400);
  const r=await exchange(f.env,code);expect(r.status).toBe(200);const d=await r.json() as {token:string;refresh_token:string};
  expect((await verifyJWT(d.token,f.env.JWT_SECRET))?.sub).toBe('existing-host');expect(d.refresh_token).toMatch(/^[a-f0-9]{64}$/);
  expect((await exchange(f.env,code)).status).toBe(401);expect(f.users).toHaveLength(2);expect(f.queries.some(q=>q.includes('INSERT INTO users'))).toBe(false)
 });
 it('does not create an account or infer a membership from an unmatched Google address',async()=>{
  const f=fixture();provider('999');const r=await callback(f.env,await begin(f.env));
  expect(fragment(r).get('pkr_google_error')).toBe('link_required');expect(f.codes.size).toBe(0);expect(f.users).toHaveLength(2)
 });
 it('only links a verified original phone member, preserving their existing user ID',async()=>{
  const f=fixture();provider('222');const token=await signJWT({sub:'existing-player',email:'',name:'Original Player'},f.env.JWT_SECRET);
  const start=await startNativeLink(new Request(worker+'/auth/native/link/start',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({origin,challenge:await hash(verifier),state:clientState,confirm:true})}),f.env);
  expect(start.status).toBe(200);const data=await start.json() as {url:string};
  expect(data.url).not.toContain('existing-player');expect(data.url).not.toContain(token);
  const g=await beginNativeGoogle(new Request(data.url),f.env);
  const finish=await callback(f.env,g);expect(fragment(finish).get('pkr_google_error')).toBeNull();const code=fragment(finish).get('pkr_google_code')!;
  expect(f.users[1].google_sub).toBe('approval:old');
  const r=await exchange(f.env,code,verifier,clientState,origin,token);expect(r.status).toBe(200);expect(f.users[1]).toMatchObject({id:'existing-player',name:'Original Player',google_sub:'222'});
  const result=await r.json() as {token:string};expect((await verifyJWT(result.token,f.env.JWT_SECRET))?.sub).toBe('existing-player');expect(f.users).toHaveLength(2)
 });
 it('rejects attempts to link a Google account already used by another PKR identity',async()=>{
  const f=fixture();provider('111');const token=await signJWT({sub:'existing-player',email:'',name:'Original Player'},f.env.JWT_SECRET);
  const request=new Request(worker+'/auth/native/link/start',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({origin,challenge:await hash(verifier),state:clientState,confirm:true})});
  const start=await startNativeLink(request,f.env);const data=await start.json() as {url:string};
  const r=await callback(f.env,await beginNativeGoogle(new Request(data.url),f.env));
  expect(fragment(r).get('pkr_google_error')).toBe('account_conflict');expect(f.users[1].google_sub).toBe('approval:old');expect(f.codes.size).toBe(0)
 })
});