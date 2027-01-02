import type {IdentityEvidence} from './batch4-identity';
import type {PlayerAttendance} from './batch4-attendance-contract';
import type {MembershipSnapshot,MemberChange} from './batch4-membership-contract';
import {ReportingPageUnavailable,type ReportPage} from './batch4-report-pages';
import type {SeriesSnapshot,SeriesChange} from './batch4-series';
import {UnconfirmedWrite,type Receipt} from './settlement-review';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {base64url,decodePending,googleMessage,nativeCallback,parseGoogleReturn,type PendingGoogle} from './google-flow';
import {decodeCredentials,validAccessToken,validRefreshToken,isRejectedDeviceCredential,parseDeviceRenewal,renewedCredentials,persistCredentialsVerified,linkedCredentials,UnconfirmedCredentialWrite,type DeviceCredentials} from './device-credentials';
import {fetchWithDeadline,responseError,requestFailure,refreshRequiresSignIn,isAuthenticationRejection} from './transport';
import {operationArea,observeTransport} from './operational-diagnostics';
import appConfig from '../app.json';
import type {SavedGame,SavedDetail,Ledger,Leader,PaymentAction,PaymentState} from './records';
import type {LiveDetail,AuditPage,ScheduleInput} from './host-records';
import type {PaymentHistoryPage} from './payment-history-contract';
import {restoredIdentity} from './invitation-identity';
import type {PaymentReview} from './payment-review';
import {verifyApprovalQueue,type ApprovalQueue,type ApprovalRequest} from './approval-queue-contract';
import {reviewApproval as executeApprovalReview} from './approval-decision';

export type Room={
  id:string;name:string;role?:string;status?:string;member_count?:number;game_count?:number
};
export type Player={id:string;name:string;email:string;avatar_url?:string|null};
export type Game=SavedGame;
export type RoomMember={id:string;name:string;role:string;avatar_url?:string|null;joined_at?:number|null};
export type HostFeatureCapabilities={version:1;custom_tournament:boolean;coordination:boolean;advanced_tournament:boolean};
export type RoomDetail=Room&{members:RoomMember[];host_features?:HostFeatureCapabilities};
export type ClubArchiveStatus={club_id:string;status:'active'|'ended';unfinished_games:number;unresolved_transfers:number};
export type SettlementControl={reminders_enabled:boolean;game_id:string;enabled:boolean;can_manage:boolean;outstanding_count:number};
export type RsvpPlanningPolicy={rsvp_deadline_hours:number;reminder_day:boolean;reminder_soon:boolean;reminder_deadline:boolean};
export type RsvpPlanning=RsvpPlanningPolicy&{deadline_at:number|null;deadline_closed:boolean};
export type RsvpBoard={
  planning?:RsvpPlanning;
  account_bound?:boolean;my_rsvp_id?:string|null;my_name?:string;
  game:{id:string;status:string;seats:number;scheduled_at:number;location:string|null};
  event:{id:string;name:string};
  options:string[];
  responses?:{value:string;label:string;status:'yes'|'maybe'|'no'}[];
  guests:{id:string;display_name:string;arrival_option:string;status:string;
    seat_number:number|null}[];
  players:{display_name:string;seat_number:number}[];
};
export type JoinRequest={id:string;name:string;expected_member:string;phone:string;requested_at:number};

