// A club's stable QR is an internal invitation anchor. Each Google account
// gets its own single-use, account-bound pending invitation using existing D1
// constraints and approval triggers. No schema, gameplay or financial writes.
import type {Env} from './types';
import {generateId} from './middleware';
import {phoneLookup} from './phone-security';
import {accessResult,audit,invitationSelect,invitationSummary,type InviteRow} from './invitation-system';

export const QUICK_JOIN_EXPIRY=253402300799;
const ROOT='qjr-', CHILD='qjc-';
export const quickRoot=(i:Pick<InviteRow,'id'|'recipient_name'>)=>/^qjr-[a-f0-9-]{36}$/.test(i.id)&&i.recipient_name==='Club Quick Join QR';
export const quickInternal=(id:string)=>id.startsWith(ROOT)||id.startsWith(CHILD);
export const childPrefix=(rootId:string)=>CHILD+rootId.slice(ROOT.length)+'-';
export const quickOpen=(r:Pick<InviteRow,'revoked_at'|'event_status'|'expires_at'>,now=Math.floor(Date.now()/1000))=>r.revoked_at===null&&r.event_status==='active'&&r.expires_at>now;
const rootFilter="substr(i.id,1,4)='qjr-' AND i.recipient_name='Club Quick Join QR'";
export const normalInvitationsSql="substr(i.id,1,4) NOT IN ('qjr-','qjc-')";
async function current(env:Env,eventId:string){
 return env.DB.prepare(invitationSelect+" WHERE i.event_id=? AND "+rootFilter+" ORDER BY (i.revoked_at IS NULL) DESC,i.created_at DESC,i.id DESC LIMIT 1").bind(eventId).first<InviteRow>();
}
async function rootToken(env:Env,r:Pick<InviteRow,'id'|'request_key'>){return phoneLookup(env,'quick-join-root',r.id+':'+r.request_key)}
async function candidate(env:Env,eventId:string,actor:string,first:boolean){
 const id=ROOT+generateId(),key=generateId(),token=await rootToken(env,{id,request_key:key});
 const hash=await phoneLookup(env,'invitation-v1-token',token);
 // The conditional insert is evaluated at write time. Concurrent first opens
 // or rotations cannot create two active anchors.
 return env.DB.prepare("INSERT INTO pkr_invitations(id,event_id,issued_by,scope,role,audience,recipient_id,recipient_name,token_hash,request_key,max_uses,expires_at) SELECT ?,?,?,'club','member','account',?,'Club Quick Join QR',?,?,1,? WHERE EXISTS(SELECT 1 FROM event_members h WHERE h.event_id=? AND h.user_id=? AND h.role='host') AND NOT EXISTS(SELECT 1 FROM pkr_invitations i WHERE i.event_id=? AND "+rootFilter+(first?"":" AND i.revoked_at IS NULL")+")").bind(id,eventId,actor,actor,hash,key,QUICK_JOIN_EXPIRY,eventId,actor,eventId);
}
export async function quickJoinStatus(env:Env,eventId:string){
 const root=await current(env,eventId);
 if(!root)return {event_id:eventId,id:null,enabled:false,url:null,pending:0};
 if(!quickOpen(root))return {event_id:eventId,id:root.id,enabled:false,url:null,pending:0};
 const token=await rootToken(env,root);
 if(await phoneLookup(env,'invitation-v1-token',token)!==root.token_hash)throw Error('Quick Join token cannot be verified');
 const p=childPrefix(root.id);
 const count=await env.DB.prepare("SELECT count(*) AS n FROM pkr_invitation_claims c JOIN pkr_invitations i ON i.id=c.invitation_id WHERE i.event_id=? AND substr(i.id,1,?)=? AND i.revoked_at IS NULL AND c.status='pending'").bind(eventId,p.length,p).first<{n:number}>();
 return {event_id:eventId,id:root.id,enabled:true,url:env.FRONTEND_URL.replace(/\/$/,'')+'/invitations/accept/'+token,pending:count?.n||0};
}
export async function changeQuickJoin(env:Env,eventId:string,actor:string,action:'ensure'|'disable'|'rotate',expected:unknown){
 const root=await current(env,eventId);
 if(action==='ensure'){
  if(!root)await (await candidate(env,eventId,actor,true)).run();
 }else{
  if(!root||expected!==root.id)throw Error('Quick Join has changed. Refresh.');
  const p=childPrefix(root.id);
  // Revoking the anchor and outstanding requests is a single transaction.
  // Accepted memberships are not touched. No new request can race a revoke.
  const revoke=env.DB.prepare("UPDATE pkr_invitations SET revoked_at=unixepoch() WHERE event_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM event_members h WHERE h.event_id=pkr_invitations.event_id AND h.user_id=? AND h.role='host') AND (id=? OR (substr(id,1,?)=? AND NOT EXISTS(SELECT 1 FROM pkr_invitation_claims WHERE invitation_id=pkr_invitations.id AND status='accepted')))").bind(eventId,actor,root.id,p.length,p);
  if(action==='rotate')await env.DB.batch([revoke,await candidate(env,eventId,actor,false)]);
  else await revoke.run();
  await audit(env,root.id,actor,'revoked');
 }
 return quickJoinStatus(env,eventId);
}
export async function quickChildId(env:Env,rootId:string,userId:string){return childPrefix(rootId)+await phoneLookup(env,'quick-join-account',rootId+':'+userId)}
async function childRow(env:Env,root:InviteRow,user:string){
 const id=await quickChildId(env,root.id,user);
 const row=await env.DB.prepare(invitationSelect+' WHERE i.id=? AND i.event_id=? AND i.recipient_id=?').bind(id,root.event_id,user).first<InviteRow>();
 return {id,row};
}
export async function readQuickClaim(env:Env,root:InviteRow,user:string){
 const {id,row}=await childRow(env,root,user);
 const saved=row?await env.DB.prepare('SELECT status FROM pkr_invitation_claims WHERE invitation_id=? AND user_id=?').bind(id,user).first<{status:string}>():null;
 const access=await accessResult(env,root,user);
 const status=access.club_access&&quickOpen(root)?'accepted':saved?.status||'not_requested';
 const item=row||{...root,id,recipient_id:user,recipient_name:'Club QR membership request'};
 return {viewer_id:user,status,invitation:{...await invitationSummary(env,item),quick_join:true},existing_access:access,access:status==='accepted'&&access.club_access?access:null};
}
export async function requestQuickClaim(env:Env,root:InviteRow,user:string,review:unknown){
 const id=await quickChildId(env,root.id,user);
 const r=review as {viewer_id?:unknown;invitation_id?:unknown}|null;
 if(!r||r.viewer_id!==user||r.invitation_id!==id)throw Error('Reviewed account or club changed');
 const before=await readQuickClaim(env,root,user);
 if(before.status!=='not_requested')return {claim:before,inserted:false};
 if(!quickOpen(root))throw Error('Club QR is closed');
 const person=await env.DB.prepare('SELECT id,email,google_sub FROM users WHERE id=?').bind(user).first<{id:string;email:string;google_sub:string}>();
 if(!person?.email||!person.google_sub||person.google_sub.startsWith('approval:'))throw Error('Google account required');
 const hash=await phoneLookup(env,'quick-join-private-child',id);
 const key=await phoneLookup(env,'quick-join-private-key',id);
 // Account ID, club, member-only role and active anchor are checked at write
 // time. The existing triggers grant access only after explicit host approval.
 const writes=await env.DB.batch([
  env.DB.prepare("INSERT INTO pkr_invitations(id,event_id,issued_by,scope,role,audience,recipient_id,recipient_name,token_hash,request_key,max_uses,expires_at) SELECT ?,i.event_id,m.user_id,'club','member','group',?,'Club QR membership request',?,?,1,i.expires_at FROM pkr_invitations i JOIN event_members m ON m.event_id=i.event_id AND m.role='host' JOIN events e ON e.id=i.event_id AND e.status='active' WHERE i.id=? AND i.event_id=? AND i.revoked_at IS NULL AND i.expires_at>unixepoch() AND NOT EXISTS(SELECT 1 FROM event_members z WHERE z.event_id=i.event_id AND z.user_id=?) LIMIT 1 ON CONFLICT DO NOTHING").bind(id,user,hash,key,root.id,root.event_id,user),
  env.DB.prepare("INSERT INTO pkr_invitation_claims(invitation_id,user_id,status) SELECT child.id,?,'pending' FROM pkr_invitations child JOIN pkr_invitations anchor ON anchor.id=? AND anchor.event_id=child.event_id AND anchor.revoked_at IS NULL AND anchor.expires_at>unixepoch() WHERE child.id=? AND child.recipient_id=? AND child.revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM event_members m WHERE m.event_id=child.event_id AND m.user_id=?) ON CONFLICT(invitation_id,user_id) DO NOTHING").bind(user,root.id,id,user,user)
 ]);
 const fresh=await env.DB.prepare(invitationSelect+' WHERE i.id=? AND i.event_id=?').bind(root.id,root.event_id).first<InviteRow>();
 if(!fresh)throw Error('Club QR unavailable');
 const claim=await readQuickClaim(env,fresh,user);
 const inserted=writes[1].meta.changes===1;
 if(inserted)await audit(env,id,user,'requested');
 if(!['pending','accepted'].includes(claim.status))throw Error('Club QR request not confirmed');
 return {claim,inserted};
}
