import type {InvitationHistory} from './invitation-lifecycle';
import {restoredIdentity} from './invitation-identity';
import {notifyClubMutation} from './club-refresh';
export type QuickJoinStatus={event_id:string;id:string|null;enabled:boolean;url:string|null;pending:number};
export type InviteScope='club'|'game'|'both';
export type InviteAudience='account'|'email'|'phone'|'group';
export type InvitationItem={id:string;event_id:string;game_id:string|null;club:string;scope:InviteScope;role:'member'|'cohost';audience:InviteAudience;recipient?:string;recipient_id?:string|null;masked_phone?:string;recipient_email?:string;scheduled_at:number|null;expires_at:number;state:string;accepted:number;max_uses:number;share_count:number;created_at:number;checked_at?:number;remaining_seconds?:number;replace_allowed?:boolean;quick_join?:boolean};
export type InviteCreate={scope:InviteScope;game_id?:string|null;role:'member'|'cohost';audience:InviteAudience;recipient_id?:string;recipient_name?:string;email?:string;phone?:string;max_uses?:number;expires_hours?:number;request_id:string};
export type ShareInvite={ok:boolean;request_id?:string;invitation?:InvitationItem;url?:string;message?:string;whatsapp_url?:string;email?:string|null;error?:string};
export type Claim={invitation_id:string;user_id:string;status:string;player:string;email:string;scope:InviteScope;game_id:string|null;recipient_name:string};
export type InvitationCentreData={event_id?:string;club?:string;unlinked:{id:string;game_id:string;display_name:string;status:string;seat_number:number|null;source:'modern'|'legacy'}[];guest_accounts:{game_id:string;id:string;name:string}[];phone_claims:{invitation_id:string;requested_name:string;recovery:number;status:string;scope:InviteScope;game_id:string|null;recipient_name:string}[];items:InvitationItem[];members:{id:string;name:string;role:string}[];games:{id:string;scheduled_at:number;status:string;location:string|null;seats:number}[];claims:Claim[];activity:{invitation_id:string;action:string;created_at:number}[];attendance:{game_id:string;user_id:string;id:string;display_name:string;status:string;choice_value:string;seat_number:number|null}[]};
export type InvitePreview={club:string;scope:InviteScope;scheduled_at:number|null;state:string;expires_at:number;checked_at?:number;remaining_seconds?:number;accepted?:number;max_uses?:number;requires_sign_in:boolean;phone_claim_supported?:boolean;approval_required:boolean;quick_join?:boolean};
export type PhoneClaimResult={status:string;account_id?:string;token?:string;access?:InviteAccess;error?:string};
export type InviteAccess={event_id:string;game_id:string|null;club_access:boolean;game_access:boolean;role:string;destination:'club'|'game'|null};
export type ClaimReview={viewer_id:string;invitation_id:string};
export type InviteClaim={status:string;viewer_id?:string;existing_access?:InviteAccess|null;access?:InviteAccess|null;invitation?:InvitationItem};
export type GuestGame={id:string;event_id:string;club:string;scheduled_at:number;status:string;location?:string|null;notes?:string|null;seats?:number};
export type GuestGameUpdate=GuestGame&{waitlist_status:string|null;waitlist_expires_at:number|null;checked_at:number};
export type GuestGameData={game:GuestGame;planning?:{deadline_at:number|null;deadline_closed:boolean;rsvp_deadline_hours:number;reminder_day:boolean;reminder_soon:boolean;reminder_deadline:boolean};club_access:boolean;choices:{value:string;label:string;status:'yes'|'no'|'maybe'}[];mine:{id:string;display_name:string;status:string;arrival_option:string;seat_number:number|null}|null;available:number;occupied:number[];waitlist:{status:string;expires_at:number|null;position?:number|null}|null;result:{display_name:string;seat_number:number|null;buy_in_total:number|null;cashout:number|null;net:number|null}|null;transfers:{id:string;direction:'pay'|'receive';amount:number;status:string}[]};
export type Inbox={viewer_id?:string;complete?:boolean;items:{id:string;event_id:string;game_id:string|null;club:string;scope:InviteScope;scheduled_at:number|null;status:string;expires_at:number;revoked_at:number|null;link_state?:string;role?:'member'|'cohost';actionable?:boolean}[]};
export const scopeText=(scope:InviteScope)=>scope==='club'?'Club membership':scope==='game'?'One game only':'Club and game';
export const inviteDate=(value:number|null|undefined)=>value?new Date(value*1000).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'}):'';
export const absoluteInviteDate=(value:number|null|undefined)=>typeof value==='number'&&Number.isSafeInteger(value)?new Date(value*1000).toLocaleString('en-AU',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZone:'Australia/Brisbane',timeZoneName:'short'}):'Not recorded';
export const displayMoney=(value:number|null|undefined)=>typeof value==='number'?new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(value/100):'Not recorded';

