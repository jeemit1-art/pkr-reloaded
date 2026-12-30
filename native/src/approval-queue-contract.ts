// Source-qualified identities. Never infer a shared account or merge requests
// from names, email addresses, mobile numbers or a guessed membership.
export type ApprovalSource='legacy-phone'|'account'|'phone';
export type ApprovalScope='club'|'game'|'both';
export type ApprovalRequest={
 id:string; source:ApprovalSource; event_id:string; request_id:string;
 invitation_id:string; account_id:string|null; contact_id:string|null;
 name:string; expected_member:string; phone:string|null;
 scope:ApprovalScope; game_id:string|null; role:'member'|'cohost';
 requested_at:number; recovery:boolean; rejoin:boolean;
 expires_at:number; state:'pending';
};
export type ApprovalQueue={event_id:string;viewer_id:string;checked_at:number;
 sources:{legacy_phone:boolean;unified:boolean};requests:ApprovalRequest[];count:number};
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,256}$/.test(x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=254&&!/[\u0000-\u001f]/.test(x);
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=253402300799;
const nullableId=(x:unknown)=>x===null||id(x);
export function approvalKey(r:Pick<ApprovalRequest,'source'|'request_id'|'invitation_id'|'account_id'>){
 return r.source==='legacy-phone'?'legacy-phone:'+r.request_id:r.source==='account'?'account:'+r.invitation_id+':'+r.account_id:'phone:'+r.invitation_id;
}
export function verifyApprovalRequest(value:unknown,eventId:string):ApprovalRequest{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid approval request.');
 const r=value as ApprovalRequest;
 if(!id(eventId)||r.event_id!==eventId||!['legacy-phone','account','phone'].includes(r.source)||!id(r.request_id)||!id(r.invitation_id)||!nullableId(r.account_id)||!nullableId(r.contact_id)||!label(r.name)||!label(r.expected_member)||!(r.phone===null||typeof r.phone==='string'&&r.phone.length<=32)||!['club','game','both'].includes(r.scope)||!nullableId(r.game_id)||((r.scope==='club')!==(r.game_id===null))||!['member','cohost'].includes(r.role)||r.scope!=='club'&&r.role!=='member'||!stamp(r.requested_at)||!stamp(r.expires_at)||r.requested_at>r.expires_at||typeof r.recovery!=='boolean'||typeof r.rejoin!=='boolean'||r.recovery&&r.rejoin||r.state!=='pending'||(r.source==='legacy-phone'&&(r.scope!=='club'||!id(r.contact_id)))||(r.source==='account'&&(!id(r.account_id)||r.request_id!==r.account_id))||(r.source==='phone'&&(!id(r.account_id)||r.request_id!==r.invitation_id))||r.id!==approvalKey(r))throw Error('Approval request identity or access scope is invalid.');
 return r;
}
export function sameApproval(a:ApprovalRequest,b:ApprovalRequest){
 return a.id===b.id&&a.event_id===b.event_id&&a.source===b.source&&a.request_id===b.request_id&&a.invitation_id===b.invitation_id&&a.account_id===b.account_id&&a.contact_id===b.contact_id&&a.scope===b.scope&&a.game_id===b.game_id&&a.role===b.role&&a.name===b.name&&a.expected_member===b.expected_member&&a.phone===b.phone&&a.recovery===b.recovery&&a.rejoin===b.rejoin&&a.requested_at===b.requested_at&&a.expires_at===b.expires_at&&a.state===b.state;
}
export function approvalSet(eventId:string,records:unknown[],at:number):ApprovalRequest[]{
 if(!Array.isArray(records)||!stamp(at))throw Error('Approval records unavailable.');
 const seen=new Map<string,ApprovalRequest>();
 for(const input of records){const r=verifyApprovalRequest(input,eventId);if(r.expires_at<=at)continue;
  const previous=seen.get(r.id);if(previous&&!sameApproval(previous,r))throw Error('Conflicting records for the same approval identity.');
  seen.set(r.id,r);
 }
 return [...seen.values()].sort((a,b)=>a.requested_at-b.requested_at||a.id.localeCompare(b.id));
}
export function verifyApprovalQueue(value:unknown,eventId:string,viewerId?:string):ApprovalQueue{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Approval records unavailable.');
 const q=value as ApprovalQueue;
 if(q.event_id!==eventId||!id(q.viewer_id)||viewerId!==undefined&&q.viewer_id!==viewerId||!stamp(q.checked_at)||!q.sources||typeof q.sources.legacy_phone!=='boolean'||typeof q.sources.unified!=='boolean'||!Array.isArray(q.requests)||!Number.isSafeInteger(q.count)||q.count<0)throw Error('Approval queue belongs to a different account or club, or is incomplete.');
 const rows=approvalSet(eventId,q.requests,q.checked_at);
 if(rows.length!==q.count||rows.length!==q.requests.length||rows.some(r=>r.source==='legacy-phone'?!q.sources.legacy_phone:!q.sources.unified))throw Error('Approval queue count or source could not be verified.');
 return {...q,requests:rows};
}
export function approvalScope(r:ApprovalRequest){return r.scope==='game'?'This game only (no club membership)':r.scope==='both'?'Club membership and selected game':'Club membership';}
export function approvalSource(r:ApprovalRequest){return r.source==='legacy-phone'?'Earlier phone invitation':r.source==='phone'?'Phone invitation':'Signed-in account invitation';}
export function approvalOutcome(r:ApprovalRequest,approve:boolean){if(!approve)return 'Decline recorded. The request is no longer awaiting approval.';return r.source==='account'?'Approval recorded. The recipient can reopen their invitation or refresh their signed-in access.':'Approval recorded. The recipient must return to the original private invitation on their original device and complete approval. Existing history is retained.';}