export const PRODUCTION_API='https://pkr-reloaded-worker.jeemit1.workers.dev';
export const STAGING_API='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
export const BRANDED_STAGING_API='https://api-staging.mypkr.app';
const BASE=(process.env.EXPO_PUBLIC_API_URL||'').replace(/\/$/,'');
const isStage=BASE===STAGING_API||BASE===BRANDED_STAGING_API;
// Both stage endpoints use the existing isolated stage account/session store.
// Never relabel a branded staging build as the production mobile app.
const KEY=isStage?'pkr_native_staging_session':'pkr_native_session';
const envKey=isStage?'stage':'live';
const GOOGLE_PENDING='pkr_native_google_'+envKey;
export const nativeEnvironment=isStage?'staging':BASE===PRODUCTION_API?'production':'unconfigured';
export const nativeWebOrigin=BASE===BRANDED_STAGING_API?'https://staging.mypkr.app':BASE===STAGING_API?'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev':'https://mypkr.app';
function assertBase(){
  if(BASE!==PRODUCTION_API&&!isStage)
    throw new Error('PKR API is not configured for an approved HTTPS environment.');
}
let generation=0;
let sessionQueue:Promise<unknown>=Promise.resolve();
function serialize<T>(work:()=>Promise<T>):Promise<T>{
  const next=sessionQueue.then(work,work);sessionQueue=next.catch(()=>undefined);return next;
}
const readCredentials=async()=>decodeCredentials(await SecureStore.getItemAsync(KEY));
const writeCredentials=(record:DeviceCredentials)=>persistCredentialsVerified(record,value=>SecureStore.setItemAsync(KEY,value),()=>SecureStore.getItemAsync(KEY));
export const getSession=()=>serialize(async()=>(await readCredentials())?.token??null);
// A random local scope survives token rotation, never a new sign-in. It is
// not an authentication credential and cannot grant access to the server.
export const getOfflineScope=(create=false)=>serialize(async()=>{
 const current=await readCredentials();
 if(!current)return null;
 if(current.offlineScope)return current.offlineScope;
 if(!create)return null;
 const scope=Crypto.randomUUID();
 await writeCredentials({...current,offlineScope:scope});
 return scope;
});
async function revokeCredential(credential:string|null):Promise<boolean>{
 if(!credential)return true;
 try{
  assertBase();
  const r=await fetchWithDeadline(BASE+'/auth/device-session/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:credential})},5000);
  return r.ok;
 }catch{return false;}
}
export async function setSession(jwt:string){
 if(!validAccessToken(jwt))throw new Error('PKR returned an invalid sign-in credential.');
 generation++;
 const old=await serialize(async()=>{
  const previous=await readCredentials();
  await SecureStore.deleteItemAsync(GOOGLE_PENDING);
  await writeCredentials({token:jwt,refreshToken:null});
  return previous?.refreshToken??null;
 });
 void revokeCredential(old);
}
// A recovery response may establish a session only on a signed-out device.
export async function restorePhoneSession(jwt:string,accountId:unknown){
 assertBase();if(!validAccessToken(jwt)||typeof accountId!=='string'||!accountId)throw Error('Approved account identity unavailable.');
 const epoch=generation;
 if(await serialize(readCredentials))throw Error('An existing account is saved. Recover or sign out of that account first.');
 const response=await fetchWithDeadline(BASE+'/auth/me',{headers:{Authorization:'Bearer '+jwt}},5000);
 if(!response.ok)throw Error('Restored account could not be verified.');
 const person=await response.json() as Player;
 if(!restoredIdentity(accountId,person.id))throw Error('Restored account differs from the approved identity.');
 await serialize(async()=>{
  if(epoch!==generation||await readCredentials())throw Error('The original device session changed during recovery.');
  generation++;await SecureStore.deleteItemAsync(GOOGLE_PENDING);
  await writeCredentials({token:jwt,refreshToken:null});
 });
 return person;
}
export async function clearSession():Promise<boolean>{
 generation++;
 const old=await serialize(async()=>{
  const previous=await readCredentials();
  await SecureStore.deleteItemAsync(GOOGLE_PENDING);
  await SecureStore.deleteItemAsync(KEY);
  if(await SecureStore.getItemAsync(KEY)!==null||await SecureStore.getItemAsync(GOOGLE_PENDING)!==null)throw Error('Local sign-out could not be confirmed. Recheck this device.');
  return previous?.refreshToken??null;
 });
 return revokeCredential(old);
}
class SessionExpired extends Error{}
export const isExpiredSession=(e:unknown)=>e instanceof SessionExpired;
let refreshFlight:{generation:number;token:string;promise:Promise<string>}|null=null;
let rememberFlight:{generation:number;promise:Promise<boolean>}|null=null;
// Existing installations are upgraded after a successful account load.
// The 45-day rotating credential is stored only in SecureStore.
export async function ensureApprovedDeviceSession():Promise<boolean>{
 assertBase();
 const epoch=generation;
 if(rememberFlight?.generation===epoch)return rememberFlight.promise;
 const promise=(async()=>{
  const current=await serialize(readCredentials);
  if(epoch!==generation||!current)return false;
  if(current.refreshToken)return true;
  const r=await fetchWithDeadline(BASE+'/auth/device-session/start',{method:'POST',headers:{Authorization:'Bearer '+current.token,'Content-Type':'application/json'}});
  if(!r.ok)return false;
  const data=await r.json().catch(()=>null) as {refresh_token?:unknown}|null;
  if(!validRefreshToken(data?.refresh_token))return false;
  const credential=data.refresh_token;
  let saved=false,uncertain=false;
  try{
   saved=await serialize(async()=>{
    const latest=await readCredentials();
    if(epoch!==generation||latest?.token!==current.token||latest.refreshToken)return false;
    await writeCredentials(renewedCredentials(latest,{token:current.token,refreshToken:credential}));
    return true;
   });
   return saved;
  }catch(e){uncertain=e instanceof UnconfirmedCredentialWrite;throw e;}
  finally{if(!saved&&!uncertain)void revokeCredential(credential);}
 })();
 rememberFlight={generation:epoch,promise};
 try{return await promise;}finally{if(rememberFlight?.promise===promise)rememberFlight=null;}
}
async function refreshSession(token:string,epoch:number){
 if(refreshFlight?.generation===epoch&&refreshFlight.token===token)return refreshFlight.promise;
 const promise=(async()=>{
   if(generation!==epoch)throw new SessionExpired('Your PKR session changed. Sign in again.');
   let current=await serialize(readCredentials);
   if(generation!==epoch||!current)throw new SessionExpired('Your PKR session expired.');
   if(current.token!==token)return current.token;
   // The access JWT expires after seven days; use the separately approved
   // rotating device credential when available. Never replay financial writes.
   if(current.refreshToken){
    const previous=current.refreshToken;
    const r=await fetchWithDeadline(BASE+'/auth/device-session/renew',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:previous})});
    if(r.ok){
     const renewed=parseDeviceRenewal(await r.json().catch(()=>null));
     if(!renewed)throw new Error('PKR could not verify the renewed device session. Your saved sign-in was retained. Refresh and try again.');
     let stored=false,uncertain=false;
     try{
      const result=await serialize(async()=>{
       const latest=await readCredentials();
       if(generation!==epoch||!latest||latest.token!==token||latest.refreshToken!==previous)throw new SessionExpired('Your PKR session changed.');
       await writeCredentials(renewedCredentials(latest,renewed));
       stored=true;
       return renewed.token;
      });
      return result;
     }catch(e){uncertain=e instanceof UnconfirmedCredentialWrite;throw e;}
     finally{if(!stored&&!uncertain)void revokeCredential(renewed.refreshToken);}
    }
    const error=await responseError(r);
    if(!isRejectedDeviceCredential(r.status,error))throw new Error('PKR could not verify your saved device ('+r.status+'). Your session was retained. Refresh and try again.');
    // Only an explicit server rejection can discard a device credential.
    // A still-valid access JWT may create a replacement on the next load.
    current=await serialize(async()=>{
     const latest=await readCredentials();
     if(generation!==epoch||!latest||latest.token!==token||latest.refreshToken!==previous)throw new SessionExpired('Your PKR session changed.');
     const fallback=renewedCredentials(latest,{token,refreshToken:null});
     await writeCredentials(fallback);
     return fallback;
    });
   }
   const refreshed=await fetchWithDeadline(BASE+'/auth/refresh',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
   if(!refreshed.ok){
    const error=await responseError(refreshed);
    if(refreshRequiresSignIn(refreshed.status,error))throw new SessionExpired('Your PKR session expired. Sign in again with Google or recover your existing account.');
    throw new Error('PKR could not verify your saved sign-in ('+refreshed.status+'). Your session was retained. Refresh and try again.');
   }
   const renewed=await refreshed.json().catch(()=>null) as {token?:unknown}|null;
   const newJwt=renewed?.token;
   if(!validAccessToken(newJwt))throw new Error('PKR could not verify your saved sign-in. Your session was retained. Refresh and try again.');
   return serialize(async()=>{
    if(generation!==epoch)throw new SessionExpired('Your PKR session changed.');
    const latest=await readCredentials();
    if(!latest)throw new SessionExpired('Your PKR session expired.');
    if(latest.token!==token)return latest.token;
    await writeCredentials(renewedCredentials(latest,{token:newJwt,refreshToken:latest.refreshToken}));
    return newJwt;
   });
 })();
 refreshFlight={generation:epoch,token,promise};
 try{return await promise;}finally{if(refreshFlight?.promise===promise)refreshFlight=null;}
}
export class OfflineRead extends Error {}
async function raw<T>(
  path:string,options:{method?:'GET'|'POST'|'PUT'|'PATCH'|'DELETE';body?:unknown;token?:string;retry?:boolean;gamePassword?:boolean}={}
):Promise<T>{
  assertBase();
  if(!path.startsWith('/')||path.startsWith('//'))throw Error('Invalid PKR API path');
  const epoch=generation,token=options.token===undefined?await getSession():options.token;
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  const method=options.method||'GET';
  const request=async(jwt:string|null)=>observeTransport(()=>fetchWithDeadline(BASE+path,{
    method,
    headers:{'Content-Type':'application/json',...(jwt?{Authorization:'Bearer '+jwt}:{})},
    ...(options.body!==undefined?{body:JSON.stringify(options.body)}:{})
  }),{client:'native',environment:nativeEnvironment,release:appConfig.expo.version,area:operationArea(path),method},()=>Crypto.randomUUID());
  let response=await request(token).catch(error=>{
    if(epoch!==generation)throw error;
    if(method==='GET')throw new OfflineRead('Connection lost. Showing the last checked table.');
    throw new UnconfirmedWrite(error instanceof Error?error.message:'Update not confirmed.');
  });
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  // Only replay reads after authentication renewal. A write must be
  // explicitly retried after the current server record has been checked.
  if(response.status===401&&method==='GET'&&options.retry!==false&&token&&!options.gamePassword&&isAuthenticationRejection(response.status,await responseError(response.clone()))){
    const newJwt=await refreshSession(token,epoch);
    if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
    response=await request(newJwt);
  }
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  if(response.status===503&&method==='POST'&&/^\/events\/[^/]+\/native-test-push$/.test(path)){
    const refusal=await response.clone().json().catch(()=>null);
    if(refusal?.accepted===false&&refusal.meaning==='expo_queue_accepted_not_device_delivered')return refusal as T;
  }
  if(/^\/events\/[^/]+\/reporting-page(?:\?|$)/.test(path)&&(response.status===404||response.status===413&&(await response.clone().json().catch(()=>null))?.code==='REPORT_LEGACY_REQUIRED'))throw new ReportingPageUnavailable('Versioned reporting unavailable for this scope.');
  if(!response.ok){
    const error=await responseError(response);
    if(token&&isAuthenticationRejection(response.status,error)){
      if(method!=='GET')throw new Error('PKR needs to refresh your sign-in. No update was confirmed. Refresh the saved record before retrying.');
      throw new SessionExpired('Your PKR session expired. Sign in again with Google or recover your existing account.');
    }
    const Failure=response.status>=500?(method==='GET'?OfflineRead:UnconfirmedWrite):Error;
    throw new Failure(requestFailure(response.status,error,method));
  }
  const data=await response.json().catch(()=>{const Failure=method==='GET'?Error:UnconfirmedWrite;throw new Failure('PKR returned an unreadable response. '+(method==='GET'?'Refresh and try again.':'The update was not confirmed. Refresh its current status before retrying.'));}) as T;
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  return data;
}
export async function redeemTransferCode(code:string):Promise<void>{
  const normalized=code.toUpperCase().replace(/[\s-]/g,'');
  if(!/^[A-HJ-NP-Z2-9]{16}$/.test(normalized))
    throw new Error('Enter your 16-character transfer code.');
  const result=await raw<{token:string}>('/auth/transfer/redeem',{
    method:'POST',body:{code:normalized},token:'',retry:false
  });
  if(!result.token)throw new Error('The transfer code could not be verified.');
  await setSession(result.token);
}
// Existing PKR OAuth and approved-device sessions. No cloud build service.
let googleQueue:Promise<unknown>=Promise.resolve();
function serializeGoogle<T>(work:()=>Promise<T>):Promise<T>{
 const next=googleQueue.then(work,work);googleQueue=next.catch(()=>undefined);return next
}
export function beginNativeGoogle(link=false):Promise<string>{
 return serializeGoogle(async()=>{
  assertBase();const origin=nativeCallback(nativeEnvironment);if(!origin)throw Error('This PKR build is not configured.');
  const status=await raw<{available:boolean}>('/auth/native/status?origin='+encodeURIComponent(origin),{token:'',retry:false});
  if(status.available!==true)throw Error('Google sign-in is not enabled on this PKR server yet.');
  const epoch=generation,current=await getSession();
  if(link&&!current)throw Error('Restore your original membership first.');
  if(!link&&current)throw Error('Sign out of the existing PKR account before choosing another Google account.');
  const expectedUser=link?(await getMe()).id:null;
  if(epoch!==generation||link&&!expectedUser)throw Error('Your PKR account changed.');
  const state=base64url(await Crypto.getRandomBytesAsync(32)),verifier=base64url(await Crypto.getRandomBytesAsync(32));
  const challenge=(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,verifier,{encoding:Crypto.CryptoEncoding.BASE64})).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const pending:PendingGoogle={version:1,origin,state,verifier,expires:Date.now()+600000,expectedUser};
  if(!decodePending(JSON.stringify(pending),origin))throw Error('Could not generate a secure Google sign-in request.');
  let url:string;
  if(link){
   const response=await raw<{url:string}>('/auth/native/link/start',{method:'POST',body:{origin,challenge,state,confirm:true},retry:false});
   if(typeof response.url!=='string'||!response.url.startsWith(BASE+'/auth/google?native_link=')||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(response.url.slice((BASE+'/auth/google?native_link=').length)))throw Error('PKR returned an invalid Google link.');
   url=response.url
  }else url=BASE+'/auth/google?native_origin='+encodeURIComponent(origin)+'&native_challenge='+challenge+'&native_state='+state;
  await serialize(async()=>{
   if(epoch!==generation)throw Error('Your PKR account changed.');
   await SecureStore.setItemAsync(GOOGLE_PENDING,JSON.stringify(pending))
  });
  return url
 })
}
export const isGoogleReturn=(url:string)=>{const origin=nativeCallback(nativeEnvironment);return !!origin&&url.startsWith(origin+'#')};
export function finishNativeGoogle(url:string):Promise<boolean>{
 return serializeGoogle(async()=>{
  const origin=nativeCallback(nativeEnvironment);if(!origin)return false;
  const response=parseGoogleReturn(url,origin);
  if(!response)return false;
  const epoch=generation;
  const pending=await serialize(async()=>{
   const flow=decodePending(await SecureStore.getItemAsync(GOOGLE_PENDING),origin);
   if(!flow||flow.state!==response.state||epoch!==generation)return null;
   // Ignore unrelated deep links, and do not replay a consumed exchange.
   await SecureStore.deleteItemAsync(GOOGLE_PENDING);
   return flow
  });
  if(!pending)return false;
  if(response.error!==null)throw Error(googleMessage(response.error));
  const current=await getSession();
  if(pending.expectedUser){
   if(!current||(await getMe()).id!==pending.expectedUser)throw Error('The original membership changed. Start linking again.');
  }else if(current)throw Error('The previous PKR account is still signed in.');
  if(epoch!==generation)throw Error('Your PKR account changed.');
  const result=await raw<unknown>('/auth/native/exchange',{method:'POST',body:{origin,code:response.code,verifier:pending.verifier,state:pending.state},...(pending.expectedUser?{}:{token:''}),retry:false});
  const credentials=parseDeviceRenewal(result);
  if(!credentials)throw Error('PKR returned an invalid approved-device session.');
  let stored=false,uncertain=false,oldRefresh:string|null=null;
  try{
   const person=await raw<Player>('/auth/me',{token:credentials.token,retry:false});
   if(!person?.id||typeof person.name!=='string'||pending.expectedUser&&person.id!==pending.expectedUser)throw Error('The original PKR identity could not be verified.');
   await serialize(async()=>{
    if(epoch!==generation)throw Error('Your PKR account changed.');
    const before=await readCredentials();
    if(!pending.expectedUser&&before)throw Error('The previous PKR account is still signed in.');
    oldRefresh=before?.refreshToken??null;
    await writeCredentials(linkedCredentials(before,credentials,pending.expectedUser,person.id));
    generation++;stored=true
   });
   if(oldRefresh&&oldRefresh!==credentials.refreshToken)void revokeCredential(oldRefresh);
   return true
  }catch(e){uncertain=e instanceof UnconfirmedCredentialWrite;throw e;}
  finally{if(!stored&&!uncertain)void revokeCredential(credentials.refreshToken)}
 })
}
export type NativeHostAccess={id:string;access_checked_at:number;plan:'trial'|'starter'|'pro'|'lifetime';is_active:boolean;max_groups:number|null;max_seats:number;free_game_available?:boolean;free_game_in_progress?:boolean;has_payment:boolean;plan_expires_at:number|null;billing_portal_available?:boolean};
export const getMe=()=>raw<Player&NativeHostAccess>('/auth/me');
export const getIdentityEvidence=()=>raw<IdentityEvidence>('/auth/identity-evidence');
// Read the same server-authoritative access state as web; no native purchase link or local unlock.
export const getHostAccess=()=>raw<NativeHostAccess>('/billing/plan');
export const getRooms=()=>raw<Room[]>('/events');
export const getClubArchiveStatus=(id:string)=>raw<ClubArchiveStatus>('/events/'+encodeURIComponent(id)+'/archive-status');
export const archiveClub=(id:string)=>raw<{ok:boolean;status?:string}>('/events/'+encodeURIComponent(id)+'/end',{method:'POST'});
export const reopenClub=(id:string)=>raw<{ok:boolean;status?:string}>('/events/'+encodeURIComponent(id)+'/reopen',{method:'POST'});
export const getGames=(roomId:string)=>raw<Game[]>('/events/'+encodeURIComponent(roomId)+'/games');
export const getReportPage=(roomId:string,offset:number,version:string|null)=>raw<ReportPage>('/events/'+encodeURIComponent(roomId)+'/reporting-page?offset='+offset+(version?'&version='+encodeURIComponent(version):''));
export const getSavedGame=(gameId:string)=>raw<SavedDetail>('/games/'+encodeURIComponent(gameId));
export const getRoomDetail=(roomId:string)=>raw<RoomDetail>('/events/'+encodeURIComponent(roomId));
export const getLeaders=(roomId:string)=>raw<Leader[]>('/events/'+encodeURIComponent(roomId)+'/leaderboard');
export const getRoomLedger=(roomId:string)=>raw<Ledger>('/events/'+encodeURIComponent(roomId)+'/settlement-ledger');
export const getSettlementControl=(gameId:string)=>raw<SettlementControl>('/games/'+encodeURIComponent(gameId)+'/settlement-control');
export const respondToPayment=(gameId:string,transferId:string,action:PaymentAction,review?:PaymentReview)=>raw<{ok:boolean;status:PaymentState}>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/respond',{method:'POST',body:{action,review},retry:false});
export const getPaymentHistory=(gameId:string,transferId:string,cursor?:string)=>raw<PaymentHistoryPage>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/history'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
export const getPaymentReminderHistory=(gameId:string,transferId:string)=>raw<unknown>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/reminder-history');
export const recordManagerPaid=(gameId:string,transferId:string,reason?:string,review?:PaymentReview)=>raw<{ok:boolean;status:PaymentState}>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/status',{method:'PUT',body:{status:'paid',reason,review},retry:false});
export const getRsvp=(gameId:string)=>
  raw<RsvpBoard>('/games/'+encodeURIComponent(gameId)+'/rsvp-board');
