// Existing server OAuth only. No provider credentials, new identity system,
// cross-origin session transfer or unrestricted return URL.
import {api,getToken,hasApprovedDeviceCredential,saveToken} from '@domain/api';
const intentKey='pkr-clean-google-intent-v1';
const configOrigin=process.env.NEXT_PUBLIC_PKR_GOOGLE_RETURN_ORIGIN||'';
const localApis=['http://127.0.0.1:8787','http://localhost:8787'];
const localFronts=['http://127.0.0.1:3000','http://localhost:3000'];
const stagingApis=['https://api-staging.mypkr.app','https://pkr-reloaded-worker-staging.jeemit1.workers.dev'];
const stagingFronts=['https://staging.mypkr.app','https://pkr-reloaded-frontend-staging.jeemit1.workers.dev'];
const invitation=/^\/invitations\/accept\/[a-f0-9]{64}$/;
const guest=/^\/invited-games\/[A-Za-z0-9_-]{1,128}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const id=/^[A-Za-z0-9_-]{1,128}$/;
const maxAge=10*60*1000;
type Intent={started:number;origin:string;apiOrigin:string;callbackPath:string;target:string};
type Account={id:string;name:string;email:string};
export const safeGoogleTarget=(raw:string|null)=>raw&&(invitation.test(raw)||guest.test(raw))?raw:'/';
export function googleConfig(){
 if(typeof window==='undefined'||!configOrigin||window.location.origin!==configOrigin)return null;
 try{
  const login=new URL(api.auth.loginUrl());
  if(login.pathname!=='/auth/google'||login.search||login.hash||login.username||login.password)return null;
  if(!(localFronts.includes(configOrigin)&&localApis.includes(login.origin)||stagingFronts.includes(configOrigin)&&stagingApis.includes(login.origin)))return null;
  return {origin:configOrigin,apiOrigin:login.origin,login};
 }catch{return null}
}
function ensureEmpty(){if(getToken()||hasApprovedDeviceCredential())throw Error('A saved account or device credential is already present. Sign out of the original account explicitly before starting a different Google sign-in.')}
export function startGoogle(target:string){
 const config=googleConfig();if(!config)throw Error('Google sign-in is not configured for this review origin.');
 ensureEmpty();
 const safe=safeGoogleTarget(target),callbackPath=invitation.test(safe)?safe:'/dashboard';
 const intent:Intent={started:Date.now(),origin:config.origin,apiOrigin:config.apiOrigin,callbackPath,target:safe};
 sessionStorage.setItem(intentKey,JSON.stringify(intent));
 if(sessionStorage.getItem(intentKey)!==JSON.stringify(intent))throw Error('This browser cannot retain the private sign-in request.');
 if(invitation.test(safe))config.login.searchParams.set('returnTo',safe);
 window.location.assign(config.login.href);
}
export type GoogleArrival={kind:'normal'}|{kind:'error';message:string;target:string}|{kind:'code';code:string;intent:Intent};
function checkedIntent(raw:string|null):Intent|null{
 const config=googleConfig();if(!raw||!config)return null;
 try{
  const i=JSON.parse(raw) as Intent,age=Date.now()-i.started;
  if(!i||i.origin!==config.origin||i.apiOrigin!==config.apiOrigin||!Number.isSafeInteger(i.started)||age<0||age>maxAge||typeof i.target!=='string'||safeGoogleTarget(i.target)!==i.target||i.callbackPath!==(invitation.test(i.target)?i.target:'/dashboard'))return null;
  return i;
 }catch{return null}
}
export function takeGoogleArrival():GoogleArrival{
 const url=new URL(window.location.href);
 if(!url.searchParams.has('code')&&!url.searchParams.has('error'))return {kind:'normal'};
 const codes=url.searchParams.getAll('code'),errors=url.searchParams.getAll('error');
 const knownPath=url.pathname==='/'||url.pathname==='/dashboard'||invitation.test(url.pathname);
 // Remove provider codes/errors and all other query values before any network
 // request, children mount, or account data render. Never keep a code in storage.
 window.history.replaceState(window.history.state,'',url.pathname);
 let intent:Intent|null=null;
 try{intent=checkedIntent(sessionStorage.getItem(intentKey));sessionStorage.removeItem(intentKey)}catch{}
 const target=intent?.target||'/';
 const failure=(message:string):GoogleArrival=>({kind:'error',message,target});
 if(!knownPath||!intent)return failure('This Google return does not match an active private sign-in request in this browser. Start sign-in again.');
 if(errors.length===1&&codes.length===0&&url.pathname==='/')return failure('Google sign-in did not complete. Your existing account and saved records have not been changed. Start sign-in again.');
 if(errors.length||codes.length!==1||!uuid.test(codes[0])||url.pathname!==intent.callbackPath||url.hash||Array.from(url.searchParams.keys()).some(k=>k!=='code'))return failure('The Google return could not be verified. Start a fresh sign-in.');
 try{ensureEmpty()}catch{return failure('A saved account or device credential is already present. This sign-in will not replace it.')}
 return {kind:'code',code:codes[0],intent};
}
export async function redeemGoogle(arrival:Extract<GoogleArrival,{kind:'code'}>,active:()=>boolean):Promise<Account>{
 const config=googleConfig(),i=arrival.intent;
 if(!config||i.origin!==config.origin||i.apiOrigin!==config.apiOrigin||Date.now()-i.started>maxAge)throw Error('The private sign-in request has expired. Start again.');
 ensureEmpty();
 const endpoint=new URL('/auth/token',config.apiOrigin);endpoint.searchParams.set('code',arrival.code);
 // This is the existing one-time server exchange; a provider cookie alone is
 // never accepted as proof of the returned account in the clean workspace.
 const options:RequestInit={method:'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'};
 const response=await fetch(endpoint.href,options);
 if(!response.ok)throw Error('The private login code is invalid, expired or already used. Start Google sign-in again.');
 const result:unknown=await response.json();
 const token=(result as {token?:unknown}|null)?.token;
 if(typeof token!=='string'||!token||token.length>16384||/[^A-Za-z0-9._~-]/.test(token))throw Error('The server did not return a valid account credential.');
 if(!active())throw Error('Sign-in screen closed.');
 ensureEmpty();
 const verified=await fetch(new URL('/auth/me',config.apiOrigin).href,{...options,headers:{Authorization:'Bearer '+token}});
 if(!verified.ok)throw Error('The returned account could not be verified. Start sign-in again.');
 const account=await verified.json() as Account;
 if(!account||typeof account.id!=='string'||!id.test(account.id)||typeof account.name!=='string'||!account.name.trim()||account.name.length>300||typeof account.email!=='string'||!account.email||account.email.length>254)throw Error('The original Google account identity could not be verified.');
 if(!active())throw Error('Sign-in screen closed.');
 ensureEmpty();
 saveToken(token);
 if(getToken()!==token)throw Error('The verified session could not be saved.');
 return {id:account.id,name:account.name,email:account.email};
}
