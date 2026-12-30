import type {Env} from './types';
import {invitationConfigurationReady} from './host-feature-release';
import {linkState} from './invitation-lifecycle';
import {recoverOriginalToken} from './invitation-link-restore';
import {generateId} from './middleware';
import {phoneLookup,randomToken,normalizeMobile,encryptPhone,maskMobile,decryptPhone} from './phone-security';
import {sendPushToAccount,sendPushToModerators} from './push';
import {rsvpDeadlineGuard,publicGamePolicy} from './game-planning-policy';
export type Scope='club'|'game'|'both';
export type Audience='account'|'email'|'phone'|'group';
export type InviteRow={request_key:string;token_hash:string;id:string;event_id:string;game_id:string|null;issued_by:string;scope:Scope;role:'member'|'cohost';audience:Audience;recipient_id:string|null;recipient_email:string|null;recipient_phone_cipher:string|null;recipient_name:string;expires_at:number;revoked_at:number|null;share_count:number;last_shared_at:number|null;created_at:number;max_uses:number;event_name:string;game_status:string|null;event_status:string;scheduled_at:number|null;accepted:number};
export type ReplyConfig={times:string[];answers:{value:string;label:string;status:'yes'|'no'|'maybe'}[]};
const now=()=>Math.floor(Date.now()/1000);
export const tokenPattern=/^[0-9a-f]{64}$/;
export const safeId=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
export const openGame=(status:string|null)=>status==='scheduled'||status==='lobby';
export const error=(message:string,code:string,status=400)=>({status,body:{error:message,code}});
export async function invitationsReady(env:Env){
 if(!invitationConfigurationReady(env))return false;
 try{return (await env.DB.prepare('SELECT enabled FROM pkr_invitation_policy WHERE id=1').first<{enabled:number}>())?.enabled===1}catch{return false}
}
export const invitationSelect="SELECT i.*,e.name AS event_name,e.status AS event_status,g.status AS game_status,g.scheduled_at,(SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status='accepted') AS accepted FROM pkr_invitations i JOIN events e ON e.id=i.event_id LEFT JOIN games g ON g.id=i.game_id";
export function inviteState(i:InviteRow){return linkState(i,now())}
export async function byToken(env:Env,token:string){
 if(!tokenPattern.test(token))return null;
 return env.DB.prepare(invitationSelect+' WHERE i.token_hash=?').bind(await phoneLookup(env,'invitation-v1-token',token)).first<InviteRow>();
}
export async function hasGameAccess(env:Env,gameId:string,userId:string){
 return !!await env.DB.prepare("SELECT g.id FROM games g WHERE g.id=? AND (EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=?) OR EXISTS(SELECT 1 FROM pkr_game_invite_access a WHERE a.game_id=g.id AND a.user_id=? AND a.revoked_at IS NULL))").bind(gameId,userId,userId).first();
}
export async function audit(env:Env,invitationId:string,userId:string,action:string){
 // Claims, decisions and grants themselves are durable even if ancillary audit
 // or notification recording fails. Do not report a committed action as failed.
 try{await env.DB.prepare('INSERT INTO pkr_invitation_activity(id,invitation_id,actor_id,action) VALUES(?,?,?,?)').bind(generateId(),invitationId,userId,action).run()}catch{}
}
export type CreateInvite={scope:Scope;game_id?:string|null;role?:'member'|'cohost';audience:Audience;recipient_id?:string;recipient_name?:string;email?:string;phone?:string;max_uses?:number;expires_hours?:number;request_id:string};
export function validateCreate(body:unknown):CreateInvite|null{
 if(!body||typeof body!=='object'||Array.isArray(body))return null;
 const b=body as CreateInvite;
 if(!['club','game','both'].includes(b.scope)||!['account','email','phone','group'].includes(b.audience)||!safeId(b.request_id)
 ||(b.scope==='club'?!!b.game_id:!safeId(b.game_id))||(b.role!==undefined&&!['member','cohost'].includes(b.role))
 ||(b.role==='cohost'&&(b.scope!=='club'||b.audience==='group'))||b.audience==='account'&&!safeId(b.recipient_id)
 ||b.audience==='email'&&(typeof b.email!=='string'||b.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim()))
 ||b.audience==='phone'&&!normalizeMobile(b.phone)
 ||(['email','phone'].includes(b.audience)&&(typeof b.recipient_name!=='string'||b.recipient_name.trim().length<2||b.recipient_name.length>60||/[\u0000-\u001f<>]/.test(b.recipient_name)))
 ||b.expires_hours!==undefined&&(!Number.isSafeInteger(b.expires_hours)||b.expires_hours<1||b.expires_hours>168)
 ||b.max_uses!==undefined&&(!Number.isSafeInteger(b.max_uses)||b.max_uses<1||b.max_uses>50||b.audience!=='group'&&b.max_uses!==1))return null;
 return b;
}
export async function issueInvite(env:Env,eventId:string,actor:string,b:CreateInvite,replacementOf?:string){
 const replacementId=replacementOf?await phoneLookup(env,'invitation-v1-replacement-id',eventId+':'+replacementOf):null;
 if(replacementId){const saved=await env.DB.prepare(invitationSelect+' WHERE i.event_id=? AND i.id=?').bind(eventId,replacementId).first<InviteRow>();if(saved){if(inviteState(saved)!=='active')throw Error('This replacement is closed. Review the new invitation record.');const phone=saved.recipient_phone_cipher?await decryptPhone(env,saved.recipient_phone_cipher):null;return {row:saved,phone,token:await recoverOriginalToken(saved,phone,(s,v)=>phoneLookup(env,s,v))}}}
 let recipient:string|null=null,email:string|null=null,phone:string|null=null,phoneHash:string|null=null,name='Group invitation';
 if(b.audience==='account'){
  const member=await env.DB.prepare('SELECT u.id,u.name FROM users u JOIN event_members m ON m.user_id=u.id WHERE m.event_id=? AND u.id=?').bind(eventId,b.recipient_id).first<{id:string;name:string}>();
  if(!member)throw Error('Select a current member of this club.');
  recipient=member.id;name=member.name;
 }else if(b.audience==='email'){
  email=b.email!.trim().toLowerCase();name=b.recipient_name!.trim();
 }else if(b.audience==='phone'){
  phone=normalizeMobile(b.phone)!;name=b.recipient_name!.trim();
  const lookup=await phoneLookup(env,'group:'+eventId,phone);phoneHash=lookup;
  const known=await env.DB.prepare('SELECT user_id,display_name FROM group_phone_contacts WHERE event_id=? AND phone_lookup=?').bind(eventId,lookup).first<{user_id:string|null;display_name:string}>();
  const prior=await env.DB.prepare('SELECT a.user_id,u.name AS display_name FROM pkr_invitation_phone_accounts a JOIN users u ON u.id=a.user_id WHERE a.event_id=? AND a.phone_lookup=?').bind(eventId,lookup).first<{user_id:string;display_name:string}>();
  if(known?.user_id&&prior&&known.user_id!==prior.user_id)throw Error('The phone contact has conflicting account links. Review the original identity.');
  const target=prior||known;if(target?.user_id){recipient=target.user_id;name=target.display_name}
  if(replacementOf&&recipient!==(b.recipient_id||null))throw Error('The saved phone relationship changed. Review the original identity before issuing another invitation.');
 }
 const role=b.role||'member',gameId=b.scope==='club'?null:b.game_id!,limit=b.audience==='group'?(b.max_uses||10):1;
 // Derived opaque token is reproducible only by the server for an identical
 // authenticated issue request. Losing the create response cannot mint duplicates.
 const fingerprint=await phoneLookup(env,'invitation-v1-input',JSON.stringify([b.scope,gameId,role,b.audience,recipient,email,phone,name,limit,b.expires_hours||48]));
 const key=replacementOf?await phoneLookup(env,'invitation-v1-replacement-request',eventId+':'+replacementOf):await phoneLookup(env,'invitation-v1-request',actor+':'+eventId+':'+b.request_id);
 const token=await phoneLookup(env,'invitation-v1-secret',key+':'+fingerprint);
 const hash=await phoneLookup(env,'invitation-v1-token',token);
 const existing=await env.DB.prepare(invitationSelect+' WHERE i.event_id=? AND i.issued_by=? AND i.request_key=?').bind(eventId,actor,key).first<InviteRow & {token_hash:string}>();
 if(existing){
  if(existing.token_hash!==hash)throw Error('Invitation request already used for different details.');
  if(inviteState(existing)!=='active')throw Error('This invitation is closed. Create a fresh invitation.');
  return {row:existing,token,phone};
 }
 const id=replacementId||generateId(),created=now(),expires=created+(b.expires_hours||48)*3600;
 const cipher=phone?await encryptPhone(env,phone):null;
 const inserted=await env.DB.prepare('INSERT INTO pkr_invitations(id,event_id,game_id,issued_by,scope,role,audience,recipient_id,recipient_email,recipient_phone_cipher,recipient_phone_lookup,recipient_name,token_hash,request_key,max_uses,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(id,eventId,gameId,actor,b.scope,role,b.audience,recipient,email,cipher,phoneHash,name,hash,key,limit,expires,created).run();
 const saved=replacementId?await env.DB.prepare(invitationSelect+' WHERE i.event_id=? AND i.id=?').bind(eventId,replacementId).first<InviteRow>():await env.DB.prepare(invitationSelect+' WHERE i.event_id=? AND i.issued_by=? AND i.request_key=?').bind(eventId,actor,key).first<InviteRow>();
 if(!saved||saved.token_hash!==hash||inviteState(saved)!=='active')throw Error('Invitation could not be safely issued.');
 if(inserted.meta.changes)await audit(env,id,actor,'created');
 return {row:saved,token,phone};
}
export async function invitationSummary(env:Env,i:InviteRow,host=false){
 return {id:i.id,event_id:i.event_id,game_id:i.game_id,club:i.event_name,scope:i.scope,role:i.role,audience:i.audience,
  recipient:host?i.recipient_name:undefined,recipient_id:host?i.recipient_id:undefined,
  masked_phone:host&&i.recipient_phone_cipher?maskMobile(await decryptPhone(env,i.recipient_phone_cipher)):undefined,
  recipient_email:host?i.recipient_email:undefined,scheduled_at:i.scheduled_at,expires_at:i.expires_at,state:inviteState(i),checked_at:now(),remaining_seconds:Math.max(0,i.expires_at-now()),replace_allowed:host&&i.accepted===0&&i.event_status==='active'&&(!i.game_id||openGame(i.game_status)),
  accepted:i.accepted,max_uses:i.max_uses,share_count:i.share_count,last_shared_at:i.last_shared_at,created_at:i.created_at};
}
export async function accessResult(env:Env,i:InviteRow,userId:string){
 const member=await env.DB.prepare('SELECT role FROM event_members WHERE event_id=? AND user_id=?').bind(i.event_id,userId).first<{role:string}>();
 const gameAccess=i.game_id?await hasGameAccess(env,i.game_id,userId):false;
 return {event_id:i.event_id,game_id:i.game_id,club_access:!!member,game_access:gameAccess,role:member?.role||'guest',
  destination:i.game_id&&gameAccess?'game':i.scope!=='game'&&member?'club':null};
}
export async function accountRsvp(env:Env,game:{id:string;event_id:string;seats:number;status:string},userId:string,body:any,config:ReplyConfig){
 if(!openGame(game.status))return error('RSVPs are closed for this game.','RSVP_CLOSED',409);
 const timing=await env.DB.prepare('SELECT g.scheduled_at,a.options_json FROM games g LEFT JOIN game_rsvp_arrivals a ON a.game_id=g.id WHERE g.id=?').bind(game.id).first<{scheduled_at:number;options_json:string|null}>();
 if(!timing||publicGamePolicy(timing.options_json,timing.scheduled_at).deadline_closed)return error('The RSVP deadline has passed. Contact your host.','RSVP_CLOSED',409);
 if(!await hasGameAccess(env,game.id,userId))return error('Game access required.','FORBIDDEN',403);
 const person=await env.DB.prepare('SELECT name FROM users WHERE id=?').bind(userId).first<{name:string}>();
 const name=person?.name?.trim();
 if(!name||name.length<2||name.length>60||/[\u0000-\u001f<>]/.test(name))return error('Update your account display name before responding.','INVALID_NAME');
 const choice=typeof body?.arrival_option==='string'?body.arrival_option:'';
 const status=config.answers.find(x=>x.value===choice)?.status||(config.times.includes(choice)?'yes':null);
 if(!status)return error('Choose an RSVP option provided by the host.','INVALID_CHOICE');
 const seat=status==='yes'&&body?.seat_number!=null?body.seat_number:null;
 if(seat!==null&&(!Number.isSafeInteger(seat)||seat<1||seat>game.seats))return error('Choose a valid available seat.','INVALID_SEAT');
 const db=env.DB;
 let linked=await db.prepare('SELECT r.id,r.display_name FROM game_rsvp_member_links l JOIN game_rsvp_guests r ON r.id=l.rsvp_id WHERE l.game_id=? AND l.user_id=?').bind(game.id,userId).first<{id:string;display_name:string}>();
 const existingPlayer=await db.prepare('SELECT display_name,seat_number FROM game_players WHERE game_id=? AND user_id=?').bind(game.id,userId).first<{display_name:string;seat_number:number|null}>();
 const display=linked?.display_name||existingPlayer?.display_name||name;
 const collision=await db.prepare('SELECT user_id FROM game_players WHERE game_id=? AND lower(trim(display_name))=lower(trim(?)) AND user_id<>?').bind(game.id,display,userId).first();
 if(collision)return error('A different saved player uses this name. Ask the host to match your existing identity.','IDENTITY_REVIEW',409);
 // A legacy edit key is only a proof of the original RSVP, never proof of a
 // different account. Require matching name plus unlinked row. No name-only linking.
 if(!linked&&tokenPattern.test(String(body?.edit_token||''))){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body.edit_token));
  const hash=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  const old=await db.prepare('SELECT r.id,r.display_name FROM game_rsvp_guests r LEFT JOIN game_rsvp_member_links l ON l.rsvp_id=r.id WHERE r.game_id=? AND r.edit_token_hash=? AND lower(trim(r.display_name))=lower(trim(?)) AND l.rsvp_id IS NULL').bind(game.id,hash,display).first<{id:string;display_name:string}>();
  if(old){
   try{await db.prepare('INSERT INTO game_rsvp_member_links(game_id,user_id,rsvp_id) VALUES(?,?,?)').bind(game.id,userId,old.id).run();linked=old}catch{return error('The RSVP identity changed. Refresh or ask the host.','IDENTITY_REVIEW',409)}
  }
 }
 if(!linked){
  const prior=await db.prepare('SELECT id FROM game_rsvp_guests WHERE game_id=? AND lower(trim(display_name))=lower(trim(?)) UNION ALL SELECT id FROM game_rsvps WHERE game_id=? AND lower(trim(display_name))=lower(trim(?)) LIMIT 1').bind(game.id,display,game.id,display).first();
  if(prior)return error('A saved RSVP uses this name. Ask the host to match the original RSVP; it has not been overwritten.','IDENTITY_REVIEW',409);
 }
 // A preassigned seat belongs to this account. Do not silently move it via RSVP.
 if(existingPlayer?.seat_number!=null&&seat!==null&&existingPlayer.seat_number!==seat)return error('The host has already assigned your seat. Ask the host before moving.','SEAT_ASSIGNED',409);
 const assigned=existingPlayer?.seat_number!=null?null:seat;
 const stored=status==='yes'?'yes':'no',arrival=status==='yes'?choice:'not-coming';
 const id=linked?.id||generateId();
 const guard="EXISTS(SELECT 1 FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND "+rsvpDeadlineGuard('g')+" AND (EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=?) OR EXISTS(SELECT 1 FROM pkr_game_invite_access a WHERE a.game_id=g.id AND a.user_id=? AND a.revoked_at IS NULL)))";
 try{
  if(linked){
   const result=await db.prepare("UPDATE game_rsvp_guests SET status=?,arrival_option=?,choice_value=?,seat_number=?,updated_at=unixepoch() WHERE id=? AND game_id=? AND EXISTS(SELECT 1 FROM game_rsvp_member_links WHERE game_id=? AND user_id=? AND rsvp_id=?) AND "+guard).bind(stored,arrival,choice,assigned,id,game.id,game.id,userId,id,game.id,userId,userId).run();
   if(!result.meta.changes)return error('Game or access changed. Refresh before responding.','RSVP_CONFLICT',409);
  }else{
   // Database capacity and unique-seat triggers protect both requests in a race.
   // Batch rollback also prevents orphan RSVP rows on a repeated account claim.
   const result=await db.batch([
    db.prepare('INSERT INTO game_rsvp_guests(id,game_id,display_name,status,arrival_option,choice_value,seat_number,edit_token_hash) SELECT ?,?,?,?,?,?,?,? WHERE '+guard).bind(id,game.id,display,stored,arrival,choice,assigned,randomToken(),game.id,userId,userId),
    db.prepare('INSERT INTO game_rsvp_member_links(game_id,user_id,rsvp_id) VALUES(?,?,?)').bind(game.id,userId,id)
   ]);
   if(!result[0]?.meta.changes||!result[1]?.meta.changes)return error('Game or access changed. Refresh before responding.','RSVP_CONFLICT',409);
  }
 }catch(e){
  // Never disclose SQL details. Differentiate confirmed capacity from a seat/identity race.
  const capacity=await db.prepare('SELECT seats,filled FROM pkr_invitation_capacity WHERE game_id=?').bind(game.id).first<{seats:number;filled:number}>().catch(()=>null);
  if(status==='yes'&&capacity&&capacity.filled>=capacity.seats)return error('This game is full. Join the waitlist or ask your host.','GAME_FULL',409);
  return error('Seat or RSVP changed. Refresh and try again.','RSVP_CONFLICT',409);
 }
 try{
  if(status==='yes')await db.prepare("UPDATE game_waitlist SET status='claimed',updated_at=unixepoch() WHERE game_id=? AND user_id=? AND status IN ('waiting','offered')").bind(game.id,userId).run();
  await advanceInvitationWaitlist(env,game.id);
 }catch{}
 try{await sendPushToModerators(env,game.event_id,{title:'RSVP updated',body:display+' · '+choice,data:{type:'rsvp_changed',eventId:game.event_id,gameId:game.id,url:'/games/'+game.id+'/rsvp'}})}catch{}
 return {status:200,body:{ok:true,id,account_bound:true,status,arrival_option:choice,seat_number:status==='yes'?(assigned??existingPlayer?.seat_number??null):null}};
}
export async function advanceInvitationWaitlist(env:Env,gameId:string){
 const db=env.DB;
 await db.prepare("UPDATE game_waitlist SET status='expired',updated_at=unixepoch() WHERE game_id=? AND status='offered' AND expires_at<=unixepoch()").bind(gameId).run();
 await db.prepare("UPDATE game_waitlist SET status='withdrawn',updated_at=unixepoch() WHERE game_id=? AND status IN ('waiting','offered') AND NOT EXISTS(SELECT 1 FROM games g WHERE g.id=game_id AND g.status IN ('scheduled','lobby') AND (EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=game_waitlist.user_id) OR EXISTS(SELECT 1 FROM pkr_game_invite_access a WHERE a.game_id=g.id AND a.user_id=game_waitlist.user_id AND a.revoked_at IS NULL)))").bind(gameId).run();
 const offered=await db.prepare("UPDATE game_waitlist SET status='offered',offered_at=unixepoch(),expires_at=unixepoch()+1800,updated_at=unixepoch() WHERE game_id=? AND status='waiting' AND user_id=(SELECT user_id FROM game_waitlist WHERE game_id=? AND status='waiting' ORDER BY created_at,user_id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM game_waitlist WHERE game_id=? AND status='offered') AND EXISTS(SELECT 1 FROM pkr_invitation_capacity c JOIN games g ON g.id=c.game_id WHERE c.game_id=? AND c.filled<c.seats AND g.status IN ('scheduled','lobby') AND "+rsvpDeadlineGuard('g')+")").bind(gameId,gameId,gameId,gameId).run();
 if(!offered.meta.changes)return null;
 const next=await db.prepare("SELECT w.user_id,g.event_id FROM game_waitlist w JOIN games g ON g.id=w.game_id WHERE w.game_id=? AND w.status='offered'").bind(gameId).first<{user_id:string;event_id:string}>();
 if(next)await sendPushToAccount(env,next.event_id,next.user_id,{title:'PKR seat available',body:'A place may be available. Open your invited game to confirm. Availability is not held.',data:{type:'waitlist_offer',eventId:next.event_id,gameId,url:'/invited-games/'+gameId}}).catch(()=>0);
 return next?.user_id||null;
}