export function invitationRequest<T>(path:string,method:'GET'|'POST'='GET',body?:unknown,publicRead=false){
  if(!path.startsWith('/invitations/v1/'))return Promise.reject(Error('Invalid invitation API path'));
  return raw<T>(path,{method,body,...(publicRead?{token:'',retry:false}:{})});
}
export type NativeRsvpReceipt={ok:boolean;id?:string;edit_token?:string;account_bound?:boolean;status?:string;arrival_option?:string;seat_number?:number|null};
export const saveRsvp=(gameId:string,body:{
  display_name:string;arrival_option:string;seat_number:number|null;edit_token?:string
})=>raw<NativeRsvpReceipt>('/games/'+encodeURIComponent(gameId)+'/rsvp-board',{
  method:'POST',body
});
export async function getApprovalQueue(roomId:string,viewerId?:string):Promise<ApprovalQueue>{
 return verifyApprovalQueue(await raw<unknown>('/events/'+encodeURIComponent(roomId)+'/approval-queue'),roomId,viewerId);
}
export async function reviewApproval(roomId:string,viewerId:string,request:ApprovalRequest,approve:boolean,current?:()=>boolean):Promise<ApprovalQueue>{
 return executeApprovalReview(roomId,viewerId,request,approve,{
  read:()=>getApprovalQueue(roomId,viewerId),
  write:(path,body)=>raw<unknown>(path,{method:'POST',body,retry:false}),current
 });
}
export const getJoinRequests=(roomId:string)=>
  raw<{requests:JoinRequest[]}>('/events/'+encodeURIComponent(roomId)+'/join-requests');
