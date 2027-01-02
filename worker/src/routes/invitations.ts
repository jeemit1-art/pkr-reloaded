import {Hono,type Context} from 'hono';
import type {Env} from '../types';
import {authMiddleware,requireEventRole,generateId} from '../middleware';
import {sendPushToHosts} from '../push';
import {decryptPhone,phoneLookup,maskMobile} from '../phone-security';
import {signJWT} from '../jwt';
import {decodeSettings} from './rsvp-board';
import {publicGamePolicy,rsvpDeadlineGuard} from '../game-planning-policy';
import {invitationHistory,originalExpiryHours,type AccountEvidence,type PhoneEvidence,type AuditEvidence} from '../invitation-lifecycle';
import {ACTIVE_INVITE_SQL,recoverOriginalToken} from '../invitation-link-restore';
import {recipientMatches,reviewedClaim,recoverablePhoneAccount} from '../invitation-identity';
import {GUEST_UPDATES_SQL} from '../guest-invitation-updates';
import {readHomeAttendance} from '../home-attendance';
import {OWN_WAITLIST_SQL} from '../waitlist-position';
import {invitationsReady,invitationSelect,inviteState,byToken,validateCreate,issueInvite,invitationSummary,accessResult,hasGameAccess,audit,accountRsvp,advanceInvitationWaitlist,openGame,safeId,tokenPattern,type InviteRow,type CreateInvite} from '../invitation-system';

