// Keep the access and rotating device credentials in one SecureStore record.
// The server remains the sole authority for token validity and permissions.
export type DeviceCredentials={token:string;refreshToken:string|null;offlineScope?:string};
const validOfflineScope=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
export const validAccessToken=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v)&&v.length<=8192;
export const validRefreshToken=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function decodeCredentials(raw:string|null):DeviceCredentials|null{
 if(!raw)return null;
 if(validAccessToken(raw))return {token:raw,refreshToken:null};
 try{
  const data=JSON.parse(raw);
  if(data?.version!==1||!validAccessToken(data.token)||!(data.refreshToken===null||validRefreshToken(data.refreshToken)))return null;
  return {token:data.token,refreshToken:data.refreshToken,...(validOfflineScope(data.offlineScope)?{offlineScope:data.offlineScope}:{})};
 }catch{return null;}
}
export function encodeCredentials(record:DeviceCredentials):string{
 if(!validAccessToken(record.token)||!(record.refreshToken===null||validRefreshToken(record.refreshToken)))throw new Error('Invalid saved PKR credentials.');
 if(record.offlineScope!==undefined&&!validOfflineScope(record.offlineScope))throw new Error('Invalid offline recovery scope.');
 return JSON.stringify({version:1,...record});
}
export function isRejectedDeviceCredential(status:number,error:unknown):boolean{
 return status===401&&(error==='Your device session expired. Sign in to restore access.'||error==='Account no longer available');
}
export function parseDeviceRenewal(value:unknown):DeviceCredentials|null{
 if(!value||typeof value!=='object')return null;
 const data=value as Record<string,unknown>;
 return validAccessToken(data.token)&&validRefreshToken(data.refresh_token)?{token:data.token,refreshToken:data.refresh_token}:null;
}

// Only a renewal of the same verified sign-in may keep its recovery scope.
export function renewedCredentials(previous:DeviceCredentials,next:DeviceCredentials):DeviceCredentials{
 return {token:next.token,refreshToken:next.refreshToken,...(previous.offlineScope?{offlineScope:previous.offlineScope}:{})};
}

// A failed SecureStore acknowledgement is not proof that the new credential
// was discarded. Do not clear the session or revoke a potentially persisted
// replacement just because the local write/read-back was uncertain.
export class UnconfirmedCredentialWrite extends Error{
 constructor(){super('Could not confirm the saved device sign-in. Reopen PKR and recover your original account if necessary. Do not create a duplicate account.');this.name='UnconfirmedCredentialWrite';}
}
export async function persistCredentialsVerified(record:DeviceCredentials,write:(value:string)=>Promise<void>,read:()=>Promise<string|null>){
 const encoded=encodeCredentials(record);
 try{await write(encoded);if(await read()!==encoded)throw new UnconfirmedCredentialWrite();}
 catch{throw new UnconfirmedCredentialWrite();}
}
export function linkedCredentials(previous:DeviceCredentials|null,next:DeviceCredentials,expectedUser:string|null,verifiedUser:string){
 if(!verifiedUser||expectedUser&&(!previous||expectedUser!==verifiedUser)||!expectedUser&&previous)throw Error('The original PKR identity could not be verified.');
 return expectedUser&&previous?renewedCredentials(previous,next):{token:next.token,refreshToken:next.refreshToken};
}
