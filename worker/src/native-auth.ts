// Native PKR Google account bridge, independent of any hosted build service.
// The standard PKR OAuth route and callback remain unchanged for ordinary users.
// No new PKR accounts, name/email matching or membership merges are performed here.
import type {Env} from './types';
import {signJWT,verifyJWT} from './jwt';
import {issueDeviceSession} from './device-session';

const STATE_COOKIE='__Host-pkr_native_oauth';
const PREFIX='native-';
const OPAQUE=/^[A-Za-z0-9_-]{43}$/;
const GOOGLE_SUB=/^[0-9]{1,128}$/;
const MAX_AGE=600;
const encode=(v:Uint8Array)=>btoa(String.fromCharCode(...v)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const decode=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
const now=()=>Math.floor(Date.now()/1000);
const sha=async(s:string)=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
type Flow={origin:string;challenge:string;clientState:string;expires:number;linkUser?:string;linkExpected?:string};
type BrowserFlow=Flow&{state:string;googleVerifier:string};
type CodeRow={user_id:string;google_sub:string;google_email:string;link_expected_sub:string|null};
type Account={id:string;google_sub:string;email:string;name:string};
type GoogleIdentity={id:string;email:string;verified_email:boolean};
// Fixed return URI, never an arbitrary redirect. Stage and live use
// separate installed application identities.
export function nativeOrigin(env:Env):string|null{
 if(env.PKR_NATIVE_GOOGLE!=='1'||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)return null;
 if(env.PKR_ENV==='staging')return 'app.mypkr.mobile.staging://oauth/complete';
 if(env.PKR_ENV==='production')return 'app.mypkr.mobile://oauth/complete';
 return null
}
export function isNativeGoogleRequest(req:Request){const q=new URL(req.url).searchParams;return ['native_origin','native_state','native_challenge','native_link'].some(k=>q.has(k))}
export function isNativeGoogleCallback(req:Request){return (new URL(req.url).searchParams.get('state')||'').startsWith(PREFIX)}
function headers(){return new Headers({'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})}
function json(data:unknown,status=200){const h=headers();h.set('Content-Type','application/json');return new Response(JSON.stringify(data),{status,headers:h})}
function stateCookie(value:string,maxAge:number){return STATE_COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge}
function redirect(location:string,flowCookie?:string){const h=headers();h.set('Location',location);if(flowCookie!==undefined)h.set('Set-Cookie',stateCookie(flowCookie,flowCookie?MAX_AGE:0));return new Response(null,{status:302,headers:h})}
function finish(origin:string,clientState:string,kind:'code'|'error',value:string){const url=new URL(origin);url.hash=new URLSearchParams({pkr_google_state:clientState,['pkr_google_'+kind]:value}).toString();return redirect(url.toString(),'')}
function readState(req:Request){const matches=(req.headers.get('Cookie')||'').split(';').map(c=>c.trim()).filter(c=>c.startsWith(STATE_COOKIE+'='));return matches.length===1?matches[0].slice(STATE_COOKIE.length+1):null}
async function secretKey(env:Env,purpose:string){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pkr:native:'+purpose+':'+env.JWT_SECRET));
 return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
}
async function seal(env:Env,purpose:string,data:unknown){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await secretKey(env,purpose);
 const result=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data)));
 return encode(iv)+'.'+encode(new Uint8Array(result))
}
async function unseal<T>(env:Env,purpose:string,value:string):Promise<T|null>{
 if(value.length>2500||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))return null;
 try{const [a,b]=value.split('.'),iv=decode(a);if(iv.length!==12)return null;
 const result=await crypto.subtle.decrypt({name:'AES-GCM',iv},await secretKey(env,purpose),decode(b));return JSON.parse(new TextDecoder().decode(result)) as T
 }catch{return null}
}
function validateFlow(env:Env,value:Flow|null):value is Flow{
 return !!value&&value.origin===nativeOrigin(env)&&OPAQUE.test(value.challenge||'')&&OPAQUE.test(value.clientState||'')&&Number.isSafeInteger(value.expires)&&value.expires>now()&&value.expires<=now()+MAX_AGE&&(!value.linkUser||typeof value.linkUser==='string'&&typeof value.linkExpected==='string'&&value.linkExpected.startsWith('approval:'))
}
function queryFlow(env:Env,q:URLSearchParams):Flow|null{
 const flow:Flow={origin:q.get('native_origin')||'',challenge:q.get('native_challenge')||'',clientState:q.get('native_state')||'',expires:now()+MAX_AGE};
 return validateFlow(env,flow)?flow:null
}
async function accountById(env:Env,id:string){return env.DB.prepare('SELECT id,google_sub,email,name FROM users WHERE id=?').bind(id).first<Account>()}
async function accountByGoogle(env:Env,sub:string){return env.DB.prepare('SELECT id,google_sub,email,name FROM users WHERE google_sub=?').bind(sub).first<Account>()}
async function approvedPhoneAccount(env:Env,id:string){
 const a=await accountById(env,id);
 if(!a||!a.google_sub.startsWith('approval:'))return null;
 const member=await env.DB.prepare('SELECT user_id FROM event_members WHERE user_id=? LIMIT 1').bind(id).first<{user_id:string}>();
 return member?a:null
}
export function nativeStatus(req:Request,env:Env){
 const origin=new URL(req.url).searchParams.get('origin');
 return json({available:!!origin&&origin===nativeOrigin(env),google:true,link:true})
}
export async function beginNativeGoogle(req:Request,env:Env){
 const q=new URL(req.url).searchParams;
 if(!nativeOrigin(env))return json({error:'PKR Google connection is not enabled for this app.'},503);
 let flow:Flow|null;
 if(q.has('native_link'))flow=await unseal<Flow>(env,'link',q.get('native_link')||'');
 else flow=queryFlow(env,q);
 if(!validateFlow(env,flow))return json({error:'Invalid or expired PKR Google sign-in.'},400);
 if(q.has('native_link')&&!flow.linkUser)return json({error:'Invalid account-link request.'},400);
 const state=PREFIX+random(),googleVerifier=random();
 const next:BrowserFlow={...flow,state,googleVerifier,expires:Math.min(flow.expires,now()+MAX_AGE)};
 const params=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:new URL(req.url).origin+'/auth/callback',response_type:'code',scope:'openid email profile',state,prompt:'select_account',code_challenge:await sha(googleVerifier),code_challenge_method:'S256'});
 return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+params.toString(),await seal(env,'browser',next))
}
// Existing member must already be signed in to request linking. The ticket is
// encrypted, short-lived and tied to the Native origin and PKCE challenge.
export async function startNativeLink(req:Request,env:Env){
 if(!nativeOrigin(env))return json({error:'Google linking is not enabled.'},503);
 const authorization=req.headers.get('Authorization')||'';
 if(!authorization.startsWith('Bearer '))return json({error:'Sign in to your original PKR account first.'},401);
 const identity=await verifyJWT(authorization.slice(7),env.JWT_SECRET);
 if(!identity)return json({error:'Verify your original account first.'},401);
 const body=await req.json().catch(()=>null) as {origin?:string;challenge?:string;state?:string;confirm?:boolean}|null;
 const a=await approvedPhoneAccount(env,identity.sub);
 if(!a)return json({error:'This account is not an approved phone-only membership, or it is already linked.'},409);
 const flow:Flow={origin:body?.origin||'',challenge:body?.challenge||'',clientState:body?.state||'',expires:now()+300,linkUser:a.id,linkExpected:a.google_sub};
 if(body?.confirm!==true||!validateFlow(env,flow))return json({error:'Invalid or unconfirmed account-link request.'},400);
 const url=new URL('/auth/google',req.url);url.searchParams.set('native_link',await seal(env,'link',flow));
 return json({url:url.toString()})
}
export async function completeNativeGoogle(req:Request,env:Env){
 const q=new URL(req.url).searchParams,cookie=readState(req);
 const flow=cookie?await unseal<BrowserFlow>(env,'browser',cookie):null;
 // A malformed bridge callback must never fall through to legacy signup.
 if(!flow||!validateFlow(env,flow)||flow.state!==q.get('state')||!flow.state.startsWith(PREFIX)||!OPAQUE.test(flow.googleVerifier))return json({error:'Sign-in expired. Return to PKR and try again.'},400);
 const fail=(code:string)=>finish(flow.origin,flow.clientState,'error',code);
 if(q.get('error')||!q.get('code'))return fail('cancelled');
 if(!env.GOOGLE_CLIENT_SECRET)return fail('unavailable');
 try{
  const token=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:q.get('code')!,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:new URL(req.url).origin+'/auth/callback',grant_type:'authorization_code',code_verifier:flow.googleVerifier}),redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!token.ok)return fail('google_failed');
  const tokens=await token.json() as {access_token?:string};
  if(typeof tokens.access_token!=='string'||!tokens.access_token)return fail('google_failed');
  const info=await fetch('https://www.googleapis.com/oauth2/v2/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!info.ok)return fail('google_failed');
  const google=await info.json() as GoogleIdentity;
  if(!GOOGLE_SUB.test(google.id||'')||typeof google.email!=='string'||!google.email||google.email.length>254||google.verified_email!==true)return fail('google_failed');
  const existing=await accountByGoogle(env,google.id);
  let account:Account|null=existing;
  if(flow.linkUser){
   if(existing&&existing.id!==flow.linkUser)return fail('account_conflict');
   account=await approvedPhoneAccount(env,flow.linkUser);
   if(!account||account.google_sub!==flow.linkExpected)return fail('account_conflict')
  }
  if(!account)return fail('link_required');
  // Only successful, verified Google sign-ins allocate a database code.
  // Atomic UPDATE RETURNING at exchange ensures single-use even under races.
  const code=random();
  await env.DB.batch([
   env.DB.prepare('DELETE FROM pkr_native_oauth_codes WHERE expires_at<=unixepoch()'),
   env.DB.prepare('INSERT INTO pkr_native_oauth_codes(code_hash,origin,challenge,client_state,user_id,google_sub,google_email,link_expected_sub,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(await sha(code),flow.origin,flow.challenge,flow.clientState,account.id,google.id,google.email,flow.linkExpected||null,now()+120)
  ]);
  return finish(flow.origin,flow.clientState,'code',code)
 }catch{return fail('unavailable')}
}
export async function exchangeNativeGoogle(req:Request,env:Env){
 const origin=nativeOrigin(env);
 if(!origin)return json({error:'Google connection is not enabled.'},503);
 const body=await req.json().catch(()=>null) as {origin?:string;code?:string;verifier?:string;state?:string}|null;
 if(body?.origin!==origin||!OPAQUE.test(body.code||'')||!OPAQUE.test(body.verifier||'')||!OPAQUE.test(body.state||''))return json({error:'Invalid sign-in exchange.'},400);
 try{
  const row=await env.DB.prepare('UPDATE pkr_native_oauth_codes SET consumed_at=unixepoch() WHERE code_hash=? AND origin=? AND challenge=? AND client_state=? AND expires_at>unixepoch() AND consumed_at IS NULL RETURNING user_id,google_sub,google_email,link_expected_sub').bind(await sha(body.code!),origin,await sha(body.verifier!),body.state!).first<CodeRow>();
  if(!row)return json({error:'Sign-in expired or invalid. Try Google again.'},401);
  if(row.link_expected_sub){
   const bearer=req.headers.get('Authorization')||'';
   const identity=bearer.startsWith('Bearer ')?await verifyJWT(bearer.slice(7),env.JWT_SECRET):null;
   if(!identity||identity.sub!==row.user_id)return json({error:'Verify your original membership before linking Google.'},401);
   // Never merge accounts or reassign a Google identity. The original PKR
   // user id and all memberships and financial history remain untouched.
   const updated=await env.DB.prepare("UPDATE users SET google_sub=?,email=? WHERE id=? AND google_sub=? AND google_sub LIKE 'approval:%' AND EXISTS (SELECT 1 FROM event_members WHERE user_id=?) AND NOT EXISTS (SELECT 1 FROM users WHERE google_sub=? AND id<>?)").bind(row.google_sub,row.google_email,row.user_id,row.link_expected_sub,row.user_id,row.google_sub,row.user_id).run();
   if(updated.meta.changes!==1)return json({error:'The Google account is already linked or original membership changed. Contact your host.'},409)
  }
  const account=await accountById(env,row.user_id);
  if(!account||account.google_sub!==row.google_sub)return json({error:'Original account could not be verified.'},401);
  const token=await signJWT({sub:account.id,email:account.email,name:account.name},env.JWT_SECRET);
  const device=await issueDeviceSession(env,account.id);
  return json({token,refresh_token:device.refresh_token,expires_in:device.expires_in})
 }catch{return json({error:'Could not complete PKR sign-in. Retry Google sign-in.'},503)}
}
