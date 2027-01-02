import type {Env} from './types';
import {memberChange,sameMemberState,validateMembershipSnapshot,verifiedMemberChange,type MemberState,type MembershipEvent,type MembershipSnapshot,type MemberChange} from './batch4-membership-contract';
// Optional schema is accessed through named SQL constants and covered by
// disposable SQLite tests. Missing/disabled schema never changes legacy paths.
export const MEMBER_POLICY_SQL="SELECT enabled,installed_at FROM pkr_member_audit_policy WHERE id=1";
const OWNER_SQL="SELECT e.status FROM events e JOIN event_members h ON h.event_id=e.id AND h.user_id=e.host_id AND h.role='host' WHERE e.id=? AND e.host_id=?";
export async function membershipPolicy(db:D1Database){try{const p=await db.prepare(MEMBER_POLICY_SQL).first<{enabled:number;installed_at:number}>();return p?.enabled===1&&Number.isSafeInteger(p.installed_at)&&p.installed_at>0?p:null}catch{return null}}
const MEMBERS_SQL="WITH latest AS (SELECT user_id,MAX(id) id FROM pkr_member_audit_events WHERE event_id=? GROUP BY user_id), ids AS (SELECT user_id FROM event_members WHERE event_id=? UNION SELECT a.user_id FROM latest l JOIN pkr_member_audit_events a ON a.id=l.id WHERE a.new_role IS NULL) SELECT u.id AS user_id,u.name,m.role,m.joined_at,l.id AS last_event FROM ids JOIN users u ON u.id=ids.user_id LEFT JOIN event_members m ON m.event_id=? AND m.user_id=u.id LEFT JOIN latest l ON l.user_id=u.id ORDER BY CASE WHEN m.role='host' THEN 0 WHEN m.role IS NOT NULL THEN 1 ELSE 2 END,u.name,u.id LIMIT 501";
const EVENTS_SQL="SELECT a.id,a.user_id,a.actor_id,u.name AS actor_name,a.old_role,a.new_role,a.action,a.source,a.request_id,a.created_at FROM pkr_member_audit_events a LEFT JOIN users u ON u.id=a.actor_id WHERE a.event_id=? ORDER BY a.id DESC LIMIT 501";
export async function readMembership(db:D1Database,room:string,viewer:string):Promise<MembershipSnapshot|null>{
 const owner=await db.prepare(OWNER_SQL).bind(room,viewer).first<{status:string}>();
 if(!owner)return null;
 const p=await membershipPolicy(db);
 if(!p)return {available:false,club_id:room,viewer_id:viewer,reason:'Membership audit is not enabled for this environment.'};
 const results=await db.batch([db.prepare(OWNER_SQL).bind(room,viewer),db.prepare(MEMBER_POLICY_SQL),db.prepare(MEMBERS_SQL).bind(room,room,room),db.prepare(EVENTS_SQL).bind(room)]);
 const o=results[0].results[0] as {status:string}|undefined,policy=results[1].results[0] as typeof p|undefined;
 if(!o||policy?.enabled!==1||policy.installed_at!==p.installed_at)return null;
 const entries=results[2].results as MemberState[],events=results[3].results as MembershipEvent[];
 return validateMembershipSnapshot({available:true,club_id:room,viewer_id:viewer,installed_at:p.installed_at,complete:entries.length<=500,history_complete:events.length<=500,entries:entries.slice(0,500),events:events.slice(0,500)},room,viewer);
}
// Actor lookup is inside the same transaction as the mutation. A stale
// snapshot, removed actor, disabled policy, archived club or invalid target
// makes actor_id NULL, violating its NOT NULL constraint and rolling back.
export const MEMBER_GUARD_SQL="INSERT INTO pkr_member_audit_context(event_id,user_id,actor_id,request_id) VALUES(?,?,(SELECT h.user_id FROM events e JOIN event_members h ON h.event_id=e.id AND h.user_id=e.host_id AND h.role='host' JOIN users u ON u.id=? WHERE e.id=? AND e.host_id=? AND e.status='active' AND u.id<>h.user_id AND EXISTS(SELECT 1 FROM pkr_member_audit_policy WHERE id=1 AND enabled=1) AND (SELECT role FROM event_members WHERE event_id=e.id AND user_id=u.id) IS ? AND (SELECT joined_at FROM event_members WHERE event_id=e.id AND user_id=u.id) IS ? AND (SELECT MAX(id) FROM pkr_member_audit_events WHERE event_id=e.id AND user_id=u.id) IS ? AND (? IS NOT NULL OR EXISTS(SELECT 1 FROM pkr_member_audit_events WHERE id=? AND event_id=e.id AND user_id=u.id AND new_role IS NULL AND old_role IN ('member','cohost')))),?)";
const ARCHIVE="DELETE FROM event_members WHERE event_id=? AND user_id=? AND role=? AND role<>'host'";
const ROLE="UPDATE event_members SET role=? WHERE event_id=? AND user_id=? AND role=? AND role<>'host'";
const RESTORE="INSERT INTO event_members(event_id,user_id,role) VALUES(?,?,'member')";
const CLEAR="DELETE FROM pkr_member_audit_context WHERE event_id=? AND user_id=? AND request_id=?";
export async function writeMembership(env:Pick<Env,'DB'|'PKR_PHONE_MEMBERS_V1'>,room:string,actor:string,target:string,change:MemberChange){
 const db=env.DB,before=await readMembership(db,room,actor);
 if(!before?.available||!before.complete)throw Error('Membership audit unavailable or roster incomplete.');
 const entry=before.entries.find(e=>e.user_id===target);
 if(!entry)throw Error('Saved member not found.');
 const expected=memberChange(entry,actor,change.action,change.next_role);
 if(expected.role!==change.role||expected.joined_at!==change.joined_at||expected.last_event!==change.last_event)throw Error('Membership changed. Review again.');
 const requestId=crypto.randomUUID();
 const statements=[db.prepare(MEMBER_GUARD_SQL).bind(room,target,target,room,actor,entry.role,entry.joined_at,entry.last_event,entry.role,entry.last_event,requestId)];
 if(change.action==='archive'){
  if(env.PKR_PHONE_MEMBERS_V1==='1')statements.push(db.prepare('DELETE FROM group_phone_invites WHERE event_id=? AND contact_id IN (SELECT id FROM group_phone_contacts WHERE event_id=? AND user_id=?)').bind(room,room,target));
  statements.push(db.prepare(ARCHIVE).bind(room,target,entry.role));
 }else if(change.action==='role')statements.push(db.prepare(ROLE).bind(change.next_role,room,target,entry.role));
 else statements.push(db.prepare(RESTORE).bind(room,target));
 statements.push(db.prepare(CLEAR).bind(room,target,requestId));
 const result=await db.batch(statements);
 if(result.some(r=>!r.success)||result[result.length-2].meta.changes!==1||result[result.length-1].meta.changes!==1)throw Error('Membership update not confirmed. Refresh before retrying.');
 const after=await readMembership(db,room,actor);
 if(!after||!verifiedMemberChange(after,entry,change,requestId,actor))throw Error('Saved membership change not verified. Refresh before retrying.');
 return {ok:true,request_id:requestId};
}
