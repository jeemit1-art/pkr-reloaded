// Same presentation/readback contract on web and native. The existing
// authenticated RSVP board remains the only source of saved policy.
export type RsvpPolicy={rsvp_deadline_hours:number;reminder_day:boolean;reminder_soon:boolean;reminder_deadline:boolean};
type Board={event:{id:string};game:{id:string;status:string;scheduled_at:number};planning?:RsvpPolicy};
export function normaliseRsvpPolicy(value:RsvpPolicy){
 if(!value||!Number.isInteger(value.rsvp_deadline_hours)||value.rsvp_deadline_hours<0||value.rsvp_deadline_hours>168||typeof value.reminder_day!=='boolean'||typeof value.reminder_soon!=='boolean'||typeof value.reminder_deadline!=='boolean')throw Error('Choose a valid cutoff from 0 to 168 hours and valid reminders.');
 return {rsvp_deadline_hours:value.rsvp_deadline_hours,reminder_day:value.reminder_day,reminder_soon:value.reminder_soon,reminder_deadline:value.rsvp_deadline_hours>0&&value.reminder_deadline};
}
export function sameRsvpPolicy(a:RsvpPolicy,b:RsvpPolicy){
 const x=normaliseRsvpPolicy(a),y=normaliseRsvpPolicy(b);
 return x.rsvp_deadline_hours===y.rsvp_deadline_hours&&x.reminder_day===y.reminder_day&&x.reminder_soon===y.reminder_soon&&x.reminder_deadline===y.reminder_deadline;
}
export function reviewRsvpPolicy(value:RsvpPolicy,scheduledAt:number,now:number){
 const result=normaliseRsvpPolicy(value);
 if(!Number.isSafeInteger(scheduledAt)||!Number.isFinite(now)||scheduledAt<=now||result.rsvp_deadline_hours>0&&scheduledAt-result.rsvp_deadline_hours*3600<=now)throw Error('Choose a future cutoff of 1–168 hours, or 0 to reopen before the game starts.');
 return result;
}
export function savedRsvpPolicy(board:Board,gameId:string,scheduledAt:number,eventId?:string){
 if(!board?.game||!board.event?.id||board.game.id!==gameId||board.game.scheduled_at!==scheduledAt||!['scheduled','lobby'].includes(board.game.status)||eventId&&board.event.id!==eventId||!board.planning)throw Error('The saved session changed or is unavailable. Reopen its RSVP settings.');
 return normaliseRsvpPolicy(board.planning);
}
export async function saveVerifiedRsvpPolicy(read:()=>Promise<Board>,write:(policy:RsvpPolicy)=>Promise<unknown>,scope:{gameId:string;scheduledAt:number;eventId?:string},before:RsvpPolicy,desired:RsvpPolicy,active:()=>boolean,now:()=>number){
 const check=()=>{if(!active())throw Error('Account or session changed. Reopen RSVP settings.')};
 const requested=normaliseRsvpPolicy(desired);
 check();const original=await read();check();
 const saved=savedRsvpPolicy(original,scope.gameId,scope.scheduledAt,scope.eventId);
 if(sameRsvpPolicy(saved,requested))return saved;
 if(!sameRsvpPolicy(saved,before))throw Error('Another host changed the saved settings. Review the latest settings before saving.');
 reviewRsvpPolicy(requested,scope.scheduledAt,now());check();
 try{await write(requested)}catch{/* A lost reply may still mean a successful save. Never replay automatically. */}
 check();const latest=await read();check();
 const verified=savedRsvpPolicy(latest,scope.gameId,scope.scheduledAt,scope.eventId);
 if(!sameRsvpPolicy(verified,requested))throw Error('The requested deadline and reminders are not confirmed in saved records. Review and retry.');
 return verified;
}
