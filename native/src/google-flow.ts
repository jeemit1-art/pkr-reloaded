// Pure native return validation: no network, credentials or SDK imports.
export type NativeEnvironment='staging'|'production'|'unconfigured';
export const nativeCallback=(environment:NativeEnvironment)=>environment==='staging'?'app.mypkr.mobile.staging://oauth/complete':environment==='production'?'app.mypkr.mobile://oauth/complete':null;
const opaque=/^[A-Za-z0-9_-]{43}$/;
export type PendingGoogle={version:1;origin:string;state:string;verifier:string;expires:number;expectedUser:string|null};
export type GoogleReturn={state:string;code:string;error:null}|{state:string;code:null;error:string};
const errors:Record<string,string>={cancelled:'Google sign-in was cancelled. Try again.',google_failed:'Google could not verify this account. Try again.',link_required:'No existing PKR account is linked to that Google account. Recover your original membership once, then link Google from Account settings.',account_conflict:'This Google account belongs to a different PKR profile, or your membership changed. Contact your host; do not create another profile.',unavailable:'PKR Google sign-in is temporarily unavailable.'};
export function googleMessage(value:string){return Object.prototype.hasOwnProperty.call(errors,value)?errors[value]:'Google sign-in was not completed.'}
export function base64url(bytes:Uint8Array){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
 let result='',bits=0,buffer=0;
 for(const byte of bytes){buffer=(buffer<<8)|byte;bits+=8;while(bits>=6){bits-=6;result+=alphabet[(buffer>>bits)&63]}}
 if(bits)result+=alphabet[(buffer<<(6-bits))&63];
 return result
}
export function decodePending(raw:string|null,origin:string,now=Date.now()):PendingGoogle|null{
 if(!raw||raw.length>2048)return null;
 try{
  const p=JSON.parse(raw);
  if(p?.version!==1||p.origin!==origin||typeof p.state!=='string'||!opaque.test(p.state)||typeof p.verifier!=='string'||!opaque.test(p.verifier)||!Number.isSafeInteger(p.expires)||p.expires<=now||p.expires>now+600000||!(p.expectedUser===null||typeof p.expectedUser==='string'&&p.expectedUser.length>0&&p.expectedUser.length<=256))return null;
  return p as PendingGoogle
 }catch{return null}
}
export function parseGoogleReturn(url:string,origin:string):GoogleReturn|null{
 if(url.length>1024||!url.startsWith(origin+'#'))return null;
 const match=/^pkr_google_state=([A-Za-z0-9_-]{43})&pkr_google_(code|error)=([A-Za-z0-9_-]{1,64})$/.exec(url.slice(origin.length+1));
 if(!match)return null;
 const [,state,kind,value]=match;
 if(kind==='code')return opaque.test(value)?{state,code:value,error:null}:null;
 return {state,code:null,error:value}
}