import {quickRoot,quickInternal,quickOpen,quickJoinStatus,changeQuickJoin,readQuickClaim,requestQuickClaim,normalInvitationsSql} from '../quick-join';
const router=new Hono<{Bindings:Env}>();
const prefix='/invitations/v1';
router.use(prefix+'/*',async(c,next)=>{
 c.header('Cache-Control','no-store, private');c.header('Referrer-Policy','no-referrer');
 if(!await invitationsReady(c.env))return c.json({error:'Unified invitations are not enabled yet.',code:'INVITATIONS_NOT_READY'},503);
 try{await next()}catch{return c.json({error:'Invitation service could not safely complete this request. Refresh and try again.',code:'INVITATION_CONFLICT'},409)}
});
const host=(c:any,eventId:string)=>requireEventRole(c,eventId,'host');
const unavailable=(c:any)=>c.json({error:'Invitation unavailable, expired, or not authorised.',code:'INVITATION_UNAVAILABLE'},404);
const bad=(c:any,message:string)=>c.json({error:message},400);
const conflict=(c:any,message:string)=>c.json({error:message,code:'INVITATION_CONFLICT'},409);
const invite=(env:Env,id:string,eventId:string)=>env.DB.prepare(invitationSelect+" WHERE i.id=? AND i.event_id=? AND substr(i.id,1,4)<>'qjr-'").bind(id,eventId).first<InviteRow>();
const gameRecord=(env:Env,id:string)=>env.DB.prepare('SELECT g.id,g.event_id,g.scheduled_at,g.location,g.notes,g.seats,g.status,e.name AS club FROM games g JOIN events e ON e.id=g.event_id WHERE g.id=?').bind(id).first<{id:string;event_id:string;scheduled_at:number;location:string|null;notes:string|null;seats:number;status:string;club:string}>();
router.get(prefix+'/capabilities',c=>c.json({enabled:true,version:1,manual_sharing:true,account_rsvp:true,quick_join:true,account_inbox_actions:true}));
router.get(prefix+'/clubs/:eventId/quick-join',authMiddleware,async c=>{
 const eventId=c.req.param('eventId')||'';if(!await host(c,eventId))return c.json({error:'Host only'},403);
 return c.json(await quickJoinStatus(c.env,eventId));
});
router.post(prefix+'/clubs/:eventId/quick-join',authMiddleware,async c=>{
 const eventId=c.req.param('eventId')||'';if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const body=await c.req.json().catch(()=>null) as {action?:string;expected_id?:string}|null;
 if(!body||!['ensure','disable','rotate'].includes(body.action||''))return bad(c,'Choose a Quick Join action.');
 return c.json(await changeQuickJoin(c.env,eventId,c.get('userId'),body.action as 'ensure'|'disable'|'rotate',body.expected_id));
});
router.get(prefix+'/clubs/:eventId',authMiddleware,async c=>{
 const id=(c.req.param('eventId')||'');if(!await host(c,id))return c.json({error:'Host only'},403);
 const [rows,members,games,claims,club]=await Promise.all([
  c.env.DB.prepare(invitationSelect+' WHERE i.event_id=? AND '+normalInvitationsSql+' ORDER BY i.created_at DESC,i.id LIMIT 200').bind(id).all<InviteRow>(),
  c.env.DB.prepare('SELECT u.id,u.name,m.role FROM users u JOIN event_members m ON m.user_id=u.id WHERE m.event_id=? ORDER BY u.name,u.id').bind(id).all(),
  c.env.DB.prepare("SELECT id,scheduled_at,location,status,seats FROM games WHERE event_id=? AND status IN ('scheduled','lobby') ORDER BY scheduled_at,id LIMIT 100").bind(id).all(),
  c.env.DB.prepare('SELECT c.invitation_id,c.user_id,c.status,c.created_at,c.decided_at,u.name AS player,u.email,i.scope,i.game_id,i.recipient_name FROM pkr_invitation_claims c JOIN pkr_invitations i ON i.id=c.invitation_id JOIN users u ON u.id=c.user_id WHERE i.event_id=? ORDER BY c.created_at DESC LIMIT 500').bind(id).all(),
  c.env.DB.prepare('SELECT id,name FROM events WHERE id=?').bind(id).first<{id:string;name:string}>()
 ]);
 const [items,activity,attendance,unlinked,guestAccounts,phoneClaims]=await Promise.all([
  Promise.all(rows.results.map(r=>invitationSummary(c.env,r,true))),
  c.env.DB.prepare('SELECT a.invitation_id,a.action,a.created_at FROM pkr_invitation_activity a JOIN pkr_invitations i ON i.id=a.invitation_id WHERE i.event_id=? ORDER BY a.created_at DESC LIMIT 500').bind(id).all(),
  c.env.DB.prepare("SELECT l.game_id,l.user_id,r.id,r.display_name,r.choice_value,r.status,r.seat_number FROM game_rsvp_member_links l JOIN games g ON g.id=l.game_id JOIN game_rsvp_guests r ON r.id=l.rsvp_id WHERE g.event_id=? AND g.status IN ('scheduled','lobby')").bind(id).all(),
  c.env.DB.prepare("SELECT r.id,r.game_id,r.display_name,r.status,r.seat_number,'modern' AS source FROM game_rsvp_guests r JOIN games g ON g.id=r.game_id WHERE g.event_id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_rsvp_member_links l WHERE l.rsvp_id=r.id) UNION ALL SELECT r.id,r.game_id,r.display_name,r.status,NULL AS seat_number,'legacy' AS source FROM game_rsvps r JOIN games g ON g.id=r.game_id WHERE g.event_id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_rsvp_guests n WHERE n.game_id=r.game_id AND lower(trim(n.display_name))=lower(trim(r.display_name)))").bind(id,id).all(),
  c.env.DB.prepare("SELECT a.game_id,u.id,u.name FROM pkr_game_invite_access a JOIN games g ON g.id=a.game_id JOIN users u ON u.id=a.user_id WHERE g.event_id=? AND g.status IN ('scheduled','lobby') AND a.revoked_at IS NULL").bind(id).all(),
  c.env.DB.prepare("SELECT p.invitation_id,p.requested_name,p.recovery,p.status,p.created_at,i.scope,i.game_id,i.recipient_name FROM pkr_invitation_phone_claims p JOIN pkr_invitations i ON i.id=p.invitation_id WHERE i.event_id=? ORDER BY p.created_at DESC LIMIT 200").bind(id).all()
 ]);
 if(!club||!await host(c,id))return unavailable(c);
 return c.json({event_id:club.id,club:club.name,items,members:members.results,games:games.results,claims:claims.results,activity:activity.results,attendance:attendance.results,unlinked:unlinked.results,guest_accounts:guestAccounts.results,phone_claims:phoneClaims.results,limit:200});
});
router.post(prefix+'/clubs/:eventId',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),actor=c.get('userId');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const raw=await c.req.json().catch(()=>null) as {invitations?:unknown[]}|null;
 if(!Array.isArray(raw?.invitations)||raw.invitations.length<1||raw.invitations.length>50)return bad(c,'Select 1–50 recipients.');
 const parsed=raw.invitations.map(validateCreate);
 if(parsed.some(x=>!x)||new Set(parsed.map(x=>x?.request_id)).size!==parsed.length)return bad(c,'Invalid invitation details or duplicate request IDs.');
 const results=[];
 for(const body of parsed as CreateInvite[]){
  try{
   if(body.game_id){
    const game=await gameRecord(c.env,body.game_id);
    if(!game||game.event_id!==eventId||!openGame(game.status))throw Error('Choose an upcoming game in this club.');
   }
   const {row,token,phone}=await issueInvite(c.env,eventId,actor,body);
   const url=c.env.FRONTEND_URL.replace(/\/$/,'')+'/invitations/accept/'+token;
   const message='PKR · '+row.event_name+'\n'+(row.scope==='club'?'You are invited to join our private poker club.':row.scope==='both'?'Join our club and RSVP to the selected game.':'You are invited to a private poker game.')+'\n'+url+'\nOpen the link to accept or request approval. No app installation required.';
   results.push({request_id:body.request_id,ok:true,invitation:await invitationSummary(c.env,row,true),url,message,whatsapp_url:'https://wa.me/'+(phone?phone.slice(1):'')+'?text='+encodeURIComponent(message),email:row.recipient_email});
  }catch(e){results.push({request_id:body.request_id,ok:false,error:e instanceof Error&&/^(Select|Choose|Invitation request|This invitation)/.test(e.message)?e.message:'Invitation could not be created safely. Retry the same request or refresh.'})}
 }
 return c.json({results},201);
});
router.get(prefix+'/clubs/:eventId/:invitationId/history',authMiddleware,async c=>{
 const eventId=c.req.param('eventId')||'',id=c.req.param('invitationId')||'';
 if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const i=await invite(c.env,id,eventId);if(!i)return unavailable(c);
 const [issuer,accounts,phones,events]=await Promise.all([
  c.env.DB.prepare('SELECT name FROM users WHERE id=?').bind(i.issued_by).first<{name:string}>(),
  c.env.DB.prepare('SELECT c.user_id,u.name AS player,c.status,c.created_at,c.decided_at,c.decided_by,d.name AS decision_actor FROM pkr_invitation_claims c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN users d ON d.id=c.decided_by WHERE c.invitation_id=? ORDER BY c.created_at,c.user_id LIMIT 2001').bind(id).all<AccountEvidence>(),
  c.env.DB.prepare('SELECT p.account_id,p.requested_name,p.recovery,p.status,p.created_at,p.decided_at,p.decided_by,d.name AS decision_actor,p.completed_at FROM pkr_invitation_phone_claims p LEFT JOIN users d ON d.id=p.decided_by WHERE p.invitation_id=?').bind(id).all<PhoneEvidence>(),
  c.env.DB.prepare('SELECT a.id,a.actor_id,u.name AS actor_name,a.action,a.created_at FROM pkr_invitation_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.invitation_id=? ORDER BY a.created_at,a.id LIMIT 2001').bind(id).all<AuditEvidence>()
 ]);
 if(!accounts.success||!phones.success||!events.success||accounts.results.length>2000||events.results.length>2000)return c.json({error:'Complete invitation history unavailable.'},503);
 const fresh=await invite(c.env,id,eventId);
 if(!fresh||fresh.accepted!==i.accepted||fresh.revoked_at!==i.revoked_at||fresh.share_count!==i.share_count||!await host(c,eventId))return conflict(c,'Invitation changed while reading history. Refresh.');
 return c.json(invitationHistory({...fresh,issuer_name:issuer?.name??null},accounts.results,phones.results,events.results,Math.floor(Date.now()/1000)));
});
router.post(prefix+'/clubs/:eventId/:invitationId/resend',authMiddleware,async c=>{
 const eventId=c.req.param('eventId')||'',id=c.req.param('invitationId')||'';
 if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const i=await invite(c.env,id,eventId);if(quickInternal(id)||!i||inviteState(i)!=='active')return unavailable(c);
 const phone=i.recipient_phone_cipher?await decryptPhone(c.env,i.recipient_phone_cipher):null;
 const token=await recoverOriginalToken(i,phone,(s,v)=>phoneLookup(c.env,s,v));
 const fresh=await invite(c.env,id,eventId);if(!fresh||fresh.token_hash!==i.token_hash||inviteState(fresh)!=='active'||!await host(c,eventId))return unavailable(c);
 const url=c.env.FRONTEND_URL.replace(/\/$/,'')+'/invitations/accept/'+token;
 const message='Your existing private PKR invitation for '+i.event_name+': '+url;
 return c.json({ok:true,invitation:await invitationSummary(c.env,fresh,true),url,message,whatsapp_url:'https://wa.me/'+(phone?phone.slice(1):'')+'?text='+encodeURIComponent(message),email:i.recipient_email});
});
router.post(prefix+'/clubs/:eventId/:invitationId/share',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),id=(c.req.param('invitationId')||'');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 if(quickInternal(id))return unavailable(c);
 const r=await c.env.DB.prepare('UPDATE pkr_invitations SET share_count=share_count+1,last_shared_at=unixepoch() WHERE id=? AND event_id=? AND '+ACTIVE_INVITE_SQL).bind(id,eventId).run();
 if(!r.meta.changes)return unavailable(c);
 await audit(c.env,id,c.get('userId'),'share_initiated');return c.json({ok:true,delivery:'share_initiated_not_delivered'});
});
router.post(prefix+'/clubs/:eventId/:invitationId/revoke',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),id=(c.req.param('invitationId')||'');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 if(!await invite(c.env,id,eventId))return unavailable(c);
 const r=await c.env.DB.prepare('UPDATE pkr_invitations SET revoked_at=unixepoch() WHERE id=? AND event_id=? AND revoked_at IS NULL').bind(id,eventId).run();
 if(r.meta.changes)await audit(c.env,id,c.get('userId'),'revoked');
 return c.json({ok:true,note:'Unused invitation access revoked. Existing accepted membership and game access are separate.'});
});
router.post(prefix+'/clubs/:eventId/:invitationId/reissue',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),id=(c.req.param('invitationId')||''),actor=c.get('userId');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const old=await invite(c.env,id,eventId);if(quickInternal(id)||!old)return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {request_id?:string;confirm?:string}|null;
 if(!safeId(body?.request_id)||body?.confirm!=='REPLACE_UNUSED_INVITATION')return bad(c,'Confirm replacement of the original unused invitation.');
 if(old.accepted>0)return conflict(c,'Accepted access must be managed separately. Create a new invitation for additional recipients.');
 if(old.event_status!=='active'||old.game_id&&!openGame(old.game_status))return conflict(c,'The club or game is closed.');
 const spec:CreateInvite={scope:old.scope,game_id:old.game_id,role:old.role,audience:old.audience,recipient_id:old.recipient_id||undefined,recipient_name:old.recipient_name,email:old.recipient_email||undefined,phone:old.recipient_phone_cipher?await decryptPhone(c.env,old.recipient_phone_cipher):undefined,max_uses:old.max_uses,expires_hours:originalExpiryHours(old.created_at,old.expires_at),request_id:body.request_id};
 // Old link is revoked before issuing its uniquely identified successor.
 // Retrying after an interrupted response returns the same replacement, never an additional link.
 if(old.revoked_at===null){
  const changed=await c.env.DB.prepare("UPDATE pkr_invitations SET revoked_at=unixepoch() WHERE id=? AND event_id=? AND revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM pkr_invitation_claims WHERE invitation_id=? AND status='accepted')").bind(id,eventId,id).run();
  if(changed.meta.changes)await audit(c.env,id,actor,'revoked');
 }
 const revoked=await invite(c.env,id,eventId);if(!revoked||revoked.revoked_at===null||revoked.accepted>0||!await host(c,eventId))return conflict(c,'Original invitation changed; refresh.');
 const {row,token,phone}=await issueInvite(c.env,eventId,actor,spec,id);
 const url=c.env.FRONTEND_URL.replace(/\/$/,'')+'/invitations/accept/'+token;
 const message='Your new private PKR invitation for '+row.event_name+': '+url+'\nUse this link instead of the previous invitation.';
 return c.json({ok:true,invitation:await invitationSummary(c.env,row,true),url,message,whatsapp_url:'https://wa.me/'+(phone?phone.slice(1):'')+'?text='+encodeURIComponent(message),email:row.recipient_email});
});
router.post(prefix+'/clubs/:eventId/:invitationId/decide',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),id=(c.req.param('invitationId')||''),actor=c.get('userId');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const i=await invite(c.env,id,eventId);if(!i)return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {user_id?:string;approve?:boolean}|null;
 if(!safeId(body?.user_id)||typeof body?.approve!=='boolean')return bad(c,'Choose the exact claimant and decision.');
 const target=body.user_id,status=body.approve?'accepted':'declined';
 const prior=await c.env.DB.prepare('SELECT status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id=?').bind(id,target).first<{status:string}>();
 if(!prior)return unavailable(c);if(prior.status===status)return c.json({ok:true,status,existing:true});
 if(prior.status!=='pending'||inviteState(i)!=='active')return conflict(c,'The request is closed or already decided.');
 const result=await c.env.DB.prepare("UPDATE pkr_invitation_claims SET status=?,decided_at=unixepoch(),decided_by=? WHERE invitation_id=? AND user_id=? AND status='pending'").bind(status,actor,id,target).run();
 if(!result.meta.changes)return conflict(c,'Another host decision has already been recorded.');
 await audit(c.env,id,actor,status);
 return c.json({ok:true,status});
});
router.get(prefix+'/preview/:token',async c=>{
 const i=await byToken(c.env,(c.req.param('token')||''));if(!i)return unavailable(c);
 if(quickRoot(i))return c.json({club:i.event_name,scope:'club',scheduled_at:null,state:quickOpen(i)?'active':'revoked',expires_at:i.expires_at,requires_sign_in:true,approval_required:true,quick_join:true});
 // Only the opaque-link context. No location, contact data, roster or money.
 return c.json({club:i.event_name,scope:i.scope,scheduled_at:i.scheduled_at,state:inviteState(i),expires_at:i.expires_at,checked_at:Math.floor(Date.now()/1000),remaining_seconds:Math.max(0,i.expires_at-Math.floor(Date.now()/1000)),accepted:i.accepted,max_uses:i.max_uses,requires_sign_in:i.audience!=='phone',phone_claim_supported:i.audience==='phone',approval_required:i.audience!=='account'});
});
async function claimContext(env:Env,i:InviteRow,user:string){
 const person=await env.DB.prepare('SELECT id,email,name FROM users WHERE id=?').bind(user).first<{id:string;email:string;name:string}>();
 if(!person||i.recipient_id&&i.recipient_id!==user)return null;
 const saved=await env.DB.prepare('SELECT status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id=?').bind(i.id,user).first<{status:string}>();
 // Previously granted access belongs to its saved account, even if its email later changes.
 if(saved?.status!=='accepted'&&!recipientMatches(i,person))return null;
 return {person,saved,existing_access:await accessResult(env,i,user)};
}
router.get(prefix+'/claim/:token',authMiddleware,async c=>{
 const i=await byToken(c.env,c.req.param('token')||'');if(!i)return unavailable(c);
 const user=c.get('userId');if(quickRoot(i))return c.json(await readQuickClaim(c.env,i,user));
 const context=await claimContext(c.env,i,user);
 if(!context)return c.json({error:'This invitation belongs to a different account. Switch to the intended original PKR account.',code:'WRONG_ACCOUNT'},403);
 return c.json({viewer_id:user,status:context.saved?.status||'not_requested',invitation:await invitationSummary(c.env,i),existing_access:context.existing_access,access:context.saved?.status==='accepted'?context.existing_access:null});
});
router.post(prefix+'/claim/:token',authMiddleware,async c=>{
 const i=await byToken(c.env,c.req.param('token')||'');if(!i)return unavailable(c);
 const user=c.get('userId'),body=await c.req.json().catch(()=>null) as {review?:unknown}|null;
 if(quickRoot(i)){
  const {claim,inserted}=await requestQuickClaim(c.env,i,user,body?.review);
  if(inserted)try{const person=await c.env.DB.prepare('SELECT name FROM users WHERE id=?').bind(user).first<{name:string}>();c.executionCtx.waitUntil(sendPushToHosts(c.env,i.event_id,{title:'New club join request',body:(person?.name||'A player')+' scanned your club QR. Review in Players → Approvals.',data:{type:'join_request',eventId:i.event_id,url:'/events/'+encodeURIComponent(i.event_id)+'?tab=members&view=requests'}}))}catch{}
  return c.json(claim);
 }
 return submitAccountClaim(c,i,user,body);
});
// Both the original private link and an exact account-addressed inbox item use the same claim transaction.
async function submitAccountClaim(c:Context<{Bindings:Env;Variables:{userId:string}}>,i:InviteRow,user:string,body:{review?:unknown}|null){
 if(!reviewedClaim(body?.review,user,i.id))return conflict(c,'The reviewed invitation or signed-in account changed. Refresh before accepting.');
 const context=await claimContext(c.env,i,user);
 if(!context)return c.json({error:'This invitation belongs to a different account. Switch to the intended original PKR account.',code:'WRONG_ACCOUNT'},403);
 const response=async(status:string,existing=false)=>c.json({viewer_id:user,status,existing,access:status==='accepted'?await accessResult(c.env,i,user):null});
 if(context.saved)return response(context.saved.status,true);
 if(inviteState(i)!=='active')return unavailable(c);
 // Phone and group bearer links never bypass host approval. Existing roles are preserved.
 const status=i.audience==='account'&&i.recipient_id===user?'accepted':'pending';
 let inserted=false;
 try{
  const write=await c.env.DB.prepare("INSERT INTO pkr_invitation_claims(invitation_id,user_id,status,decided_at) VALUES(?,?,?,CASE WHEN ?='accepted' THEN unixepoch() ELSE NULL END) ON CONFLICT(invitation_id,user_id) DO NOTHING").bind(i.id,user,status,status).run();
  inserted=write.meta.changes===1;
 }catch{
  // A competing request may have completed this same account claim before this insert.
  const raced=await c.env.DB.prepare('SELECT status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id=?').bind(i.id,user).first<{status:string}>();
  if(raced)return response(raced.status,true);
  return conflict(c,'Invitation or intended account changed. Refresh before retrying.');
 }
 const saved=await c.env.DB.prepare('SELECT status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id=?').bind(i.id,user).first<{status:string}>();
 if(!saved)return conflict(c,'Could not confirm the saved invitation request.');
 if(inserted){
  await audit(c.env,i.id,user,saved.status==='accepted'?'accepted':'requested');
  if(saved.status==='pending')try{c.executionCtx.waitUntil(sendPushToHosts(c.env,i.event_id,{title:'PKR invitation request',body:context.person.name+' requested access. Review their identity and invitation scope in Players.',data:{type:'join_request',eventId:i.event_id,url:'/events/'+encodeURIComponent(i.event_id)+'?tab=members&view=requests'}}))}catch{}
 }
 return response(saved.status,!inserted);
}
// An invitation ID is not a bearer credential. Only the exact intended account may review or accept a normal account invitation by ID. No token is returned.
async function inboxInvitation(env:Env,id:string,user:string){
 if(!safeId(id)||quickInternal(id))return null;
 return env.DB.prepare(invitationSelect+" WHERE i.id=? AND i.audience='account' AND i.recipient_id=? AND "+normalInvitationsSql).bind(id,user).first<InviteRow>();
}
router.get(prefix+'/my-invitations/:id',authMiddleware,async c=>{
 const user=c.get('userId'),i=await inboxInvitation(c.env,c.req.param('id')||'',user);
 if(!i)return unavailable(c);
 const context=await claimContext(c.env,i,user);
 if(!context||!context.saved&&inviteState(i)!=='active')return unavailable(c);
 return c.json({viewer_id:user,status:context.saved?.status||'not_requested',invitation:await invitationSummary(c.env,i),existing_access:context.existing_access,access:context.saved?.status==='accepted'?context.existing_access:null});
});
router.post(prefix+'/my-invitations/:id',authMiddleware,async c=>{
 const user=c.get('userId'),i=await inboxInvitation(c.env,c.req.param('id')||'',user);
 if(!i)return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {review?:unknown}|null;
 if(!body?.review||!reviewedClaim(body.review,user,i.id))return conflict(c,'Review this invitation using the intended account before accepting.');
 return submitAccountClaim(c,i,user,body);
});