export const decideJoin=(roomId:string,requestId:string,approve:boolean)=>
  raw<{ok:boolean}>('/events/'+encodeURIComponent(roomId)+
    '/join-requests/'+encodeURIComponent(requestId)+'/decision',{method:'POST',body:{approve}});
export const inviteMember=(roomId:string,display_name:string,phone:string)=>
  raw<{whatsapp_url:string}>('/events/'+encodeURIComponent(roomId)+'/phone-contacts',{
    method:'POST',body:{display_name,phone,role:'member'}
});
export const nativePushAvailability=()=>raw<{features?:{native_push?:boolean}}>('/health',{token:'',retry:false});
export const nativePushStatus=(roomId:string,token:string)=>raw<{registered:boolean}>('/events/'+encodeURIComponent(roomId)+'/native-push-status',{method:'POST',body:{token},retry:false});
export const registerNative=(roomId:string,token:string,platform:'ios'|'android')=>
  raw<{registered:boolean}>('/events/'+encodeURIComponent(roomId)+'/native-push',{
    method:'POST',body:{token,platform}
});
export const unregisterNative=(roomId:string,token:string)=>
  raw<{ok:boolean}>('/events/'+encodeURIComponent(roomId)+'/native-push',{
    method:'DELETE',body:{token}
});
export const testNative=(roomId:string,token:string)=>
  raw<{accepted:boolean;meaning:string}>('/events/'+encodeURIComponent(roomId)+'/native-test-push',{
    method:'POST',body:{token}
});
const safeKey=(v:string)=>Array.from(v).map(c=>c.codePointAt(0)!.toString(16)).join('_');
export const nativeRsvpKey=(gameId:string,memberId:string)=>'pkr_rsvp_'+envKey+'.'+safeKey(memberId)+'.'+safeKey(gameId);
export const nativeOptInKey=(roomId:string,memberId:string)=>'pkr_alerts_'+envKey+'.'+safeKey(memberId)+'.'+safeKey(roomId);
export const nativeDeviceKey='pkr_native_device_token_'+envKey;

