// Pre-game only: pure validation and review of canonical saved records.
import type {RoomMember,RoomDetail,RsvpBoard,Player} from './api';
import {verifyLive,type LiveDetail,type LivePlayer} from './host-records.ts';
export type PreGameDetail=LiveDetail&{notes:string|null};
export type Snapshot={game:PreGameDetail;board:RsvpBoard;members:RoomMember[]};
export type SessionEdit={scheduled_at:number;location:string;notes:string;seats:number};
export type Reply={value:string;label:string;status:'yes'|'maybe'|'no'};
export type Choices={options:string[];responses:Reply[]};
export type SeatEdit={userId:string;seat:number|null;remove:boolean};
export const isPreGame=(g:{status:string})=>g.status==='scheduled'||g.status==='lobby';
const whole=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=300;
const norm=(v:string)=>v.trim().toLocaleLowerCase('en-AU');
const seatOk=(v:unknown,n:number)=>v===null||whole(v)&&v>=1&&v<=n;
const cleanText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max&&!/[<>\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
const preset:Record<string,Reply['status']>={late:'yes',maybe:'maybe','not-coming':'no'};
export function validChoices(v:Choices):Choices{
 if(!Array.isArray(v.options)||!Array.isArray(v.responses)||v.options.some(t=>typeof t!=='string')||v.responses.some(r=>!r||typeof r.label!=='string'))throw Error('Saved arrival choices are unavailable.');
 const options=v.options.map(t=>t.trim()).sort(),responses=v.responses.map(r=>({value:r.value,label:r.label.trim().replace(/\s+/g,' '),status:r.status}));
 if(options.length<1||options.length>8||options.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||new Set(options).size!==options.length||responses.length<3||responses.length>8||responses.some(r=>! /^(late|maybe|not-coming|custom-[a-z0-9]{8,32})$/.test(r.value)||!['yes','maybe','no'].includes(r.status)||r.label.length<2||!cleanText(r.label,40)||r.value in preset&&r.status!==preset[r.value])||new Set(responses.map(r=>r.value)).size!==responses.length||new Set(responses.map(r=>norm(r.label))).size!==responses.length||Object.keys(preset).some(k=>!responses.some(r=>r.value===k)))throw Error('Use 1–8 unique arrival times and 3–8 unique replies. Keep the original attendance meanings.');
 return {options,responses};
}
export function boardChoices(b:RsvpBoard){if(!b.responses)throw Error('The server did not return explicit RSVP replies. Refresh before editing.');return validChoices({options:b.options,responses:b.responses})}
export function reviewChoices(b:RsvpBoard,next:Choices){const before=boardChoices(b),v=validChoices(next);for(const g of b.guests){if(!g.arrival_option)continue;const status=before.responses.find(r=>r.value===g.arrival_option)?.status||g.status;if(v.options.includes(g.arrival_option)&&status==='yes')continue;if(v.responses.some(r=>r.value===g.arrival_option&&r.status===status))continue;throw Error('A player already selected that reply or time. Preserve its attendance meaning.')}return v}
export const unused=(p:LivePlayer)=>p.buy_ins===0&&p.buy_in_total===0&&p.cashout===null&&p.net===null&&p.settled_at===null;
export function validateSnapshot(g:PreGameDetail,b:RsvpBoard,room:RoomDetail,me:Pick<Player,'id'>,roomId:string,gameId:string,accountId:string):Snapshot{
 verifyLive(g,roomId,gameId);
 if(me.id!==accountId||room.id!==roomId||!Array.isArray(room.members)||!room.members.some(m=>m.id===accountId&&['host','cohost'].includes(m.role))||room.members.some(m=>!id(m.id)||!name(m.name)||!['host','cohost','member'].includes(m.role))||new Set(room.members.map(m=>m.id)).size!==room.members.length)throw Error('Verified host or co-host access is required.');
 if(!isPreGame(g)||g.historical_import||g.results_token!==null||!Array.isArray(g.transfers)||g.transfers.length||g.current_hand_no!==undefined&&g.current_hand_no!==0||!g.players.every(unused))throw Error('This session has started, closed or contains recorded activity. Use the original game controls.');
 if(!(g.notes===null||typeof g.notes==='string')||!(g.location===null||typeof g.location==='string')||!b||b.game?.id!==gameId||b.event?.id!==roomId||b.game.status!==g.status||b.game.seats!==g.seats||b.game.scheduled_at!==g.scheduled_at||b.game.location!==g.location||!Array.isArray(b.guests)||!Array.isArray(b.players)||b.guests.some(r=>!id(r.id)||!name(r.display_name)||!['yes','maybe','no'].includes(r.status)||typeof r.arrival_option!=='string'||!seatOk(r.seat_number,g.seats)||r.status!=='yes'&&r.seat_number!==null)||new Set(b.guests.map(r=>r.id)).size!==b.guests.length||b.players.some(p=>!name(p.display_name)||!whole(p.seat_number)||!seatOk(p.seat_number,g.seats)))throw Error('Session and saved attendance records do not match.');
 const visible=g.players.filter(p=>p.seat_number!==null);
 if(visible.length!==b.players.length||visible.some(p=>!b.players.some(q=>q.seat_number===p.seat_number&&q.display_name===p.display_name))||new Set(b.players.map(p=>p.seat_number)).size!==b.players.length)throw Error('Saved physical seat assignments differ from the attendance board.');
 boardChoices(b);
 return {game:g,board:b,members:room.members};
}
export function rosterSignature(rows:LivePlayer[]){return JSON.stringify(rows.map(p=>[p.user_id,p.display_name,p.seat_number,p.buy_ins,p.buy_in_total??null,p.cashout,p.net,p.settled_at??null,p.revision??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))}
export function signature(s:Snapshot){return JSON.stringify([s.game.id,s.game.event_id,s.game.status,s.game.scheduled_at,s.game.location,s.game.notes,s.game.seats,s.game.results_token,s.game.current_hand_no??null,rosterSignature(s.game.players),s.members.map(m=>[m.id,m.name,m.role]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),s.board.guests.map(g=>[g.id,g.display_name,g.status,g.arrival_option,g.seat_number]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))),boardChoices(s.board),s.board.planning??null])}
export const brisbaneInput=(epoch:number)=>new Date(epoch*1000+36000000).toISOString().slice(0,16);
export function reviewSession(s:Snapshot,when:string,venue:string,notes:string,seatsText:string,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(when))throw Error('Use YYYY-MM-DD HH:MM in Brisbane time.');
 const scheduled_at=Date.parse(when+':00+10:00')/1000,seats=Number(seatsText),location=venue.trim(),n=notes.trim();
 if(!whole(scheduled_at)||brisbaneInput(scheduled_at)!==when||scheduled_at!==s.game.scheduled_at&&scheduled_at<=now/1000||!/^\d+$/.test(seatsText)||!whole(seats)||seats<2||seats>15||!cleanText(location,160)||!cleanText(n,2000))throw Error('Check the date, venue, notes and 2–15 seat capacity.');
 if(s.game.location&&!location||s.game.notes&&!n)throw Error('The current server cannot clear existing venue or notes through this edit.');
 if([...s.game.players.map(p=>p.seat_number),...s.board.guests.filter(g=>g.status==='yes').map(g=>g.seat_number)].some(v=>v!==null&&v>seats))throw Error('A saved assignment or RSVP reserves a seat beyond this capacity.');
 const cutoff=s.board.planning?.rsvp_deadline_hours||0;
 if(scheduled_at!==s.game.scheduled_at&&cutoff>0&&scheduled_at-cutoff*3600<=now/1000)throw Error('The saved RSVP deadline would already be closed.');
 return {scheduled_at,location,notes:n,seats};
}
export function sessionPatch(s:Snapshot,e:SessionEdit):Partial<SessionEdit>{const g=s.game,out:Partial<SessionEdit>={};if(e.scheduled_at!==g.scheduled_at)out.scheduled_at=e.scheduled_at;if(e.location!==(g.location||''))out.location=e.location;if(e.notes!==(g.notes||''))out.notes=e.notes;if(e.seats!==g.seats)out.seats=e.seats;return out}
export function matchesSession(g:PreGameDetail,s:Snapshot,e:SessionEdit){return g.id===s.game.id&&g.event_id===s.game.event_id&&isPreGame(g)&&g.scheduled_at===e.scheduled_at&&(g.location||'')===e.location&&(g.notes||'')===e.notes&&g.seats===e.seats}
export function reviewSeat(s:Snapshot,e:SeatEdit){
 const previous=s.game.players.find(p=>p.user_id===e.userId);
 if(e.remove){if(!previous||!unused(previous)||previous.seat_number!==e.seat)throw Error('Only an unchanged unused assignment can be removed.');return {name:previous.display_name,expected:previous.seat_number}}
 const member=s.members.find(m=>m.id===e.userId),label=previous?.display_name||member?.name;
 if(!member||!label||previous&&!unused(previous)||s.members.some(m=>m.id!==e.userId&&norm(m.name)===norm(label))||s.game.players.some(p=>p.user_id!==e.userId&&norm(p.display_name)===norm(label)))throw Error('Choose an exact approved account with an unambiguous identity.');
 if(!seatOk(e.seat,s.game.seats)||e.seat!==null&&(s.game.players.some(p=>p.user_id!==e.userId&&p.seat_number===e.seat)||s.board.guests.some(g=>g.status==='yes'&&g.seat_number===e.seat)))throw Error('That seat is occupied or RSVP reserved.');
 if(previous&&previous.seat_number===e.seat)throw Error('The seat has not changed.');
 return {name:label,expected:previous?.seat_number??null};
}
export function verifySeatReadback(before:Snapshot,after:Snapshot,e:SeatEdit){const p=after.game.players.find(p=>p.user_id===e.userId),review=reviewSeat(before,e);if(e.remove?!!p:!p||p.display_name!==review.name||p.seat_number!==e.seat||!unused(p))throw Error('Saved player assignment was not verified.');if(rosterSignature(before.game.players.filter(p=>p.user_id!==e.userId))!==rosterSignature(after.game.players.filter(p=>p.user_id!==e.userId)))throw Error('Another player record changed.')}
