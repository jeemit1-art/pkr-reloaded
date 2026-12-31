import {sameApproval,verifyApprovalQueue,type ApprovalQueue,type ApprovalRequest} from './approval-queue-contract.ts';

// Keep source-specific write routes and IDs. The combined read model does not
// create accounts, promote roles, merge identities or invent a new decision.
export function approvalDecision(r:ApprovalRequest,approve:boolean){
 const club=encodeURIComponent(r.event_id),original=encodeURIComponent(r.invitation_id);
 if(r.source==='legacy-phone')return {path:`/events/${club}/join-requests/${encodeURIComponent(r.request_id)}/decision`,body:{approve}};
 const base=`/invitations/v1/clubs/${club}/${original}`;
 if(r.source==='account')return {path:base+'/decide',body:{user_id:r.account_id,approve}};
 return {path:base+'/phone-decision',body:{approve,...(approve?{confirm:'HOST_VERIFIED_ORIGINAL_OR_NEW_IDENTITY'}:{})}};
}
export function approvalAcknowledged(r:ApprovalRequest,approve:boolean,value:unknown){
 if(!value||typeof value!=='object')return false;
 const a=value as {ok?:unknown;approved?:unknown;status?:unknown};
 return a.ok===true&&(r.source==='legacy-phone'?a.approved===approve:a.status===(approve?(r.source==='phone'?'approved':'accepted'):'declined'));
}
type ApprovalAdapter={read:()=>Promise<unknown>;write:(path:string,body:unknown)=>Promise<unknown>;current?:()=>boolean};
export async function reviewApproval(roomId:string,viewerId:string,expected:ApprovalRequest,approve:boolean,adapter:ApprovalAdapter):Promise<ApprovalQueue>{
 if(!viewerId||expected.event_id!==roomId||typeof approve!=='boolean')throw Error('Approval scope changed.');
 const current=()=>{if(adapter.current&&!adapter.current())throw Error('The selected account or club changed.');};
 current();
 const before=verifyApprovalQueue(await adapter.read(),roomId,viewerId);
 current();
 const saved=before.requests.find(r=>r.id===expected.id);
 if(!saved||!sameApproval(expected,saved))throw Error('The saved approval request changed. Review the latest queue.');
 const {path,body}=approvalDecision(saved,approve);
 // Never automatically repeat a decision following a lost response.
 const ack=await adapter.write(path,body);
 current();
 if(!approvalAcknowledged(saved,approve,ack))throw Error('The decision acknowledgement could not be verified. Refresh before trying again.');
 const after=verifyApprovalQueue(await adapter.read(),roomId,viewerId);
 current();
 if(after.requests.some(r=>r.id===expected.id))throw Error('The decision has not been confirmed by the saved queue. Refresh before trying again.');
 return after;
}