export const getLiveGame=(id:string)=>raw<LiveDetail>('/games/'+encodeURIComponent(id));
export const getSeries=(id:string)=>raw<SeriesSnapshot>('/games/'+encodeURIComponent(id)+'/series');
export const rescheduleSeries=(id:string,version:string,minutes:number,changes:SeriesChange[])=>raw<{ok:boolean;changes:SeriesChange[];series:SeriesSnapshot}>('/games/'+encodeURIComponent(id)+'/series/reschedule',{method:'POST',body:{version,minutes,changes},retry:false});
export const createGame=(roomId:string,body:ScheduleInput)=>raw<Game>('/events/'+encodeURIComponent(roomId)+'/games',{method:'POST',body,retry:false});
export const startGame=(id:string,password:string)=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/start',{method:'POST',body:{password},retry:false,gamePassword:true});
export const updateBuyin=(id:string,userId:string,body:{count:number;total:number;expected_count:number;expected_total:number;expected_revision?:number})=>raw<{ok:boolean;buy_ins:number;buy_in_total:number;revision?:number}>('/games/'+encodeURIComponent(id)+'/buyin/'+encodeURIComponent(userId),{method:'PUT',body,retry:false});
export const updateCashout=(id:string,userId:string,body:{cashout:number|null;expected_cashout:number|null;expected_revision?:number})=>raw<{ok:boolean;cashout:number|null;revision?:number}>('/games/'+encodeURIComponent(id)+'/cashout/'+encodeURIComponent(userId),{method:'PUT',body,retry:false});
export const syncCashSeat=(id:string,userId:string,body:{seat_number:number;expected_revision:number;before:[number,number,number|null];after:[number,number,number|null]})=>raw<{ok:boolean;revision:number}>('/games/'+encodeURIComponent(id)+'/cash-seat-sync/'+encodeURIComponent(userId),{method:'PUT',body,retry:false});
export const assignSeat=(id:string,body:{display_name:string;seat_number:number|null;user_id?:string;expected_seat_number?:number|null})=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/seat',{method:'POST',body,retry:false});
export const removeSeat=(id:string,userId:string,expected_seat_number:number|null)=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/seat/'+encodeURIComponent(userId),{method:'DELETE',body:{expected_seat_number},retry:false});
export const getActorHistory=(id:string,offset=0)=>raw<AuditPage>('/games/'+encodeURIComponent(id)+'/change-history?kind=actions&offset='+offset);
export type Notice={id:string;event_id:string;category:string;kind:string;title:string;body:string;target:string|null;read_at:number|null;actioned_at:number|null;created_at:number};
export type NoticeCategory='game'|'rsvp'|'results'|'payment'|'host';
export type NoticePreferences={available:boolean;preferences:{category:NoticeCategory;enabled:boolean}[]};
export type QuietHours={start_hour:number;end_hour:number;timezone:string};
export const getNotices=(roomId:string)=>raw<{items:Notice[];unread:number;available:boolean}>('/notifications?event_id='+encodeURIComponent(roomId));
export const markNoticeRead=(id:string)=>raw<{ok:boolean}>('/notifications/'+encodeURIComponent(id),{method:'PATCH',body:{action:'read'}});
export const archiveNotice=(id:string)=>raw<{ok:boolean}>('/notifications/'+encodeURIComponent(id),{method:'PATCH',body:{action:'actioned'},retry:false});
export const getNotificationDeliveryPolicy=(roomId:string)=>raw<unknown>('/notifications/delivery-policy?event_id='+encodeURIComponent(roomId));
export const getNotificationDeliveryReport=(roomId:string)=>raw<unknown>('/notifications/delivery-report?event_id='+encodeURIComponent(roomId));
export const getNoticePreferences=(roomId:string)=>raw<NoticePreferences>('/notifications/preferences?event_id='+encodeURIComponent(roomId));
export const saveNoticePreference=(roomId:string,category:NoticeCategory,enabled:boolean)=>raw<{ok:boolean}>('/notifications/preferences',{method:'PUT',body:{event_id:roomId,category,enabled},retry:false});
export const getQuietHours=(roomId:string)=>raw<{available:boolean;quiet:QuietHours|null}>('/notifications/quiet-hours?event_id='+encodeURIComponent(roomId));
export const saveQuietHours=(roomId:string,body:{enabled:boolean;start_hour?:number;end_hour?:number;timezone?:string})=>raw<{ok:boolean}>('/notifications/quiet-hours',{method:'PUT',body:{event_id:roomId,...body},retry:false});

