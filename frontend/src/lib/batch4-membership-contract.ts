export type MemberRole='host'|'cohost'|'member';
export type MemberState={user_id:string;name:string;role:MemberRole|null;joined_at:number|null;last_event:number|null};
export type MembershipEvent={id:number;user_id:string;actor_id:string|null;actor_name:string|null;old_role:MemberRole|null;new_role:MemberRole|null;action:'joined'|'restored'|'archived'|'role_changed';source:'host_review'|'existing_membership_flow';request_id:string|null;created_at:number};
export type MembershipSnapshot={available:true;club_id:string;viewer_id:string;installed_at:number;complete:boolean;history_complete:boolean;entries:MemberState[];events:MembershipEvent[]}|{available:false;club_id:string;viewer_id:string;reason:string};
export type MemberChange={action:'archive'|'restore'|'role';role:MemberRole|null;joined_at:number|null;last_event:number|null;next_role:'member'|'cohost'|null};
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const pos=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const role=(v:unknown)=>v===null||v==='host'||v==='cohost'||v==='member';
export function validateMembershipSnapshot(raw:unknown,room:string,viewer:string):MembershipSnapshot{
 const x=raw as MembershipSnapshot;
 if(!x||x.club_id!==room||x.viewer_id!==viewer||typeof x.available!=='boolean')throw Error('Membership scope could not be verified.');
 if(!x.available){if(typeof x.reason!=='string')throw Error('Membership availability could not be verified.');return x;}
 if(!pos(x.installed_at)||typeof x.complete!=='boolean'||typeof x.history_complete!=='boolean'||!Array.isArray(x.entries)||!Array.isArray(x.events)||x.entries.length>500||x.events.length>500)throw Error('Membership history could not be verified.');
 const seen=new Set<string>(),events=new Set<number>();
 for(const e of x.entries){
  if(!id(e.user_id)||!id(e.name)||seen.has(e.user_id)||!role(e.role)||e.role!==null&&!pos(e.joined_at)||e.role===null&&(e.joined_at!==null||!pos(e.last_event))||e.last_event!==null&&!pos(e.last_event))throw Error('Invalid membership row.');
  seen.add(e.user_id);
 }
 if(!x.entries.some(e=>e.user_id===viewer&&e.role==='host'))throw Error('Host access changed.');
 for(const e of x.events){
  if(!pos(e.id)||events.has(e.id)||!id(e.user_id)||e.actor_id!==null&&!id(e.actor_id)||e.actor_name!==null&&!id(e.actor_name)||!role(e.old_role)||!role(e.new_role)||!pos(e.created_at)||!['host_review','existing_membership_flow'].includes(e.source)||e.request_id!==null&&!id(e.request_id))throw Error('Invalid membership event.');
  const ok=e.action==='joined'||e.action==='restored'?e.old_role===null&&e.new_role!==null:e.action==='archived'?e.old_role!==null&&e.new_role===null:e.action==='role_changed'&&e.old_role!==null&&e.new_role!==null&&e.old_role!==e.new_role;
  if(!ok)throw Error('Invalid membership transition.');events.add(e.id);
 }
 return x;
}
export function memberChange(entry:MemberState,viewer:string,action:MemberChange['action'],next:'member'|'cohost'|null):MemberChange{
 if(!entry||entry.user_id===viewer||entry.role==='host')throw Error('The original club host cannot be changed.');
 if(action==='archive'&&entry.role!==null&&next===null||action==='restore'&&entry.role===null&&pos(entry.last_event)&&next==='member'||action==='role'&&entry.role!==null&&(next==='member'||next==='cohost')&&next!==entry.role)return {action,role:entry.role,joined_at:entry.joined_at,last_event:entry.last_event,next_role:next};
 throw Error('Review the current membership and choose a valid change.');
}
export function sameMemberState(a:MemberState,b:MemberState|undefined){return !!b&&a.user_id===b.user_id&&a.name===b.name&&a.role===b.role&&a.joined_at===b.joined_at&&a.last_event===b.last_event}
export function verifiedMemberChange(after:MembershipSnapshot,entry:MemberState,change:MemberChange,requestId:string,actor:string){
 if(!after.available||!after.complete)return false;
 const e=after.entries.find(x=>x.user_id===entry.user_id),a=after.events.find(x=>x.request_id===requestId);
 return !!e&&!!a&&e.last_event===a.id&&e.role===change.next_role&&a.user_id===entry.user_id&&a.actor_id===actor&&a.old_role===entry.role&&a.new_role===change.next_role&&a.source==='host_review'&&a.action===(change.action==='role'?'role_changed':change.action==='archive'?'archived':'restored');
}
