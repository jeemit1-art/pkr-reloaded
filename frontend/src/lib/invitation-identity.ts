// Shared, read-only access and identity checks. No name-based account matching.
export type Identity = {id:string;email:string};
export type Recipient = {recipient_id:string|null;recipient_email:string|null;audience:string};
export function recipientMatches(invite:Recipient,person:Identity|null):boolean {
 if(!person||!person.id||invite.recipient_id&&invite.recipient_id!==person.id)return false;
 return invite.audience!=='email'||!!invite.recipient_email&&typeof person.email==='string'&&person.email.trim().toLowerCase()===invite.recipient_email;
}
export function reviewedClaim(review:unknown,viewer:string,invitation:string):boolean {
 // Older clients may omit the optional review. New clients bind both identities.
 if(review===undefined)return true;
 if(!review||typeof review!=='object')return false;
 const r=review as {viewer_id?:unknown;invitation_id?:unknown};
 return r.viewer_id===viewer&&r.invitation_id===invitation;
}
export function sameApprovalAccount(approved:unknown,current:string|null):boolean {
 // Missing legacy approval evidence is not proof of an approved identity.
 return (approved===null||typeof approved==='string'&&approved.length>0)&&approved===current;
}
export function recoverablePhoneAccount(person:{id:string;email:string;google_sub:string}|null,expected:string):boolean {
 return !!person&&person.id===expected&&person.email===''&&person.google_sub.startsWith('approval:');
}
export function restoredIdentity(expected:unknown,actual:unknown):boolean {
 return typeof expected==='string'&&expected.length>0&&expected===actual;
}
export function canReviewMembership(role:unknown):boolean{return role==='host'}
export type GuestUpdate={waitlist_status:string|null;waitlist_expires_at:number|null;status:string;checked_at?:number};
export function guestUpdateLabel(g:GuestUpdate,now=Math.floor(Date.now()/1000)):string{
 if(g.status!=='scheduled'&&g.status!=='lobby')return 'Game status: '+g.status;
 if(g.waitlist_status==='offered')return typeof g.waitlist_expires_at==='number'&&g.waitlist_expires_at>now?'Seat offer available — check your game before it expires.':'Seat offer expired — refresh your game.';
 if(g.waitlist_status==='waiting')return 'On the waitlist — check this game for updates.';
 if(g.waitlist_status==='withdrawn'||g.waitlist_status==='expired')return 'Waitlist '+g.waitlist_status+' — check the latest game details.';
 if(g.waitlist_status==='claimed')return 'Waitlist offer claimed — review your saved RSVP.';
 return 'Current game details — check the time and venue.';
}