export type NativeHand={id:string;game_id:string;hand_no:number;dealer_seat:number;sb_seat:number;bb_seat:number;straddle?:number;nominal_small_blind?:number;nominal_big_blind?:number;nominal_ante?:number;nominal_ante_mode?:'big_blind_first';tournament_stage?:number;mode:string;voided:number;board:string[];pot_chips:number;actions:{id:string;user_id:string|null;display_name:string;street:string;action:string;chips:number}[];result:{id?:string;winner_name:string;pot_chips?:number;pot_winners?:unknown[];uncalled_returns?:unknown[]}|null};
export type StackBaseline={enabled:boolean;confirmed:boolean;players:{user_id:string;display_name:string;seat_number:number;opening_chips?:number}[]};
export type TournamentState={game_id?:string;status:string;current_level:number;level_started_at:number|null;paused_elapsed:number;starting_chips:number;buy_in_amount:number;rebuy_allowed:number;rebuy_levels:number;addon_allowed:number;addon_chips:number;total_chips_in_play:number};
export type TournamentReview={late_registration_cutoff?:number;state:TournamentState|null;levels:{is_break?:number;level_num:number;small_blind:number;big_blind:number;ante?:number;duration_secs:number}[];rebuys:{id:string;player_name:string;type:string;amount_paid:number;chips?:number;created_at?:number}[];eliminations:{id?:string;player_name:string;finishing_position:number;eliminated_at?:number}[];prize_pool_cents:number|null;payouts:{position?:number;amount?:number}[];payout_error:string|null};
const gamePath=(id:string)=>'/games/'+encodeURIComponent(id);
const handPath=(id:string,h:string)=>gamePath(id)+'/hands/'+encodeURIComponent(h);
export const closeSavedCash=(id:string,expected:ReturnType<typeof import('./game-tools-logic').reviewedCashClose>,key:string)=>raw<Receipt>(gamePath(id)+'/settle-saved',{method:'POST',body:{expected,idempotency_key:key},retry:false});
export const getHands=(id:string)=>raw<NativeHand[]>(gamePath(id)+'/hands?limit=20');
export const startHand=(id:string,body:{dealer_seat:number;sb_seat:number;bb_seat:number;mode:'full'|'manual';straddle:number;expected_hand_no:number;nominal_small_blind?:number;nominal_big_blind?:number;nominal_ante?:number;nominal_ante_mode?:'big_blind_first'})=>raw<{id:string}>(gamePath(id)+'/hands',{method:'POST',body,retry:false});
export const saveHandBoard=(id:string,h:string,board:string[],expected_board:string[])=>raw<{ok:boolean}>(handPath(id,h)+'/board',{method:'PUT',body:{board,expected_board},retry:false});
export const addHandAction=(id:string,h:string,body:{user_id:string;display_name:string;street:string;action:string;chips:number;expected_last_action_id:string|null})=>raw<{ok:boolean}>(handPath(id,h)+'/actions',{method:'POST',body,retry:false});
export const syncOfflineStart=(id:string,body:{client_hand_id:string;expected_hand_no:number;expected_capacity:number;expected_roster:import('./offline-hand').HandRoster[];dealer_seat:number;sb_seat:number;bb_seat:number;straddle:0|1;nominal_small_blind?:number;nominal_big_blind?:number;nominal_ante?:number;nominal_ante_mode?:'big_blind_first';opening_stacks:[string,number,number][];previous_hand_id?:string;previous_result_id?:string;expected_tournament_entries_revision?:string;tournament_hand_stage?:import('./hand-stage').HandStage;tournament_eliminations?:import('./tournament-hand-transition').ObservedElimination[];tournament_entry_policy?:import('./tournament-entry-observations').TournamentEntryPolicy;tournament_entry_prefix?:import('./tournament-entry-observations').ObservedTournamentEntry[];tournament_entries?:import('./tournament-entry-observations').ObservedTournamentEntry[];cash_before?:import('./cash-hand-transition').CashRow[];cash_rebuys?:import('./cash-hand-transition').ObservedRebuy[];cash_seat_moves?:import('./cash-hand-transition').SeatMove[];cash_guests?:import('./cash-hand-transition').ObservedGuest[];tournament_guests?:import('./cash-hand-transition').ObservedGuest[];tournament_guest_terms?:import('./cash-hand-transition').TournamentGuestTerms;tournament_late_registration?:true;tournament_guest_cutoff?:number})=>raw<{ok:boolean;hand_id:string}>(gamePath(id)+'/offline-hand-start',{method:'POST',body,retry:false});
export const syncOfflineResult=(id:string,h:string,body:ReturnType<typeof import('./offline-hand').observedContext>&{client_result_id:string;expected_capacity:number;expected_dealer:number;expected_sb:number;expected_bb:number;expected_straddle:0|1;nominal_small_blind?:number;nominal_big_blind?:number;nominal_ante?:number;nominal_ante_mode?:'big_blind_first';opening_stacks:[string,number,number][];winner_choices:string[][]})=>raw<{ok:boolean;result_id:string}>(handPath(id,h)+'/offline-result',{method:'POST',body,retry:false});
export const syncOfflineTournamentFinish=(id:string,h:string,body:{expected_hand_no:number;expected_capacity:number;expected_result_id:string;expected_tournament_entries_revision:string;expected_roster:import('./offline-hand').HandRoster[];survivor_user_id:string;tournament_eliminations:import('./tournament-hand-transition').ObservedElimination[];tournament_entry_prefix?:import('./tournament-entry-observations').ObservedTournamentEntry[]})=>raw<{ok:boolean;result_id:string;survivor_user_id:string;elimination_ids:string[]}>(handPath(id,h)+'/offline-tournament-finish',{method:'POST',body,retry:false});
export const syncObservedAction=(id:string,h:string,body:ReturnType<typeof import('./offline-hand').observedContext>&{client_action_id:string;user_id:string;display_name:string;street:string;action:string;chips:number})=>raw<{ok:boolean}>(handPath(id,h)+'/actions',{method:'POST',body,retry:false});
export const syncObservedBoard=(id:string,h:string,body:ReturnType<typeof import('./offline-hand').observedContext>&{board:string[]})=>raw<{ok:boolean}>(handPath(id,h)+'/offline-board',{method:'PUT',body,retry:false});
export const reviewPots=(id:string,h:string)=>raw<import('./game-tools-logic').PotReview>(handPath(id,h)+'/review-pots');
export const saveHandWinner=(id:string,h:string,body:{winner_name:string;winner_user_id?:string;pot_winners?:unknown;split_pot?:boolean;expected_pot_chips:number;expected_last_action_id:string|null})=>raw<{ok:boolean}>(handPath(id,h)+'/result',{method:'POST',body,retry:false});
export const getStackBaseline=(id:string,h:string)=>raw<StackBaseline>(handPath(id,h)+'/stack-baseline');
export const confirmOpeningStacks=(id:string,h:string,opening_stacks:unknown)=>raw<{ok:boolean}>(handPath(id,h)+'/confirm-stacks',{method:'POST',body:{verified:true,opening_stacks},retry:false});
export const auditHandStacks=(id:string,h:string)=>raw<{ok:boolean;audit:{stacks:{display_name:string;closing_chips:number}[];opening_total:number;closing_total:number;unsettled_pot_chips:number}}>(handPath(id,h)+'/audit-stacks',{method:'POST',body:{},retry:false});
export const getTournament=(id:string)=>raw<TournamentReview>(gamePath(id)+'/tournament');
export const getLateRegistrationPolicy=(id:string)=>raw<{enabled:boolean;cutoff:number;editable:boolean;max_level:number}>(gamePath(id)+'/tournament/registration-policy');
export const saveLateRegistrationPolicy=(id:string,cutoff:number)=>raw<{ok:boolean;cutoff:number}>(gamePath(id)+'/tournament/registration-policy',{method:'POST',body:{cutoff},retry:false});
export const changeTournament=(id:string,action:'start'|'pause'|'next-level',state:TournamentState)=>raw<{ok:boolean}>(gamePath(id)+'/tournament/'+action,{method:'POST',body:{expected_status:state.status,expected_level:state.current_level,expected_started_at:state.level_started_at??null},retry:false});
export const reconcileOfflineClock=(id:string,body:ReturnType<typeof import('./offline-clock').clockReconcileBody>)=>raw<{ok:boolean;current_level:number;paused_elapsed:number;level_started_at:number}>(gamePath(id)+'/tournament/clock-reconcile',{method:'PUT',body,retry:false});
export const tournamentRebuy=(id:string,body:{idempotency_key:string;player_name:string;type:'rebuy'|'addon';chips:number;amount_paid:number})=>raw<{ok:boolean}>(gamePath(id)+'/tournament/rebuy',{method:'POST',body,retry:false});
export const tournamentEliminate=(id:string,player_name:string)=>raw<{ok:boolean}>(gamePath(id)+'/tournament/eliminate',{method:'POST',body:{player_name},retry:false});

export type DeletionRequest={id:string;status:'requested'|'processing'|'completed'|'cancelled';requested_at:number;updated_at:number};
export const getDeletionRequest=()=>raw<{request:DeletionRequest|null}>('/auth/account/deletion');
export const requestAccountDeletion=()=>raw<{request:DeletionRequest;note:string}>('/auth/account/deletion',{method:'POST',body:{confirm:'DELETE MY ACCOUNT'},retry:false});

