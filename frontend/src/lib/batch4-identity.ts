export type IdentityEvidence={account_id:string;provider:'google'|'host_approved'|'unknown';phone_ownership:'verified'|'not_recorded'|'unavailable';phone_verified_at:number|null;unified_recovery:'pending'|'approved'|'none_recorded'|'unavailable';google_link_eligible:boolean;checked_at:number};
export function checkedIdentityEvidence(raw:unknown,accountId:string):IdentityEvidence{
 const x=raw as IdentityEvidence;
 if(!x||x.account_id!==accountId||!['google','host_approved','unknown'].includes(x.provider)||!['verified','not_recorded','unavailable'].includes(x.phone_ownership)||!['pending','approved','none_recorded','unavailable'].includes(x.unified_recovery)||typeof x.google_link_eligible!=='boolean'||!Number.isSafeInteger(x.checked_at)||x.checked_at<=0||x.phone_ownership==='verified'&&(!Number.isSafeInteger(x.phone_verified_at)||x.phone_verified_at===null||x.phone_verified_at<=0||x.phone_verified_at>x.checked_at)||x.phone_ownership!=='verified'&&x.phone_verified_at!==null||x.google_link_eligible&&x.provider!=='host_approved')throw Error('Saved account evidence could not be verified.');
 return x;
}
