import type {InvitationHistory} from './invitation-lifecycle';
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


import {invitationRequest,nativeEnvironment,nativeWebOrigin} from './api';
const PREFIX='/invitations/v1';
export const inviteApi={
 phoneRequest:(token:string,device_claim:string,display_name:string)=>invitationRequest<PhoneClaimResult>(PREFIX+'/phone/'+encodeURIComponent(token)+'/request','POST',{device_claim,display_name,confirm:'USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT'},true),
 phoneComplete:(token:string,device_claim:string)=>invitationRequest<PhoneClaimResult>(PREFIX+'/phone/'+encodeURIComponent(token)+'/complete','POST',{device_claim},true),
 capabilities:()=>invitationRequest<{enabled:boolean}>(PREFIX+'/capabilities','GET',undefined,true),
 preview:(token:string)=>invitationRequest<InvitePreview>(PREFIX+'/preview/'+encodeURIComponent(token),'GET',undefined,true),
 claim:(token:string,accept=false,review?:ClaimReview)=>invitationRequest<InviteClaim>(PREFIX+'/claim/'+encodeURIComponent(token),accept?'POST':'GET',accept&&review?{review}:undefined),
 quickJoin:(id:string)=>invitationRequest<QuickJoinStatus>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/quick-join'),
 changeQuickJoin:(id:string,action:'ensure'|'disable'|'rotate',expected_id?:string|null)=>invitationRequest<QuickJoinStatus>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/quick-join','POST',{action,expected_id}),
 centre:(id:string)=>invitationRequest<InvitationCentreData>(PREFIX+'/clubs/'+encodeURIComponent(id)),
 create:(id:string,invitations:InviteCreate[])=>invitationRequest<{results:ShareInvite[]}>(PREFIX+'/clubs/'+encodeURIComponent(id),'POST',{invitations}),
 hostAction:(id:string,invite:string,action:'share'|'revoke'|'decide'|'reissue'|'resend'|'phone-decision',body?:unknown)=>invitationRequest<ShareInvite&PkrAction>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/'+encodeURIComponent(invite)+'/'+action,'POST',body||{}),
 history:(id:string,invitation:string)=>invitationRequest<InvitationHistory>(PREFIX+'/clubs/'+encodeURIComponent(id)+'/'+encodeURIComponent(invitation)+'/history'),
 inbox:()=>invitationRequest<Inbox>(PREFIX+'/my-invitations'),
 inboxClaim:(id:string,review?:ClaimReview)=>invitationRequest<InviteClaim>(PREFIX+'/my-invitations/'+encodeURIComponent(id),review?'POST':'GET',review?{review}:undefined),
 homeAttendance:(roomId:string)=>invitationRequest<unknown>(PREFIX+'/clubs/'+encodeURIComponent(roomId)+'/home-attendance'),
 myGames:()=>invitationRequest<{viewer_id:string;games:GuestGameUpdate[]}>(PREFIX+'/my-games'),
 game:(id:string)=>invitationRequest<GuestGameData>(PREFIX+'/games/'+encodeURIComponent(id)),
 respond:(id:string,arrival_option:string,seat_number:number|null)=>invitationRequest<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/rsvp','POST',{arrival_option,seat_number}),
 waitlist:(id:string,action:'join'|'withdraw')=>invitationRequest<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/waitlist','POST',{action}),
 revokeAccess:(id:string,user_id:string)=>invitationRequest<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/revoke-access','POST',{user_id}),
 matchRsvp:(id:string,user_id:string,rsvp_id:string)=>invitationRequest<PkrAction>(PREFIX+'/games/'+encodeURIComponent(id)+'/match-rsvp','POST',{user_id,rsvp_id,confirm:'MATCH_VERIFIED_PLAYER'}),
};
type PkrAction={ok:boolean;status?:string};
export function invitationToken(input:string,environment=nativeEnvironment):string|null{
 const value=input.trim();
 if(environment==='unconfigured')return null;
 if(/^[a-f0-9]{64}$/.test(value))return value;
 const scheme=environment==='staging'?'pkr-test':'pkr';
 const exact=new RegExp('^'+scheme+'://invite/([a-f0-9]{64})$').exec(value);
 if(exact)return exact[1];
 try{const u=new URL(value);const origins=environment==='staging'?['https://staging.mypkr.app','https://pkr-reloaded-frontend-staging.jeemit1.workers.dev']:['https://mypkr.app'];if(!origins.includes(u.origin)||u.username||u.password||u.search||u.hash)return null;return /^\/invitations\/accept\/([a-f0-9]{64})$/.exec(u.pathname)?.[1]||null}catch{return null}
}
export const invitationQrUrl=(token:string)=>nativeWebOrigin+'/invitations/qr#'+token;

// A fresh authenticated read must agree with the visible card before submitting.
export async function acceptInboxInvitation(accountId:string,item:Inbox['items'][number]):Promise<InviteClaim>{
 if(!item.actionable||item.status!=='not_requested'||item.link_state!=='active'||item.revoked_at||item.expires_at<=Date.now()/1000)throw Error('This invitation is no longer available. Refresh.');
 const before=await inviteApi.inboxClaim(item.id),i=before.invitation;
 if(before.viewer_id!==accountId||before.status!=='not_requested'||!i||i.id!==item.id||i.event_id!==item.event_id||i.game_id!==item.game_id||i.scope!==item.scope||i.club!==item.club||i.audience!=='account'||i.recipient_id&&i.recipient_id!==accountId||i.state!=='active'||item.role&&i.role!==item.role)throw Error('The invitation or account changed. Refresh and review again.');
 const result=await inviteApi.inboxClaim(item.id,{viewer_id:accountId,invitation_id:item.id});
 if(result.viewer_id!==accountId||result.status!=='accepted'||!result.access||result.access.event_id!==item.event_id||result.access.game_id!==item.game_id)throw Error('Acceptance could not be confirmed. Refresh your inbox.');
 return result;
}
