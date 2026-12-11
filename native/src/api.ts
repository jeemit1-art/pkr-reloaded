import * as SecureStore from 'expo-secure-store';
import {fetchWithDeadline,responseError,requestFailure,refreshRequiresSignIn,isAuthenticationRejection} from './transport';
import type {SavedGame,SavedDetail,Ledger,Leader,PaymentAction,PaymentState} from './records';
import type {LiveDetail,AuditPage,ScheduleInput} from './host-records';

export type Room={
  id:string;name:string;role?:string;status?:string;member_count?:number;game_count?:number
};
export type Player={id:string;name:string;email:string;avatar_url?:string|null};
export type Game=SavedGame;
export type RoomMember={id:string;name:string;role:string;avatar_url?:string|null};
export type RoomDetail=Room&{members:RoomMember[]};
export type SettlementControl={game_id:string;enabled:boolean;can_manage:boolean;outstanding_count:number};
export type RsvpBoard={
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
const BASE=(process.env.EXPO_PUBLIC_API_URL||'').replace(/\/$/,'');
const KEY=BASE===STAGING_API?'pkr_native_staging_session':'pkr_native_session';
const envKey=BASE===STAGING_API?'stage':'live';
export const nativeEnvironment=BASE===STAGING_API?'staging':BASE===PRODUCTION_API?'production':'unconfigured';
export const nativeWebOrigin=BASE===STAGING_API?'https://pkr-reloaded-git-codex-pkr-unified-f830c3-jeemit1-arts-projects.vercel.app':'https://mypkr.app';
function assertBase(){
  if(BASE!==PRODUCTION_API&&BASE!==STAGING_API)
    throw new Error('PKR API is not configured for an approved HTTPS environment.');
}
let generation=0;
let sessionQueue:Promise<unknown>=Promise.resolve();
function serialize<T>(work:()=>Promise<T>):Promise<T>{
  const next=sessionQueue.then(work,work);sessionQueue=next.catch(()=>undefined);return next;
}
export const getSession=()=>serialize(()=>SecureStore.getItemAsync(KEY));
export const setSession=(jwt:string)=>{
  generation++;return serialize(()=>SecureStore.setItemAsync(KEY,jwt));
};
export const clearSession=()=>{
  generation++;return serialize(()=>SecureStore.deleteItemAsync(KEY));
};
class SessionExpired extends Error{}
export const isExpiredSession=(e:unknown)=>e instanceof SessionExpired;
let refreshFlight:{generation:number;token:string;promise:Promise<string>}|null=null;
async function refreshSession(token:string,epoch:number){
 if(refreshFlight?.generation===epoch&&refreshFlight.token===token)return refreshFlight.promise;
 const promise=(async()=>{
   if(generation!==epoch)throw new SessionExpired('Your PKR session changed. Sign in again.');
   const current=await getSession();
   if(generation!==epoch||!current)throw new SessionExpired('Your PKR session expired.');
   if(current!==token)return current;
   // Temporary connectivity, capacity or non-JSON gateway failures must not
   // delete an approved member's existing SecureStore credential.
   const refreshed=await fetchWithDeadline(BASE+'/auth/refresh',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
   if(!refreshed.ok){
    const error=await responseError(refreshed);
    if(refreshRequiresSignIn(refreshed.status,error))throw new SessionExpired('Your PKR session expired. Restore access with a new code.');
    throw new Error('PKR could not verify your saved sign-in ('+refreshed.status+'). Your session was retained. Refresh and try again.');
   }
   const renewed=await refreshed.json().catch(()=>null) as {token?:unknown}|null;
   const newJwt=renewed?.token;
   if(typeof newJwt!=='string'||!newJwt)throw new Error('PKR could not verify your saved sign-in. Your session was retained. Refresh and try again.');
   return serialize(async()=>{
    if(generation!==epoch)throw new SessionExpired('Your PKR session changed.');
    const latest=await SecureStore.getItemAsync(KEY);
    if(!latest)throw new SessionExpired('Your PKR session expired.');
    if(latest!==token)return latest;
    await SecureStore.setItemAsync(KEY,newJwt);return newJwt;
   });
 })();
 refreshFlight={generation:epoch,token,promise};
 try{return await promise;}finally{if(refreshFlight?.promise===promise)refreshFlight=null;}
}
async function raw<T>(
  path:string,options:{method?:'GET'|'POST'|'PUT'|'PATCH'|'DELETE';body?:unknown;token?:string;retry?:boolean;gamePassword?:boolean}={}
):Promise<T>{
  assertBase();
  if(!path.startsWith('/')||path.startsWith('//'))throw Error('Invalid PKR API path');
  const epoch=generation,token=options.token===undefined?await getSession():options.token;
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  const method=options.method||'GET';
  const request=async(jwt:string|null)=>fetchWithDeadline(BASE+path,{
    method,
    headers:{'Content-Type':'application/json',...(jwt?{Authorization:'Bearer '+jwt}:{})},
    ...(options.body!==undefined?{body:JSON.stringify(options.body)}:{})
  });
  let response=await request(token);
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  // Only replay reads after authentication renewal. A write must be
  // explicitly retried after the current server record has been checked.
  if(response.status===401&&method==='GET'&&options.retry!==false&&token&&!options.gamePassword){
    const newJwt=await refreshSession(token,epoch);
    if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
    response=await request(newJwt);
  }
  if(epoch!==generation)throw new SessionExpired('Your PKR session changed.');
  if(!response.ok){
    const error=await responseError(response);
    if(token&&isAuthenticationRejection(response.status,error))throw new SessionExpired('Your PKR session expired. Restore access with a new code.');
    throw new Error(requestFailure(response.status,error,method));
  }
  const data=await response.json().catch(()=>{throw new Error('PKR returned an unreadable response. '+(method==='GET'?'Refresh and try again.':'The update was not confirmed. Refresh its current status before retrying.'));}) as T;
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
export const getMe=()=>raw<Player>('/auth/me');
export const getRooms=()=>raw<Room[]>('/events');
export const getGames=(roomId:string)=>raw<Game[]>('/events/'+encodeURIComponent(roomId)+'/games');
export const getSavedGame=(gameId:string)=>raw<SavedDetail>('/games/'+encodeURIComponent(gameId));
export const getRoomDetail=(roomId:string)=>raw<RoomDetail>('/events/'+encodeURIComponent(roomId));
export const getLeaders=(roomId:string)=>raw<Leader[]>('/events/'+encodeURIComponent(roomId)+'/leaderboard');
export const getRoomLedger=(roomId:string)=>raw<Ledger>('/events/'+encodeURIComponent(roomId)+'/settlement-ledger');
export const getSettlementControl=(gameId:string)=>raw<SettlementControl>('/games/'+encodeURIComponent(gameId)+'/settlement-control');
export const respondToPayment=(gameId:string,transferId:string,action:PaymentAction)=>raw<{ok:boolean;status:PaymentState}>('/games/'+encodeURIComponent(gameId)+'/transfers/'+encodeURIComponent(transferId)+'/respond',{method:'POST',body:{action}});
export const getRsvp=(gameId:string)=>
  raw<RsvpBoard>('/games/'+encodeURIComponent(gameId)+'/rsvp-board');
export const saveRsvp=(gameId:string,body:{
  display_name:string;arrival_option:string;seat_number:number|null;edit_token?:string
})=>raw<{ok:boolean;edit_token?:string}>('/games/'+encodeURIComponent(gameId)+'/rsvp-board',{
  method:'POST',body
});
export const getJoinRequests=(roomId:string)=>
  raw<{requests:JoinRequest[]}>('/events/'+encodeURIComponent(roomId)+'/join-requests');
export const decideJoin=(roomId:string,requestId:string,approve:boolean)=>
  raw<{ok:boolean}>('/events/'+encodeURIComponent(roomId)+
    '/join-requests/'+encodeURIComponent(requestId)+'/decision',{method:'POST',body:{approve}});
export const inviteMember=(roomId:string,display_name:string,phone:string)=>
  raw<{whatsapp_url:string}>('/events/'+encodeURIComponent(roomId)+'/phone-contacts',{
    method:'POST',body:{display_name,phone,role:'member'}
});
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
export const createGame=(roomId:string,body:ScheduleInput)=>raw<Game>('/events/'+encodeURIComponent(roomId)+'/games',{method:'POST',body,retry:false});
export const startGame=(id:string,password:string)=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/start',{method:'POST',body:{password},retry:false,gamePassword:true});
export const updateBuyin=(id:string,userId:string,body:{count:number;total:number;expected_count:number;expected_total:number;expected_revision?:number})=>raw<{ok:boolean;buy_ins:number;buy_in_total:number;revision?:number}>('/games/'+encodeURIComponent(id)+'/buyin/'+encodeURIComponent(userId),{method:'PUT',body,retry:false});
export const updateCashout=(id:string,userId:string,body:{cashout:number|null;expected_cashout:number|null;expected_revision?:number})=>raw<{ok:boolean;cashout:number|null;revision?:number}>('/games/'+encodeURIComponent(id)+'/cashout/'+encodeURIComponent(userId),{method:'PUT',body,retry:false});
export const assignSeat=(id:string,body:{display_name:string;seat_number:number|null;user_id?:string;expected_seat_number?:number|null})=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/seat',{method:'POST',body,retry:false});
export const removeSeat=(id:string,userId:string,expected_seat_number:number|null)=>raw<{ok:boolean}>('/games/'+encodeURIComponent(id)+'/seat/'+encodeURIComponent(userId),{method:'DELETE',body:{expected_seat_number},retry:false});
export const getActorHistory=(id:string,offset=0)=>raw<AuditPage>('/games/'+encodeURIComponent(id)+'/change-history?kind=actions&offset='+offset);
export type Notice={id:string;event_id:string;category:string;kind:string;title:string;body:string;target:string|null;read_at:number|null;actioned_at:number|null;created_at:number};
export type NoticeCategory='game'|'rsvp'|'results'|'payment'|'host';
export type NoticePreferences={available:boolean;preferences:{category:NoticeCategory;enabled:boolean}[]};
export type QuietHours={start_hour:number;end_hour:number;timezone:string};
export const getNotices=(roomId:string)=>raw<{items:Notice[];unread:number;available:boolean}>('/notifications?event_id='+encodeURIComponent(roomId));
export const markNoticeRead=(id:string)=>raw<{ok:boolean}>('/notifications/'+encodeURIComponent(id),{method:'PATCH',body:{action:'read'}});
export const getNoticePreferences=(roomId:string)=>raw<NoticePreferences>('/notifications/preferences?event_id='+encodeURIComponent(roomId));
export const saveNoticePreference=(roomId:string,category:NoticeCategory,enabled:boolean)=>raw<{ok:boolean}>('/notifications/preferences',{method:'PUT',body:{event_id:roomId,category,enabled},retry:false});
export const getQuietHours=(roomId:string)=>raw<{available:boolean;quiet:QuietHours|null}>('/notifications/quiet-hours?event_id='+encodeURIComponent(roomId));
export const saveQuietHours=(roomId:string,body:{enabled:boolean;start_hour?:number;end_hour?:number;timezone?:string})=>raw<{ok:boolean}>('/notifications/quiet-hours',{method:'PUT',body:{event_id:roomId,...body},retry:false});