import type {DatePoll,PollInput,Waitlist,RequestKind,RequestList,RequestStatus,Season,SeasonInput,SeasonResult} from './planning-records';
const clubPath=(id:string)=>'/events/'+encodeURIComponent(id);
const pollPath=(id:string,pollId:string)=>clubPath(id)+'/date-polls/'+encodeURIComponent(pollId);
export const getDatePolls=(id:string)=>raw<{polls:DatePoll[]}>(clubPath(id)+'/date-polls');
export const createDatePoll=(id:string,body:PollInput)=>raw<{ok:boolean;id:string}>(clubPath(id)+'/date-polls',{method:'POST',body,retry:false});
export const voteDatePoll=(id:string,pollId:string,option_index:number)=>raw<{ok:boolean;option_index:number}>(pollPath(id,pollId)+'/vote',{method:'PUT',body:{option_index},retry:false});
export const closeDatePoll=(id:string,pollId:string,selected_index:number|null)=>raw<{ok:boolean;winning_date:number|null}>(pollPath(id,pollId)+'/close',{method:'POST',body:{selected_index},retry:false});
export const getWaitlist=(id:string)=>raw<Waitlist>(gamePath(id)+'/waitlist');
export const joinWaitlist=(id:string)=>raw<{ok:boolean}>(gamePath(id)+'/waitlist',{method:'POST',body:{},retry:false});
export const leaveWaitlist=(id:string)=>raw<{ok:boolean}>(gamePath(id)+'/waitlist',{method:'DELETE',retry:false});
export const offerWaitlist=(id:string)=>raw<{ok:boolean;offered:boolean;note:string}>(gamePath(id)+'/waitlist/offer-next',{method:'POST',body:{},retry:false});
export const getMemberRequests=(id:string)=>raw<RequestList>(gamePath(id)+'/member-requests');
export const sendMemberRequest=(id:string,kind:RequestKind,note:string)=>raw<{ok:boolean;id:string}>(gamePath(id)+'/member-requests',{method:'POST',body:{kind,note},retry:false});
export const decideMemberRequest=(id:string,requestId:string,status:Exclude<RequestStatus,'pending'>)=>raw<{ok:boolean;status:RequestStatus}>(gamePath(id)+'/member-requests/'+encodeURIComponent(requestId),{method:'PUT',body:{status},retry:false});
export const getSeasons=(id:string)=>raw<{seasons:Season[]}>(clubPath(id)+'/seasons');
export const createSeason=(id:string,body:SeasonInput)=>raw<{ok:boolean;id:string}>(clubPath(id)+'/seasons',{method:'POST',body,retry:false});
export const getSeasonResult=(id:string,seasonId:string)=>raw<SeasonResult>(clubPath(id)+'/seasons/'+encodeURIComponent(seasonId)+'/standings');

import type {TournamentPresetConfig,TournamentPreset,TournamentReview as NativeTournamentReview} from './tournament-records';
const nativeTournamentPath=(id:string)=>gamePath(id)+'/tournament/native-';
export const getNativeTournamentReview=(id:string)=>raw<NativeTournamentReview>(nativeTournamentPath(id)+'review');
export const saveNativeTournamentSetup=(id:string,review_id:string,config:TournamentPresetConfig)=>raw<{ok:boolean}>(nativeTournamentPath(id)+'setup',{method:'POST',body:{review_id,config},retry:false});
export const saveNativeTournamentSeat=(id:string,review_id:string,user_id:string,seat_number:number)=>raw<{ok:boolean}>(nativeTournamentPath(id)+'seat',{method:'POST',body:{review_id,user_id,seat_number},retry:false});
export const saveNativeTournamentEntry=(id:string,review_id:string,user_id:string,registered:boolean)=>raw<{ok:boolean}>(nativeTournamentPath(id)+'entry',{method:'POST',body:{review_id,user_id,registered},retry:false});
export const closeNativeTournament=(id:string,review_id:string,idempotency_key:string)=>raw<Receipt>(nativeTournamentPath(id)+'close',{method:'POST',body:{review_id,idempotency_key},retry:false});
export const getTournamentPresets=(id:string)=>raw<{presets:TournamentPreset[]}>(clubPath(id)+'/tournament-presets');
export const saveTournamentPreset=(id:string,name:string,config:TournamentPresetConfig)=>raw<{ok:boolean;id:string}>(clubPath(id)+'/tournament-presets',{method:'POST',body:{name,config},retry:false});
export const deleteTournamentPreset=(id:string,preset:string)=>raw<{ok:boolean}>(clubPath(id)+'/tournament-presets/'+encodeURIComponent(preset),{method:'DELETE',retry:false});

import type {Profile} from './club-tools';
const profilePath=(room:string)=>'/events/'+encodeURIComponent(room)+'/profiles';
export const profiles=(room:string)=>raw<{profiles:Profile[]}>(profilePath(room));
export const putProfile=(room:string,p:Profile)=>raw<{ok:boolean;profile:Profile}>(profilePath(room),{method:'PUT',body:{...p,expected_updated_at:p.updated_at},retry:false});
export const broadcast=(game:string,reminders_enabled:boolean)=>raw<{ok:boolean;push_accepted:number;recipients_without_accepted_push:number}>(gamePath(game)+'/settlement-control/broadcast',{method:'POST',body:{reminders_enabled},retry:false});
export const reminders=(game:string,enabled:boolean)=>raw<{ok:boolean;reminders_enabled:boolean}>(gamePath(game)+'/settlement-control/reminders',{method:'PUT',body:{enabled},retry:false});
export const reopenCash=(game:string,token:string)=>raw<{ok:boolean;game_id:string}>(gamePath(game)+'/reopen-reviewed',{method:'POST',body:{results_token:token},retry:false});

export type AccountDashboardLayout='command'|'live';
export type AccountDashboardRecord={event_id:string;layout:AccountDashboardLayout;updated_at?:number};
export const getDashboardLayout=(roomId:string)=>raw<AccountDashboardRecord>('/events/'+encodeURIComponent(roomId)+'/dashboard-layout');
export const putDashboardLayout=(roomId:string,layout:AccountDashboardLayout)=>raw<AccountDashboardRecord>('/events/'+encodeURIComponent(roomId)+'/dashboard-layout',{method:'PUT',body:{layout},retry:false});
export const getPushRegistrations=(roomId:string)=>raw<{members:{user_id:string;device_count:number}[];definition:string}>('/events/'+encodeURIComponent(roomId)+'/push-registrations');

// Reuse existing authorised payment routes; never automatically retry financial writes.
export const recordManagerPaymentStatus=(gameId:string,transferId:string,status:'owed'|'paid'|'not_received',reason?:string,review?:PaymentReview)=>
 raw<{ok:boolean;status:PaymentState}>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/status',{method:'PUT',body:{status,reason,review},retry:false});
export const bulkManagerPaymentStatus=(gameId:string,ids:string[],status:'owed'|'paid',reason?:string,reviews?:Array<PaymentReview|undefined>)=>
 raw<{ok:boolean;status:PaymentState;updated:number}>('/games/'+encodeURIComponent(gameId)+'/transfers/bulk-status',{method:'POST',body:{ids,status,reason,reviews},retry:false});
export const getPrivatePaymentContacts=(roomId:string)=>raw<{contacts:{user_id?:string|null;phone:string;status:string}[]}>('/events/'+encodeURIComponent(roomId)+'/phone-contacts');

export type HostPlanningRecord={event_id:string;kind:string;revision:number;updated_at:number|null;data:unknown};
export const getHostPlanning=(roomId:string,kind:'templates'|'chips')=>raw<HostPlanningRecord>('/events/'+encodeURIComponent(roomId)+'/host-planning/'+kind);
export const saveHostPlanning=(roomId:string,kind:'templates'|'chips',expected_revision:number,data:unknown)=>raw<HostPlanningRecord>('/events/'+encodeURIComponent(roomId)+'/host-planning/'+kind,{method:'PUT',body:{expected_revision,data},retry:false});

export const setRsvpPolicy=(gameId:string,policy:RsvpPlanningPolicy)=>raw<{ok:boolean;planning:RsvpPlanning}>('/games/'+encodeURIComponent(gameId)+'/rsvp-policy',{method:'PUT',body:policy,retry:false});