type PhoneClaim={invitation_id:string;account_id:string;requested_name:string;recovery:number;status:string;completed_at:number|null;device_hash:string};
router.post(prefix+'/phone/:token/request',async c=>{
 const i=await byToken(c.env,(c.req.param('token')||''));if(!i||i.audience!=='phone'||!i.recipient_phone_cipher)return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {device_claim?:unknown;display_name?:unknown;confirm?:unknown}|null;
 const device=typeof body?.device_claim==='string'?body.device_claim:'',name=typeof body?.display_name==='string'?body.display_name.trim():'';
 if(!tokenPattern.test(device)||name.length<2||name.length>60||/[\u0000-\u001f<>]/.test(name)||body?.confirm!=='USE_ORIGINAL_OR_APPROVED_NEW_ACCOUNT')return bad(c,'Confirm your original or explicitly new account and the name your host recognises.');
 const hash=await phoneLookup(c.env,'invitation-v1-device',device);
 const prior=await c.env.DB.prepare('SELECT device_hash,status FROM pkr_invitation_phone_claims WHERE invitation_id=?').bind(i.id).first<{device_hash:string;status:string}>();
 if(prior){if(prior.device_hash!==hash)return conflict(c,'A private request already exists. Return to its original device or ask the host to replace the link.');return c.json({status:prior.status,existing:true})}
 if(inviteState(i)!=='active')return unavailable(c);
 const phone=await decryptPhone(c.env,i.recipient_phone_cipher),lookup=await phoneLookup(c.env,'group:'+i.event_id,phone);
 const known=await c.env.DB.prepare('SELECT user_id FROM group_phone_contacts WHERE event_id=? AND phone_lookup=?').bind(i.event_id,lookup).first<{user_id:string|null}>();
 const linked=await c.env.DB.prepare('SELECT user_id FROM pkr_invitation_phone_accounts WHERE event_id=? AND phone_lookup=?').bind(i.event_id,lookup).first<{user_id:string}>();
 if([known?.user_id,linked?.user_id].some(u=>u&&u!==i.recipient_id))return conflict(c,'This phone has an existing account. Ask the host to issue a fresh recovery invitation.');
 if(i.recipient_id){const target=await c.env.DB.prepare('SELECT id,email,google_sub FROM users WHERE id=?').bind(i.recipient_id).first<{id:string;email:string;google_sub:string}>();if(!recoverablePhoneAccount(target,i.recipient_id))return c.json({error:'This existing account uses Google sign-in or is no longer recoverable. Sign in to the original account rather than requesting a phone login.'},403);}
 const account=i.recipient_id||generateId();
 await c.env.DB.prepare("INSERT INTO pkr_invitation_phone_claims(invitation_id,device_hash,account_id,phone_lookup,requested_name,recovery,status) VALUES(?,?,?,?,?,?,'pending')").bind(i.id,hash,account,lookup,name,i.recipient_id?1:0).run();
 await audit(c.env,i.id,account,'requested');
 try{c.executionCtx.waitUntil(sendPushToHosts(c.env,i.event_id,{title:'PKR phone access request',body:name+' requested private access. Verify the intended person and existing account before approval.',data:{type:'join_request',eventId:i.event_id,url:'/events/'+encodeURIComponent(i.event_id)+'?tab=members&view=invite'}}))}catch{}
 return c.json({status:'pending'},202);
});
router.post(prefix+'/clubs/:eventId/:invitationId/phone-decision',authMiddleware,async c=>{
 const eventId=(c.req.param('eventId')||''),id=(c.req.param('invitationId')||''),actor=c.get('userId');if(!await host(c,eventId))return c.json({error:'Host only'},403);
 const i=await invite(c.env,id,eventId);if(!i)return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {approve?:boolean;confirm?:string}|null;
 if(typeof body?.approve!=='boolean'||body.approve&&body.confirm!=='HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY')return bad(c,'Verify the intended person and confirm whether they are recovering an existing account or creating their first account.');
 const prior=await c.env.DB.prepare('SELECT status FROM pkr_invitation_phone_claims WHERE invitation_id=?').bind(id).first<{status:string}>();
 const status=body.approve?'approved':'declined';
 if(prior?.status===status)return c.json({ok:true,status,existing:true});
 if(prior?.status!=='pending'||inviteState(i)!=='active')return conflict(c,'Phone approval is closed or already decided.');
 const r=await c.env.DB.prepare("UPDATE pkr_invitation_phone_claims SET status=?,decided_by=?,decided_at=unixepoch() WHERE invitation_id=? AND status='pending'").bind(status,actor,id).run();
 if(!r.meta.changes)return conflict(c,'Request changed. Refresh.');
 if(status==='declined')await c.env.DB.prepare('UPDATE pkr_invitations SET revoked_at=COALESCE(revoked_at,unixepoch()) WHERE id=?').bind(id).run();
 await audit(c.env,id,actor,status==='approved'?'approved':'declined');return c.json({ok:true,status});
});
router.post(prefix+'/phone/:token/complete',async c=>{
 const i=await byToken(c.env,(c.req.param('token')||''));if(!i||i.audience!=='phone')return unavailable(c);
 const body=await c.req.json().catch(()=>null) as {device_claim?:unknown}|null;
 const device=typeof body?.device_claim==='string'?body.device_claim:'';
 if(!tokenPattern.test(device))return bad(c,'The original private device claim is required.');
 const hash=await phoneLookup(c.env,'invitation-v1-device',device);
 const get=()=>c.env.DB.prepare('SELECT invitation_id,account_id,requested_name,recovery,status,completed_at,device_hash FROM pkr_invitation_phone_claims WHERE invitation_id=? AND device_hash=?').bind(i.id,hash).first<PhoneClaim>();
 let claim=await get();
 if(!claim)return unavailable(c);
 if(claim.status==='declined')return c.json({status:'declined'});
 if(claim.status!=='completed'&&inviteState(i)!=='active')return c.json({status:'closed'});
 if(claim.status==='pending')return c.json({status:'pending'},202);
 if(claim.status==='approved'){
  // Trigger atomically creates/reuses the account and accepted access.
  await c.env.DB.prepare("UPDATE pkr_invitation_phone_claims SET status='completed',completed_at=unixepoch() WHERE invitation_id=? AND device_hash=? AND status='approved'").bind(i.id,hash).run();
  claim=await get();
 }
 if(!claim||claim.status!=='completed')return conflict(c,'Approval changed. Check again.');
 // Bounded response-loss retry. Do not create or return another identity.
 if(!claim.completed_at||Math.floor(Date.now()/1000)-claim.completed_at>600)return c.json({status:'closed',error:'The approved sign-in window ended. Recover the original account.'},409);
 const access=await accessResult(c.env,i,claim.account_id);
 if(!access.destination)return c.json({error:'The host removed access. Contact your host.'},403);
 const user=await c.env.DB.prepare('SELECT id,email,name,google_sub FROM users WHERE id=?').bind(claim.account_id).first<{id:string;email:string;name:string;google_sub:string}>();
 if(!user||!recoverablePhoneAccount(user,claim.account_id))return c.json({error:'Use your original linked Google account or ask the host for recovery.'},409);
 return c.json({status:'accepted',account_id:user.id,access,token:await signJWT({sub:user.id,email:user.email,name:user.name},c.env.JWT_SECRET)});
});

