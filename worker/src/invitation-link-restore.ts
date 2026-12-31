import {originalExpiryHours} from './invitation-lifecycle';
// Recover a valid existing link from its original encrypted/hashed inputs.
// Never mint a new invitation, store plaintext tokens or infer identity from a name.
export type SavedLink={id:string;event_id:string;scope:string;game_id:string|null;role:string;audience:string;recipient_id:string|null;recipient_email:string|null;recipient_name:string;max_uses:number;created_at:number;expires_at:number;request_key:string;token_hash:string};
export async function recoverOriginalToken(i:SavedLink,phone:string|null,lookup:(scope:string,value:string)=>Promise<string>){
 const hours=originalExpiryHours(i.created_at,i.expires_at);
 const fingerprint=await lookup('invitation-v1-input',JSON.stringify([i.scope,i.game_id,i.role,i.audience,i.recipient_id,i.recipient_email,phone,i.recipient_name,i.max_uses,hours]));
 const token=await lookup('invitation-v1-secret',i.request_key+':'+fingerprint);
 if(await lookup('invitation-v1-token',token)!==i.token_hash)throw Error('Original link cannot be verified. Do not issue another automatically.');
 return token;
}
// D1 evaluates this predicate atomically with the share-count update.
export const ACTIVE_INVITE_SQL=`revoked_at IS NULL AND expires_at>unixepoch()
 AND EXISTS(SELECT 1 FROM events e WHERE e.id=pkr_invitations.event_id AND e.status='active')
 AND (game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=pkr_invitations.game_id AND g.event_id=pkr_invitations.event_id AND g.status IN ('scheduled','lobby')))
 AND (SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=pkr_invitations.id AND c.status='accepted')<max_uses`;
