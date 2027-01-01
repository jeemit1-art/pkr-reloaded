import type {GuestGameData} from './invitation-api';
export type InvitedGameAction={kind:'rsvp';choice:string;seat:number|null}|{kind:'waitlist';action:'join'|'withdraw'};
export function verifyInvitedGame(value:GuestGameData,gameId:string,roomId?:string,requireClub=false){
 if(!value?.game||value.game.id!==gameId||!value.game.event_id||roomId&&value.game.event_id!==roomId||requireClub&&value.club_access!==true||!Array.isArray(value.choices)||!Array.isArray(value.occupied)||!Array.isArray(value.transfers))throw Error('This game is no longer available in your authorised records. Refresh or contact your host.');
 if(value.choices.some(c=>!c||typeof c.value!=='string'||!c.value||typeof c.label!=='string'||!['yes','no','maybe'].includes(c.status))||new Set(value.choices.map(c=>c.value)).size!==value.choices.length)throw Error('Saved RSVP choices could not be verified.');
 return value;
}
export function matchesInvitedAction(data:GuestGameData,action:InvitedGameAction){
 if(action.kind==='waitlist')return action.action==='join'?['waiting','offered'].includes(data.waitlist?.status||''):!data.waitlist||data.waitlist.status==='withdrawn';
 const choice=data.choices.find(c=>c.value===action.choice);
 if(!choice||!data.mine?.id||data.mine.arrival_option!==choice.value||data.mine.status!==choice.status)return false;
 const desired=choice.status==='yes'?action.seat:null;
 // The original server stores null in the RSVP when the host has already
 // assigned the member a physical seat. Do not silently move that assignment.
 return data.mine.seat_number===desired||desired!==null&&data.mine.seat_number===null&&data.result?.seat_number===desired;
}
export function reviewInvitedAction(data:GuestGameData,action:InvitedGameAction,now:number):InvitedGameAction{
 if(!['scheduled','lobby'].includes(data.game.status))throw Error('Responses are closed for this game.');
 const deadline=data.planning?.deadline_at,closed=data.planning?.deadline_closed||typeof deadline==='number'&&deadline<=now;
 if(closed&&!(action.kind==='waitlist'&&action.action==='withdraw'))throw Error('The RSVP deadline has passed. Contact your host.');
 if(action.kind==='waitlist')return action;
 const choice=data.choices.find(c=>c.value===action.choice);
 if(!choice)throw Error('Choose an available RSVP response.');
 const seat=choice.status==='yes'?action.seat:null;
 if(seat!==null&&(!Number.isSafeInteger(seat)||seat<1||seat>(data.game.seats||0)||data.occupied.includes(seat)))throw Error('This seat is no longer available. Review the saved seating before trying again.');
 return {...action,seat};
}
/** One intentional mutation at most; a lost acknowledgement is not a failure
 * or a reason to repeat a response that has already been saved. */
export async function saveInvitedAction(read:()=>Promise<GuestGameData>,write:(action:InvitedGameAction)=>Promise<unknown>,action:InvitedGameAction,active:()=>boolean,now:()=>number){
 const check=()=>{if(!active())throw Error('Account or game changed. Reopen this game.')};
 check();const before=await read();check();
 const request=reviewInvitedAction(before,action,now());
 if(matchesInvitedAction(before,request))return before;
 let failure:unknown;
 try{await write(request)}catch(e){failure=e}
 check();const after=await read();check();
 if(!matchesInvitedAction(after,request))throw Error((failure instanceof Error?failure.message+' ':'')+'The requested update is not confirmed in your saved game. Review and retry.');
 return after;
}