router.get(prefix+'/my-games',authMiddleware,async c=>{
 const user=c.get('userId'),rows=await c.env.DB.prepare(GUEST_UPDATES_SQL).bind(user).all();
 if(!rows.success)return c.json({error:'Current game updates unavailable. Refresh your invitation inbox.'},503);
 return c.json({viewer_id:user,games:rows.results});
});
// D03: include active, unclaimed invitations addressed to this exact account.
 // No link token, email/phone or other person's claim is returned.
router.get(prefix+'/my-invitations',authMiddleware,async c=>{
 const viewer=c.get('userId');
 const rows=await c.env.DB.prepare(invitationSelect.replace('SELECT i.*,','SELECT i.*,claim.status AS claim_status,')+" LEFT JOIN pkr_invitation_claims claim ON claim.invitation_id=i.id AND claim.user_id=? WHERE substr(i.id,1,4)<>'qjr-' AND (claim.user_id IS NOT NULL OR (i.audience='account' AND i.recipient_id=? AND i.revoked_at IS NULL AND i.expires_at>unixepoch() AND e.status='active' AND (i.game_id IS NULL OR g.status IN ('scheduled','lobby')) AND (SELECT count(*) FROM pkr_invitation_claims a WHERE a.invitation_id=i.id AND a.status='accepted')<i.max_uses)) ORDER BY COALESCE(claim.created_at,i.created_at) DESC,i.id LIMIT 101").bind(viewer,viewer).all<InviteRow&{claim_status:string|null}>();
 if(!rows.success)return c.json({error:'Invitation inbox unavailable.'},503);
 return c.json({viewer_id:viewer,complete:rows.results.length<=100,items:rows.results.slice(0,100).map(i=>({id:i.id,event_id:i.event_id,game_id:i.game_id,scope:i.scope,club:i.event_name,scheduled_at:i.scheduled_at,status:i.claim_status||'not_requested',expires_at:i.expires_at,revoked_at:i.revoked_at,link_state:inviteState(i),role:i.role,actionable:!quickInternal(i.id)&&i.audience==='account'&&i.recipient_id===viewer&&!i.claim_status&&inviteState(i)==='active'}))});
});
router.get(prefix+'/clubs/:eventId/home-attendance',authMiddleware,async c=>{
 const id=c.req.param('eventId')||'',viewer=c.get('userId');
 if(!safeId(id)||!await requireEventRole(c,id,'member'))return c.json({error:'Private club membership required.'},403);
 try{const result=await readHomeAttendance(c.env,id,viewer);return result?c.json(result):c.json({error:'Private club membership required.'},403)}catch{return c.json({error:'Saved Home attendance could not be verified.'},503)}
});
router.get(prefix+'/games/:gameId',authMiddleware,async c=>{
 const id=(c.req.param('gameId')||''),user=c.get('userId');if(!await hasGameAccess(c.env,id,user))return unavailable(c);
 const g=await gameRecord(c.env,id);if(!g)return unavailable(c);
 await advanceInvitationWaitlist(c.env,id).catch(()=>{});
 const [settings,mine,capacity,occupied,wait,place,transfers,member]=await Promise.all([
  c.env.DB.prepare('SELECT options_json FROM game_rsvp_arrivals WHERE game_id=?').bind(id).first<{options_json:string}>(),
  c.env.DB.prepare('SELECT r.id,r.display_name,r.status,r.choice_value,r.arrival_option,r.seat_number FROM game_rsvp_member_links l JOIN game_rsvp_guests r ON r.id=l.rsvp_id WHERE l.game_id=? AND l.user_id=?').bind(id,user).first<any>(),
  c.env.DB.prepare('SELECT seats,filled FROM pkr_invitation_capacity WHERE game_id=?').bind(id).first<{seats:number;filled:number}>(),
  c.env.DB.prepare("SELECT seat_number FROM game_players WHERE game_id=? AND seat_number IS NOT NULL AND user_id<>? UNION SELECT r.seat_number FROM game_rsvp_guests r LEFT JOIN game_rsvp_member_links l ON l.rsvp_id=r.id WHERE r.game_id=? AND r.status='yes' AND r.seat_number IS NOT NULL AND (l.user_id IS NULL OR l.user_id<>?)").bind(id,user,id,user).all<{seat_number:number}>(),
  c.env.DB.prepare(OWN_WAITLIST_SQL).bind(id,user).first<{status:string;expires_at:number|null;position:number|null}>(),
  c.env.DB.prepare('SELECT display_name,seat_number,buy_in_total,cashout,net FROM game_players WHERE game_id=? AND user_id=?').bind(id,user).first(),
  c.env.DB.prepare("SELECT id,CASE WHEN from_user=? THEN 'pay' ELSE 'receive' END AS direction,amount,status FROM settlement_transfers WHERE game_id=? AND (from_user=? OR to_user=?)").bind(user,id,user,user).all(),
  c.env.DB.prepare('SELECT role FROM event_members WHERE event_id=? AND user_id=?').bind(g.event_id,user).first<{role:string}>()
 ]);
 const config=decodeSettings(settings?.options_json||'');
 const choice=mine?.choice_value||mine?.arrival_option;
 const response=mine?{...mine,arrival_option:choice,status:config.answers.find(x=>x.value===choice)?.status||mine.status}:null;
 return c.json({game:g,planning:publicGamePolicy(settings?.options_json,g.scheduled_at),club_access:!!member,choices:[...config.times.map(value=>({value,label:value,status:'yes'})),...config.answers],mine:response,available:Math.max(0,(capacity?.seats||g.seats)-(capacity?.filled||0)),occupied:occupied.results.map(r=>r.seat_number),waitlist:wait,result:place,transfers:g.status==='settled'?transfers.results:[]});
});
router.post(prefix+'/games/:gameId/rsvp',authMiddleware,async c=>{
 const id=(c.req.param('gameId')||''),user=c.get('userId');if(!await hasGameAccess(c.env,id,user))return unavailable(c);
 const g=await gameRecord(c.env,id);if(!g)return unavailable(c);
 const body=await c.req.json().catch(()=>null);
 const settings=await c.env.DB.prepare('SELECT options_json FROM game_rsvp_arrivals WHERE game_id=?').bind(id).first<{options_json:string}>();
 const result=await accountRsvp(c.env,g,user,body,decodeSettings(settings?.options_json||''));
 return c.json(result.body,result.status as 200|400|403|409);
});
router.post(prefix+'/games/:gameId/waitlist',authMiddleware,async c=>{
 const id=(c.req.param('gameId')||''),user=c.get('userId');if(!await hasGameAccess(c.env,id,user))return unavailable(c);
 const g=await gameRecord(c.env,id);if(!g||!openGame(g.status))return conflict(c,'Waitlist is closed.');
 const body=await c.req.json().catch(()=>null) as {action?:string}|null;
 if(body?.action==='withdraw'){
  await c.env.DB.prepare("UPDATE game_waitlist SET status='withdrawn',updated_at=unixepoch() WHERE game_id=? AND user_id=? AND status IN ('waiting','offered')").bind(id,user).run();
 }else if(body?.action==='join'){
  const open=await c.env.DB.prepare("SELECT g.id FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND "+rsvpDeadlineGuard('g')).bind(id).first();
  if(!open)return conflict(c,'The RSVP deadline has passed. Contact the host.');
  const result=await c.env.DB.prepare("INSERT INTO game_waitlist(game_id,user_id,status) SELECT ?,?,'waiting' WHERE EXISTS(SELECT 1 FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND "+rsvpDeadlineGuard('g')+") AND EXISTS(SELECT 1 FROM pkr_invitation_capacity WHERE game_id=? AND filled>=seats) AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND user_id=?) AND NOT EXISTS(SELECT 1 FROM game_rsvp_member_links l JOIN game_rsvp_guests r ON r.id=l.rsvp_id WHERE l.game_id=? AND l.user_id=? AND r.status='yes') ON CONFLICT(game_id,user_id) DO UPDATE SET status='waiting',created_at=unixepoch(),updated_at=unixepoch(),expires_at=NULL WHERE game_waitlist.status IN ('withdrawn','expired','claimed')").bind(id,user,id,id,id,user,id,user).run();
  const saved=await c.env.DB.prepare('SELECT status FROM game_waitlist WHERE game_id=? AND user_id=?').bind(id,user).first<{status:string}>();
  if(!result.meta.changes&&saved?.status!=='waiting'&&saved?.status!=='offered')return conflict(c,'A place is available or you are already attending. Refresh the game.');
 }else return bad(c,'Choose join or withdraw.');
 await advanceInvitationWaitlist(c.env,id).catch(()=>{});
 return c.json({ok:true,waitlist:await c.env.DB.prepare('SELECT status,expires_at FROM game_waitlist WHERE game_id=? AND user_id=?').bind(id,user).first()});
});
router.post(prefix+'/games/:gameId/revoke-access',authMiddleware,async c=>{
 const id=(c.req.param('gameId')||''),g=await gameRecord(c.env,id);if(!g||!await host(c,g.event_id))return unavailable(c);
 if(!openGame(g.status))return conflict(c,'Game has started or closed. Preserve participation and financial history.');
 const body=await c.req.json().catch(()=>null) as {user_id?:string}|null;if(!safeId(body?.user_id))return bad(c,'Select a game guest.');
 const grant=await c.env.DB.prepare('SELECT invitation_id FROM pkr_game_invite_access WHERE game_id=? AND user_id=? AND revoked_at IS NULL').bind(id,body.user_id).first<{invitation_id:string}>();
 if(!grant)return unavailable(c);
 const member=await c.env.DB.prepare('SELECT role FROM event_members WHERE event_id=? AND user_id=?').bind(g.event_id,body.user_id).first();
 const seated=await c.env.DB.prepare('SELECT user_id FROM game_players WHERE game_id=? AND user_id=?').bind(id,body.user_id).first();
 if(member||seated)return conflict(c,'This player has separate club membership or a registered game record. Review their access with the existing host controls.');
 const r=await c.env.DB.batch([
  c.env.DB.prepare("UPDATE game_rsvp_guests SET status='no',arrival_option='not-coming',choice_value='not-coming',seat_number=NULL,updated_at=unixepoch() WHERE id IN (SELECT rsvp_id FROM game_rsvp_member_links WHERE game_id=? AND user_id=?) AND EXISTS(SELECT 1 FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.user_id=?) AND NOT EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=?))").bind(id,body.user_id,id,body.user_id,body.user_id),
  c.env.DB.prepare("UPDATE game_waitlist SET status='withdrawn',updated_at=unixepoch() WHERE game_id=? AND user_id=? AND EXISTS(SELECT 1 FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.user_id=?) AND NOT EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=?))").bind(id,body.user_id,id,body.user_id,body.user_id),
  c.env.DB.prepare("UPDATE pkr_game_invite_access SET revoked_at=unixepoch() WHERE game_id=? AND user_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM games g WHERE g.id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND p.user_id=?) AND NOT EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=g.event_id AND m.user_id=?))").bind(id,body.user_id,id,body.user_id,body.user_id)
 ]);
 if(!r[2]?.meta.changes)return conflict(c,'Game access changed. Refresh.');
 await audit(c.env,grant.invitation_id,c.get('userId'),'game_access_revoked');
 await advanceInvitationWaitlist(c.env,id).catch(()=>{});
 return c.json({ok:true});
});
router.post(prefix+'/games/:gameId/match-rsvp',authMiddleware,async c=>{
 const id=(c.req.param('gameId')||''),g=await gameRecord(c.env,id);if(!g||!await host(c,g.event_id))return unavailable(c);
 if(!openGame(g.status))return conflict(c,'Only match an RSVP before the game starts.');
 const body=await c.req.json().catch(()=>null) as {user_id?:string;rsvp_id?:string;confirm?:string}|null;
 if(!safeId(body?.user_id)||!safeId(body?.rsvp_id)||body?.confirm!=='MATCH_VERIFIED_PLAYER')return bad(c,'Explicitly confirm the original player identity.');
 if(!await hasGameAccess(c.env,id,body.user_id))return unavailable(c);
 const modern=await c.env.DB.prepare('SELECT id FROM game_rsvp_guests WHERE id=? AND game_id=?').bind(body.rsvp_id,id).first();
 if(modern){
  const r=await c.env.DB.prepare("INSERT INTO game_rsvp_member_links(game_id,user_id,rsvp_id) SELECT ?,?,r.id FROM game_rsvp_guests r JOIN games g ON g.id=r.game_id WHERE r.id=? AND g.id=? AND g.status IN ('scheduled','lobby') AND NOT EXISTS(SELECT 1 FROM game_rsvp_member_links l WHERE l.rsvp_id=r.id OR (l.game_id=g.id AND l.user_id=?))").bind(id,body.user_id,body.rsvp_id,id,body.user_id).run();
  if(!r.meta.changes)return conflict(c,'Original RSVP is already linked or no longer available.');
 }else{
  const legacy=await c.env.DB.prepare('SELECT display_name,status FROM game_rsvps WHERE id=? AND game_id=?').bind(body.rsvp_id,id).first<{display_name:string;status:string}>();
  if(!legacy)return unavailable(c);
  const newId=generateId(),stored=legacy.status==='yes'?'yes':'no',choice=legacy.status==='yes'?'legacy-confirmed':legacy.status==='maybe'?'maybe':'not-coming';
  const r=await c.env.DB.batch([
   c.env.DB.prepare("INSERT INTO game_rsvp_guests(id,game_id,display_name,status,arrival_option,choice_value,seat_number,edit_token_hash) SELECT ?,?,?,?,?,?,NULL,? WHERE EXISTS(SELECT 1 FROM games WHERE id=? AND status IN ('scheduled','lobby')) AND NOT EXISTS(SELECT 1 FROM game_rsvp_member_links WHERE game_id=? AND user_id=?)").bind(newId,id,legacy.display_name,stored,stored==='yes'?choice:'not-coming',choice,generateId()+generateId(),id,id,body.user_id),
   c.env.DB.prepare('INSERT INTO game_rsvp_member_links(game_id,user_id,rsvp_id) VALUES(?,?,?)').bind(id,body.user_id,newId)
  ]);
  if(!r[0]?.meta.changes||!r[1]?.meta.changes)return conflict(c,'Original RSVP is already linked or no longer available.');
 }
 return c.json({ok:true,note:'Linked only the original RSVP, without changing money or historical game records.'});
});
export default router;
