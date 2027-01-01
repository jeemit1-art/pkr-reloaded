import type {Env} from './types';
import {checkedIdentityEvidence,type IdentityEvidence} from './batch4-identity-contract';
const ACCOUNT="SELECT id,google_sub,email,EXISTS(SELECT 1 FROM event_members WHERE user_id=users.id) AS has_membership FROM users WHERE id=?";
const PHONE="SELECT verified_at FROM verified_phone_identities WHERE user_id=?";
const RECOVERY="SELECT p.status FROM pkr_invitation_phone_claims p JOIN pkr_invitations i ON i.id=p.invitation_id JOIN events e ON e.id=i.event_id WHERE p.account_id=? AND p.recovery=1 AND p.status IN ('pending','approved') AND i.recipient_id=p.account_id AND i.revoked_at IS NULL AND i.expires_at>? AND e.status='active' ORDER BY CASE p.status WHEN 'approved' THEN 0 ELSE 1 END LIMIT 1";
export async function readIdentityEvidence(env:Pick<Env,'DB'|'PKR_PHONE_MEMBERS_V1'|'PKR_INVITATIONS_V1'|'PKR_NATIVE_GOOGLE'>,account:string,now=Math.floor(Date.now()/1000)):Promise<IdentityEvidence|null>{
 const user=await env.DB.prepare(ACCOUNT).bind(account).first<{id:string;google_sub:string;email:string;has_membership:number}>();
 if(!user||user.id!==account)return null;
 const provider=typeof user.google_sub==='string'&&user.google_sub.startsWith('approval:')?'host_approved':typeof user.google_sub==='string'&&!!user.google_sub&&typeof user.email==='string'&&!!user.email?'google':'unknown';
 let phone:IdentityEvidence['phone_ownership']='unavailable',verified:number|null=null,recovery:IdentityEvidence['unified_recovery']='unavailable';
 if(env.PKR_PHONE_MEMBERS_V1==='1')try{const p=await env.DB.prepare(PHONE).bind(account).first<{verified_at:number}>();if(p&&Number.isSafeInteger(p.verified_at)&&p.verified_at>0&&p.verified_at<=now){phone='verified';verified=p.verified_at}else if(!p)phone='not_recorded'}catch{}
 if(env.PKR_INVITATIONS_V1==='1')try{const r=await env.DB.prepare(RECOVERY).bind(account,now).first<{status:string}>();recovery=r?.status==='approved'?'approved':r?.status==='pending'?'pending':!r?'none_recorded':'unavailable'}catch{}
 const after=await env.DB.prepare(ACCOUNT).bind(account).first<typeof user>();
 if(!after||after.google_sub!==user.google_sub||after.email!==user.email||after.has_membership!==user.has_membership)return null;
 return checkedIdentityEvidence({account_id:account,provider,phone_ownership:phone,phone_verified_at:verified,unified_recovery:recovery,google_link_eligible:env.PKR_NATIVE_GOOGLE==='1'&&provider==='host_approved'&&user.has_membership===1,checked_at:now},account);
}
