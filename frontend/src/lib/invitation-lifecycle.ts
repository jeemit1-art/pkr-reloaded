// Read-only invitation evidence shared across Worker, web and native.
export type Scope='club'|'game'|'both';
export type LinkState='active'|'accepted'|'expired'|'revoked'|'closed';
export type LinkEvidence={id:string;event_id:string;game_id:string|null;scope:Scope;role:string;event_status:string;game_status:string|null;created_at:number;expires_at:number;revoked_at:number|null;accepted:number;max_uses:number;share_count:number;last_shared_at:number|null;issued_by:string;issuer_name:string|null};
export type AccountEvidence={user_id:string;player:string|null;status:string;created_at:number;decided_at:number|null;decided_by:string|null;decision_actor:string|null};
export type PhoneEvidence={account_id:string;requested_name:string;recovery:number;status:string;created_at:number;decided_at:number|null;decided_by:string|null;decision_actor:string|null;completed_at:number|null};
export type AuditEvidence={id:string;actor_id:string|null;actor_name:string|null;action:string;created_at:number};
export type TimelineEvent={id:string;kind:'created'|'share_initiated'|'requested'|'approved'|'accepted'|'declined'|'completed'|'revoked'|'game_access_revoked';at:number;actor_id:string|null;actor_name:string|null;subject?:string};
export type RecipientAction={identity:string;name:string;action:'await_host'|'resume_phone'|'complete'|'closed'|'declined';detail:string};
export type InvitationHistory={event_id:string;invitation_id:string;checked_at:number;state:LinkState;expires_at:number;remaining_seconds:number;accepted:number;max_uses:number;events:TimelineEvent[];actions:RecipientAction[];warnings:string[]};
export function linkState(i:Pick<LinkEvidence,'revoked_at'|'event_status'|'game_id'|'game_status'|'accepted'|'max_uses'|'expires_at'>,now:number):LinkState{
 if(i.revoked_at!==null&&i.revoked_at!==undefined)return 'revoked';
 if(i.event_status!=='active'||i.game_id&&!['scheduled','lobby'].includes(i.game_status||''))return 'closed';
 if(i.accepted>=i.max_uses)return 'accepted';
 return i.expires_at<=now?'expired':'active';
}
export function accessPreview(scope:Scope,role:string){return scope==='game'?'One selected game and personal game records only; no new club membership.':scope==='both'?'Club membership as a player and access to the selected game; RSVP is separate.':role==='cohost'?'Ongoing club access as a co-host (existing member roles are preserved).':'Ongoing club membership as a player (existing member roles are preserved).'}
export function canShare(i:{state:string;expires_at:number;accepted:number;max_uses:number},now=Math.floor(Date.now()/1000)){return i.state==='active'&&Number.isSafeInteger(i.expires_at)&&i.expires_at>now&&i.accepted<i.max_uses}
export function canReplace(i:{state:string;accepted:number}){return i.accepted===0&&['active','expired','revoked'].includes(i.state)}
export function remainingLabel(seconds:number|undefined){if(!Number.isSafeInteger(seconds)||seconds===undefined||seconds<0)return 'Remaining time unavailable';if(seconds===0)return 'Expiry reached';const minutes=Math.ceil(seconds/60);return minutes>=60?Math.floor(minutes/60)+'h '+minutes%60+'m remaining at last check':minutes+'m remaining at last check'}
export const timelineLabel=(kind:TimelineEvent['kind'])=>({created:'Created',share_initiated:'Share initiated (not delivery)',requested:'Approval requested',approved:'Host approval recorded',accepted:'Account access granted',declined:'Declined',completed:'Phone approval completed',revoked:'Link revoked',game_access_revoked:'Game access revoked'})[kind];
export const pendingAction=(state:string)=>state==='active'?'Awaiting host approval':'Request closed; ask the host for a new invitation.';
export function originalExpiryHours(created:number,expires:number){const h=Math.round((expires-created)/3600);if(!Number.isSafeInteger(created)||!Number.isSafeInteger(expires)||h<1||h>168||Math.abs(expires-created-h*3600)>120)throw Error('Original expiry duration unavailable.');return h}
export function invitationHistory(i:LinkEvidence,accounts:AccountEvidence[],phones:PhoneEvidence[],audit:AuditEvidence[],now:number):InvitationHistory{
 const state=linkState(i,now),events:TimelineEvent[]=[],actions:RecipientAction[]=[],warnings:string[]=[];
 const add=(id:string,kind:TimelineEvent['kind'],at:number|null,actor_id:string|null,actor_name:string|null,subject?:string)=>{if(Number.isSafeInteger(at)&&at!==null&&at>0)events.push({id,kind,at,actor_id,actor_name,subject});else warnings.push('Timestamp unavailable for '+timelineLabel(kind)+(subject?' ('+subject+')':''));};
 add('created','created',i.created_at,i.issued_by,i.issuer_name);
 for(const a of audit)if(a.action==='share_initiated'||a.action==='game_access_revoked')add('audit:'+a.id,a.action,a.created_at,a.actor_id,a.actor_name);
 const shares=events.filter(e=>e.kind==='share_initiated').length;
 if(shares!==i.share_count)warnings.push('Recorded share count differs from detailed events. Missing share times or actors are unknown.');
 if(i.revoked_at!==null){const evidence=audit.find(a=>a.action==='revoked'&&a.created_at===i.revoked_at);add('revoked','revoked',i.revoked_at,evidence?.actor_id??null,evidence?.actor_name??null)}
 for(const a of accounts){
  // A completed phone claim creates an account claim in the same transaction. Do not count that as another recipient action.
  if(phones.some(p=>p.account_id===a.user_id&&p.status==='completed')&&a.status==='accepted')continue;
  const id='account:'+a.user_id,name=a.player||'Account '+a.user_id;
  if(a.status!=='accepted'||a.decided_by)add(id+':request','requested',a.created_at,a.user_id,a.player,name);
  if(a.status==='accepted'){if(a.decided_by)add(id+':approval','approved',a.decided_at,a.decided_by,a.decision_actor,name);add(id+':accepted','accepted',a.decided_at,a.decided_by||a.user_id,a.decided_by?a.decision_actor:a.player,name)}
  else if(a.status==='declined')add(id+':declined','declined',a.decided_at,a.decided_by,a.decision_actor,name);
  const action=a.status==='accepted'?'complete':a.status==='declined'?'declined':state==='active'?'await_host':'closed';
  actions.push({identity:id,name,action,detail:action==='complete'?'Access granted to the original account. No further joining action.':action==='declined'?'Request declined.':pendingAction(state)});
 }
 for(const p of phones){const id='phone:'+p.account_id,name=p.requested_name;
  add(id+':request','requested',p.created_at,null,null,name);
  if(['approved','completed','declined'].includes(p.status))add(id+':decision',p.status==='declined'?'declined':'approved',p.decided_at,p.decided_by,p.decision_actor,name);
  if(p.status==='completed')add(id+':complete','completed',p.completed_at,p.account_id,null,name);
  const action=p.status==='completed'?'complete':p.status==='declined'?'declined':state!=='active'?'closed':p.status==='approved'?'resume_phone':'await_host';
  actions.push({identity:id,name,action,detail:action==='complete'?'Original phone account access granted. No further joining action.':action==='resume_phone'?'Recipient must reopen the original private link on the original device and check phone approval.':action==='declined'?'Request declined.':pendingAction(state)});
 }
 if(!accounts.length&&!phones.length&&state==='active')warnings.push('No recipient claim is recorded. Opening a link or sharing it does not establish delivery or acceptance.');
 if(events.filter(e=>e.kind==='accepted'||e.kind==='completed').length!==i.accepted)warnings.push('Some acceptance details are unavailable. The saved accepted-use count is authoritative.');
 const order:TimelineEvent['kind'][]=['created','share_initiated','requested','approved','accepted','completed','declined','revoked','game_access_revoked'];
 events.sort((a,b)=>a.at-b.at||order.indexOf(a.kind)-order.indexOf(b.kind)||a.id.localeCompare(b.id));
 return {event_id:i.event_id,invitation_id:i.id,checked_at:now,state,expires_at:i.expires_at,remaining_seconds:Math.max(0,i.expires_at-now),accepted:i.accepted,max_uses:i.max_uses,events,actions,warnings:[...new Set(warnings)]};
}