// Isolated native pre-game desk only. Existing gameplay API exports above
// remain unchanged. These writes are never automatically retried.
export const getNativePreGame=(id:string)=>raw<import('./native-pregame-records').PreGameDetail>(gamePath(id));
export const editNativePreGame=(id:string,body:Partial<import('./native-pregame-records').SessionEdit>)=>raw<import('./native-pregame-records').PreGameDetail>(gamePath(id),{method:'PUT',body,retry:false});
export const saveNativePreGameChoices=(id:string,body:import('./native-pregame-records').Choices)=>raw<import('./native-pregame-records').Choices&{ok:boolean}>(gamePath(id)+'/rsvp-arrivals',{method:'PUT',body,retry:false});

// Historical review/import only: explicit host authority, no financial
// transfer creation, no automatic replay of a POST.
export const getNativeHistoricalDetail=(gameId:string)=>raw<import('./native-history').HistoryDetail>(gamePath(gameId));
export const getNativeHistory=(roomId:string)=>raw<import('./native-history').HistoryGame[]>('/events/'+encodeURIComponent(roomId)+'/history');
export const previewNativeHistory=(roomId:string,session:import('./native-history').HistoricalInput)=>raw<import('./native-history').HistoricalPreview>('/events/'+encodeURIComponent(roomId)+'/historical-imports/preview',{method:'POST',body:session,retry:false});
export const importNativeHistory=(roomId:string,session:import('./native-history').HistoricalInput,preview_hash:string)=>raw<{ok:boolean;game_id:string;already_imported:boolean}>('/events/'+encodeURIComponent(roomId)+'/historical-imports',{method:'POST',body:{session,preview_hash,confirm:'IMPORT_REVIEWED_HISTORY'},retry:false});

export const nativePlayerNames=(room:string)=>raw<import('./native-player-admin').HistoryName[]>('/events/'+encodeURIComponent(room)+'/players');
export const nativeHistoryLinks=(room:string)=>raw<{merges:import('./native-player-admin').HistoryLink[]}>('/events/'+encodeURIComponent(room)+'/players/merges');
export const nativeHiddenNames=(room:string)=>raw<{hidden_names:string[]}>('/events/'+encodeURIComponent(room)+'/historical-player-visibility');
export const nativeLinkHistories=(room:string,from:Leader,to:Leader)=>raw<{ok:boolean;merge:import('./native-player-admin').HistoryLink;leaders:Leader[]}>('/events/'+encodeURIComponent(room)+'/players/merge',{method:'POST',body:{from_user_id:from.user_id,to_user_id:to.user_id,from_games:from.games_played,to_games:to.games_played,from_net:from.total_net,to_net:to.total_net,confirm_same_person:true},retry:false});
export const nativeUndoHistory=(room:string,from:string)=>raw<{ok:boolean;leaders:Leader[]}>('/events/'+encodeURIComponent(room)+'/players/merge/'+encodeURIComponent(from),{method:'DELETE',retry:false});
export const nativeSetHistoryVisibility=(room:string,name:string,hidden:boolean)=>raw<{hidden_names:string[]}>('/events/'+encodeURIComponent(room)+'/historical-player-visibility',{method:'PUT',body:{name,hidden},retry:false});
export const nativeRemoveMember=(room:string,member:string)=>raw<{ok:boolean}>('/events/'+encodeURIComponent(room)+'/members/'+encodeURIComponent(member),{method:'DELETE',retry:false});
export const getPlayerAttendance=(room:string,player:string)=>raw<PlayerAttendance>('/events/'+encodeURIComponent(room)+'/player-attendance/'+encodeURIComponent(player));
export const getMembershipLifecycle=(room:string)=>raw<MembershipSnapshot>('/events/'+encodeURIComponent(room)+'/member-lifecycle');
export const changeMembership=(room:string,user:string,change:MemberChange)=>raw<{ok:boolean;request_id:string}>('/events/'+encodeURIComponent(room)+'/member-lifecycle/'+encodeURIComponent(user),{method:'POST',body:{...change,confirm:true},retry:false});

// Optional native club-expense desk; existing transport remains unchanged.
export const getNativeExpenses=(room:string)=>raw<import('./native-club-experience-records').ClubExpenseList>(clubPath(room)+'/shared-expenses');
export const proposeNativeExpense=(room:string,body:import('./native-club-experience-records').ExpenseProposal)=>raw<{ok:boolean;id:string}>(clubPath(room)+'/shared-expenses',{method:'POST',body,retry:false});
export const respondNativeExpense=(room:string,id:string,status:'accepted'|'declined')=>raw<{ok:boolean;status:'accepted'|'declined'}>(clubPath(room)+'/shared-expenses/'+encodeURIComponent(id)+'/respond',{method:'PUT',body:{status},retry:false});
export const cancelNativeExpense=(room:string,id:string)=>raw<{ok:boolean}>(clubPath(room)+'/shared-expenses/'+encodeURIComponent(id)+'/cancel',{method:'POST',retry:false});

export type ClubMealChoice='standard'|'vegetarian'|'none';
export type ClubAnnouncement={id:string;event_id:string;title:string;message:string;created_at:number};
export type ClubMeal={id:string;event_id:string;scheduled_at:number;location:string|null;my_choice:ClubMealChoice|null;counts?:{standard:number;vegetarian:number;none:number}};
export type ClubCoordination={event_id:string;member_id:string;manager:boolean;announcements:ClubAnnouncement[];meals:ClubMeal[]};

const coordinationPath=(id:string)=>'/events/'+encodeURIComponent(id)+'/coordination';
export const getClubCoordination=(id:string)=>raw<ClubCoordination>(coordinationPath(id));
export const publishClubAnnouncement=(id:string,title:string,message:string)=>raw<{ok:boolean;id:string}>(coordinationPath(id)+'/announcements',{method:'POST',body:{title,message},retry:false});
export const withdrawClubAnnouncement=(id:string,announcement:string)=>raw<{ok:boolean;id:string}>(coordinationPath(id)+'/announcements/'+encodeURIComponent(announcement)+'/withdraw',{method:'POST',retry:false});
export const saveClubMeal=(id:string,game:string,choice:ClubMealChoice|null,expected:ClubMealChoice|null)=>raw<{ok:boolean;game_id:string;choice:ClubMealChoice|null}>(coordinationPath(id)+'/meals/'+encodeURIComponent(game),{method:'PUT',body:{choice,expected},retry:false});

export const getTournamentCreateCapabilities=(id:string)=>raw<{event_id:string;version:number;atomic_configuration:boolean}>(clubPath(id)+'/tournament-create-capabilities');

const advancedTournamentPath=(event:string,game:string)=>'/events/'+encodeURIComponent(event)+'/games/'+encodeURIComponent(game)+'/advanced-tournament';
export const getAdvancedTournament=(event:string,game:string)=>raw<unknown>(advancedTournamentPath(event,game));
export const writeAdvancedTournament=(event:string,game:string,expected_revision:number,command:unknown)=>raw<{ok:boolean;revision:number}>(advancedTournamentPath(event,game),{method:'PUT',body:{expected_revision,command},retry:false});
export const writeAdvancedClock=(event:string,game:string,expected_revision:number,command:unknown)=>raw<{ok:boolean;clock:unknown}>(advancedTournamentPath(event,game)+'/clock',{method:'PUT',body:{expected_revision,command},retry:false});