import {getToken,renewApprovedDevice,saveToken,rememberApprovedDevice,clearToken,hasApprovedDeviceCredential} from './api';
const ORIGIN=process.env.NEXT_PUBLIC_API_URL||'http://localhost:8787';
const PREFIX='/invitations/v1';
export class InvitationError extends Error{constructor(message:string,public status:number,public code?:string){super(message)}}
async function call<T>(path:string,method='GET',body?:unknown,auth=true,retry=true):Promise<T>{
 const token=auth?getToken():null;
 const response=await fetch(ORIGIN+path,{method,cache:'no-store',credentials:auth?'include':'omit',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await response.json().catch(()=>null);
 if(response.status===401&&auth&&retry&&hasApprovedDeviceCredential()&&await renewApprovedDevice())return call<T>(path,method,body,auth,false);
 if(!response.ok)throw new InvitationError(data?.error||'PKR could not confirm this request. Check your connection and retry.',response.status,data?.code);
 notifyClubMutation(path,method);return data as T;
}
export const inviteApi={
 phoneRequest:(token:string,device_claim:string,display_name:string)=>call<PhoneClaimResult>(PREFIX+'/phone/'+encodeURIComponent(token)+'/request','POST',{device_claim,display_name,confirm:'USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT'},false),
 phoneComplete:(token:string,device_claim:string)=>call<PhoneClaimResult>(PREFIX+'/phone/'+encodeURIComponent(token)+'/complete','POST',{device_claim},false),
 capabilities:()=>call<{enabled:boolean}>(PREFIX+'/capabilities','GET',undefined,false),
 preview:(token:string)=>call<InvitePreview>(PREFIX+'/preview/'+encodeURIComponent(token),'GET',undefined,false),
 me:()=>call<{id:string;name:string;email:string}>('/auth/me'),
 claim:(token:string,accept=false,review?:ClaimReview)=>call<InviteClaim>(PREFIX+'/claim/'+encodeURIComponent(token),accept?'POST':'GET',accept&&review?{review}:undefined),
 quickJoin:(id:string)=>call<QuickJoinStatus>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/quick-join'),
 changeQuickJoin:(id:string,action:'ensure'|'disable'|'rotate',expected_id?:string|null)=>call<QuickJoinStatus>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/quick-join','POST',{action,expected_id}),
 centre:(id:string)=>call<InvitationCentreData>(PREFIX+'/clubs/'+encodeURIComponent(id)),
 create:(id:string,invitations:InviteCreate[])=>call<{results:ShareInvite[]}>(PREFIX+'/clubs/'+encodeURIComponent(id),'POST',{invitations}),
 hostAction:(id:string,invite:string,action:'share'|'revoke'|'decide'|'reissue'|'resend'|'phone-decision',body?:unknown)=>call<ShareInvite&PkrAction>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/'+encodeURIComponent(invite)+'/'+action,'POST',body||{}),
 history:(id:string,invitation:string)=>call<InvitationHistory>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/'+encodeURIComponent(invitation)+'/history'),
 inbox:()=>call<Inbox>(PREFIX+'/my-invitations'),
 inboxClaim:(id:string,review?:ClaimReview)=>call<InviteClaim>(PREFIX+'/my-invitations/'+encodeURIComponent(id),review?'POST':'GET',review?{review}:undefined),
 homeAttendance:(roomId:string)=>call<unknown>(PREFIX+'/clubs/'+encodeURIComponent(roomId)+'/home-attendance'),
 myGames:()=>call<{viewer_id:string;games:GuestGameUpdate[]}>(PREFIX+'/my-games'),
 game:(id:string)=>call<GuestGameData>(PREFIX+'/games/'+encodeURIComponent(id)),
 respond:(id:string,arrival_option:string,seat_number:number|null)=>call<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/rsvp','POST',{arrival_option,seat_number}),
 waitlist:(id:string,action:'join'|'withdraw')=>call<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/waitlist','POST',{action}),
 revokeAccess:(id:string,user_id:string)=>call<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/revoke-access','POST',{user_id}),
 matchRsvp:(id:string,user_id:string,rsvp_id:string)=>call<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/match-rsvp','POST',{user_id,rsvp_id,confirm:'MATCH_VERIFIED_PLAYER'}),
};
type PkrAction={ok:boolean;status?:string};
export function invitationToken(input:string):string|null{
 try{const value=input.trim();if(/^[a-f0-9]{64}$/.test(value))return value;const u=new URL(value);const allowed=new Set([window.location.origin,'https://mypkr.app','https://staging.mypkr.app','https://pkr-reloaded-frontend-staging.jeemit1.workers.dev']);if(u.protocol!=='https:'||!allowed.has(u.origin)||u.username||u.password||u.search||u.hash)return null;
 return /^\/invitations\/accept\/([a-f0-9]{64})$/.exec(u.pathname)?.[1]||null}catch{return null}
}
export async function exchangeInvitationCode(code:string){const result=await call<{token:string}>('/auth/token?code='+encodeURIComponent(code),'GET',undefined,false);if(!result.token)throw Error('Sign-in could not be confirmed.');saveToken(result.token);void rememberApprovedDevice().catch(()=>{});}
export function invitationLogin(token:string){return ORIGIN+'/auth/google?returnTo='+encodeURIComponent('/invitations/accept/'+token)}
export async function switchInvitationAccount(token:string){try{await call('/auth/logout','POST',{})}finally{clearToken();window.location.assign(invitationLogin(token))}}

export async function finishPhoneInvitation(token:string,accountId:unknown){
 const noExisting=()=>{if(getToken()||hasApprovedDeviceCredential())throw Error('A saved PKR account is already present. Restore that original account instead of replacing it.')};
 noExisting();if(typeof token!=='string'||!token||typeof accountId!=='string'||!accountId)throw Error('Approved account identity unavailable.');
 const result=await fetch(ORIGIN+'/auth/me',{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit'});
 if(!result.ok)throw Error('The restored account could not be verified.');
 const person=await result.json() as {id:string;name:string;email:string};
 if(!restoredIdentity(accountId,person.id))throw Error('The restored account differs from the approved identity. Contact your host.');
 noExisting();saveToken(token);return person;
}

// A fresh authenticated read must agree with the visible card before submitting.
export async function acceptInboxInvitation(accountId:string,item:Inbox['items'][number]):Promise<InviteClaim>{
 if(!item.actionable||item.status!=='not_requested'||item.link_state!=='active'||item.revoked_at||item.expires_at<=Date.now()/1000)throw Error('This invitation is no longer available. Refresh.');
 const before=await inviteApi.inboxClaim(item.id),i=before.invitation;
 if(before.viewer_id!==accountId||before.status!=='not_requested'||!i||i.id!==item.id||i.event_id!==item.event_id||i.game_id!==item.game_id||i.scope!==item.scope||i.club!==item.club||i.audience!=='account'||i.recipient_id&&i.recipient_id!==accountId||i.state!=='active'||item.role&&i.role!==item.role)throw Error('The invitation or account changed. Refresh and review again.');
 const result=await inviteApi.inboxClaim(item.id,{viewer_id:accountId,invitation_id:item.id});
 if(result.viewer_id!==accountId||result.status!=='accepted'||!result.access||result.access.event_id!==item.event_id||result.access.game_id!==item.game_id)throw Error('Acceptance could not be confirmed. Refresh your inbox.');
 return result;
}
