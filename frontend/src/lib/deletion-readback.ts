// Identical web/native account deletion status contract. Only original saved
// requests are evidence; an unavailable read never means no request.
export type DeletionRecord={id:string;status:'requested'|'processing'|'completed'|'cancelled';requested_at:number;updated_at:number};
export function readDeletionRecord(value:unknown):DeletionRecord|null{
 if(!value||typeof value!=='object'||!Object.prototype.hasOwnProperty.call(value,'request'))throw Error('Saved deletion status could not be verified.');
 const r=(value as {request:DeletionRecord|null}).request;
 if(r===null)return null;
 if(!r||typeof r.id!=='string'||!r.id||!['requested','processing','completed','cancelled'].includes(r.status)||!Number.isSafeInteger(r.requested_at)||r.requested_at<0||!Number.isSafeInteger(r.updated_at)||r.updated_at<r.requested_at)throw Error('Saved deletion status could not be verified.');
 return r;
}
export const canRequestDeletion=(r:DeletionRecord|null)=>r===null||r.status==='cancelled';
const same=(a:DeletionRecord|null,b:DeletionRecord|null)=>a===null?b===null:!!b&&a.id===b.id&&a.status===b.status&&a.requested_at===b.requested_at&&a.updated_at===b.updated_at;
export function deletionStatusText(r:DeletionRecord|null){
 return r?'Current request: '+r.status:'No deletion request is currently recorded.';
}
export async function submitVerifiedDeletion(read:()=>Promise<unknown>,write:()=>Promise<unknown>,reviewed:DeletionRecord|null,active:()=>boolean):Promise<DeletionRecord>{
 const check=()=>{if(!active())throw Error('Your signed-in account changed. Reopen privacy settings.')};
 check();const before=readDeletionRecord(await read());check();
 // Another tab or a lost reply may already have created an active request.
 if(before&&!canRequestDeletion(before))return before;
 if(!canRequestDeletion(reviewed)||!same(before,reviewed))throw Error('The saved deletion status changed. Refresh and review it before submitting.');
 try{await write()}catch{/* The POST may have been accepted. Do not replay it. */}
 check();let after:DeletionRecord|null;
 try{after=readDeletionRecord(await read())}catch{throw Error('The request could not be verified. Refresh its saved status before trying again.')}
 check();if(!after||canRequestDeletion(after))throw Error('No new deletion request was confirmed. Refresh its saved status before trying again.');
 return after;
}
