// D02-D07: Home pre-game and private task projections. No gameplay rules or
// financial writes. All identity, saved response, deadline and capacity data
// originate in one authenticated, read-only club snapshot.
export type HomeRole='host'|'cohost'|'member';
export type ResponseStatus='yes'|'no'|'maybe';
export type HomeChoice={value:string;label:string;status:ResponseStatus};
export type HomeResponse={id:string;status:ResponseStatus;choice:string;seat_number:number|null};
export type HomeWaitlist={status:'waiting'|'offered';expires_at:number|null};
export type AttendanceBreakdown={confirmed:number;unanswered:number;declined:number;tentative:number;waitlisted:number;total:number;reserved_seats:number;unlinked:number};
export type HomeGame={id:string;event_id:string;scheduled_at:number;status:'scheduled'|'lobby';seats:number;available:number;choices:HomeChoice[];answer:HomeResponse|null;registered:boolean;assigned_seat:number|null;waitlist:HomeWaitlist|null;deadline_at:number|null;deadline_closed:boolean;attendance:AttendanceBreakdown|null};
export type HomeAttendance={event_id:string;viewer_id:string;role:HomeRole;checked_at:number;complete:boolean;games:HomeGame[]};
export type HomeIdentity={roomId:string;memberId:string;role:HomeRole};
export type HomePaymentActionCounts={pay:number;confirm:number};
export type HomeInboxCounts={received:number;pending:number};
export type HomeTask={id:string;kind:'rsvp'|'pay'|'confirm'|'approval'|'inbox';title:string;detail:string;gameId?:string};
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function countLabel(n:number|null|undefined,singular:string,plural=singular+'s'){return count(n)?n+' '+(n===1?singular:plural):plural.charAt(0).toUpperCase()+plural.slice(1)+' unavailable'}
const stamp=(v:unknown):v is number=>count(v)&&v>0&&v<=253402300799;
const status=(v:unknown):v is ResponseStatus=>v==='yes'||v==='no'||v==='maybe';
const seat=(v:unknown,seats:number)=>v===null||count(v)&&v>=1&&v<=seats;
const check=(ok:unknown)=>{if(!ok)throw Error('Saved Home attendance could not be verified.')};
export function verifyHomeAttendance(raw:unknown,scope:HomeIdentity):HomeAttendance{
 const r=raw as HomeAttendance;
 check(r&&r.event_id===scope.roomId&&r.viewer_id===scope.memberId&&r.role===scope.role&&stamp(r.checked_at)&&typeof r.complete==='boolean'&&Array.isArray(r.games)&&r.games.length<=100);
 const seen=new Set<string>();
 for(const g of r.games){
  check(g&&id(g.id)&&!seen.has(g.id)&&g.event_id===scope.roomId&&stamp(g.scheduled_at)&&['scheduled','lobby'].includes(g.status)&&count(g.seats)&&g.seats>=1&&g.seats<=15&&count(g.available)&&g.available<=g.seats&&typeof g.registered==='boolean'&&seat(g.assigned_seat,g.seats)&&(!g.assigned_seat||g.registered)&&typeof g.deadline_closed==='boolean'&&(g.deadline_at===null||stamp(g.deadline_at)&&g.deadline_at<=g.scheduled_at)&&g.deadline_closed===(g.deadline_at!==null&&g.deadline_at<=r.checked_at)&&Array.isArray(g.choices)&&g.choices.length>0);
  check(g.choices.every(c=>c&&id(c.value)&&id(c.label)&&status(c.status))&&new Set(g.choices.map(c=>c.value)).size===g.choices.length);
  const a=g.answer,w=g.waitlist,b=g.attendance;
  check(a===null||a&&id(a.id)&&status(a.status)&&typeof a.choice==='string'&&seat(a.seat_number,g.seats)&&(a.status==='yes'||a.seat_number===null));
  check(w===null||w&&['waiting','offered'].includes(w.status)&&(w.status==='waiting'?w.expires_at===null:stamp(w.expires_at)&&w.expires_at>r.checked_at));
  if(b!==null){check(b&&[b.confirmed,b.unanswered,b.declined,b.tentative,b.waitlisted,b.total,b.reserved_seats,b.unlinked].every(count)&&b.total===b.confirmed+b.unanswered+b.declined+b.tentative+b.waitlisted&&b.reserved_seats<=g.seats);}
  seen.add(g.id);
 }
 return r;
}
export function homeInboxCounts(raw:unknown,memberId:string,now=Math.floor(Date.now()/1000)):HomeInboxCounts|null{
 const r=raw as {viewer_id:string;complete:boolean;items:{id:string;event_id:string;status:string;expires_at:number;revoked_at:number|null;link_state:string}[]};
 if(!r||r.viewer_id!==memberId||r.complete!==true||!Array.isArray(r.items))return null;
 const seen=new Set<string>();let received=0,pending=0;
 for(const i of r.items){
  if(!i||!id(i.id)||seen.has(i.id)||!id(i.event_id)||!stamp(i.expires_at)||!(i.revoked_at===null||stamp(i.revoked_at))||!['active','accepted','closed','expired','revoked'].includes(i.link_state)||typeof i.status!=='string')return null;
  seen.add(i.id);
  if(i.link_state!=='active'||i.revoked_at!==null||i.expires_at<=now)continue;
  if(i.status==='not_requested')received++;
  if(i.status==='pending')pending++;
 }
 return {received,pending};
}
export function homePaymentActionCounts(rows:readonly {from:string;to:string;status?:unknown;amount:number}[]|null,memberId:string,missing=false):HomePaymentActionCounts|null{
 if(!rows||!memberId||missing)return null;
 let pay=0,confirm=0;
 for(const r of rows){
  if(!r||!id(r.from)||!id(r.to)||r.from===r.to||!count(r.amount)||r.amount===0||!['owed','not_received','payer_claimed','paid','legacy'].includes(String(r.status)))return null;
  if(r.from!==memberId&&r.to!==memberId)continue;
  if(r.status==='legacy')return null;
  if(r.from===memberId&&['owed','not_received'].includes(String(r.status)))pay++;
  if(r.to===memberId&&r.status==='payer_claimed')confirm++;
 }
 return {pay,confirm};
}
export const responseOpen=(g:HomeGame,now=Math.floor(Date.now()/1000))=>!g.deadline_closed&&(g.deadline_at===null||now<g.deadline_at);
export const homeDate=(at:number)=>new Date(at*1000).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
export function homeTaskList(role:HomeRole,attendance:HomeAttendance|null,payments:HomePaymentActionCounts|null,approvals:number|null,inbox:HomeInboxCounts|null,now=Math.floor(Date.now()/1000)){
 const tasks:HomeTask[]=[];
 if(role==='host'&&count(approvals)&&approvals>0)tasks.push({id:'approval',kind:'approval',title:countLabel(approvals,'membership request'),detail:'Review pending membership approvals'});
 if(payments?.pay)tasks.push({id:'pay',kind:'pay',title:countLabel(payments.pay,'payment')+' to pay',detail:'Review your original unpaid transfers'});
 if(payments?.confirm)tasks.push({id:'confirm',kind:'confirm',title:countLabel(payments.confirm,'payment')+' to confirm',detail:'Confirm only money actually received'});
 for(const g of (attendance?.games||[]).slice().sort((a,b)=>a.scheduled_at-b.scheduled_at||a.id.localeCompare(b.id))){
  if(!responseOpen(g,now))continue;
  if(g.waitlist?.status==='offered'&&g.waitlist.expires_at!>now&&g.answer?.status!=='yes')tasks.push({id:'offer:'+g.id,kind:'rsvp',gameId:g.id,title:'Seat availability offer',detail:homeDate(g.scheduled_at)+' · a seat is not held'});
  else if(!g.answer&&!g.waitlist&&g.attendance&&g.attendance.unlinked===0)tasks.push({id:'rsvp:'+g.id,kind:'rsvp',gameId:g.id,title:'RSVP needed',detail:homeDate(g.scheduled_at)});
 }
 if(inbox?.received)tasks.push({id:'inbox',kind:'inbox',title:countLabel(inbox.received,'invitation')+' received',detail:'Review your private invitation inbox'});
 return {tasks,complete:!!attendance&&attendance.complete&&attendance.games.every(g=>!responseOpen(g,now)||!!g.answer||!!g.waitlist||!!g.attendance&&g.attendance.unlinked===0)&&!!payments&&!!inbox&&(role!=='host'||count(approvals))};
}
export function savedResponseLabel(g:HomeGame,now=Math.floor(Date.now()/1000)){
 const answer=g.answer?({yes:'Confirmed',no:'Declined',maybe:'Tentative'}[g.answer.status])+(g.choices.find(c=>c.value===g.answer!.choice&&c.status===g.answer!.status)?.label?' · '+g.choices.find(c=>c.value===g.answer!.choice&&c.status===g.answer!.status)!.label:''):(g.attendance&&g.attendance.unlinked===0?'Unanswered':'No account-linked response recorded · attendance needs review');
 const waiting=g.waitlist&&(g.waitlist.status==='waiting'||g.waitlist.expires_at!>now)?g.waitlist.status==='offered'?' · Availability offered (not held)':' · On waitlist':'';
 return answer+waiting+(g.assigned_seat!==null?' · Assigned seat '+g.assigned_seat:g.answer?.seat_number!==null&&g.answer?.seat_number!==undefined?' · Reserved seat '+g.answer.seat_number:'');
}
export function gameCountdown(game:{status:string;scheduled_at:number}|null|undefined,now=Math.floor(Date.now()/1000)){
 if(!game||!stamp(game.scheduled_at)||!stamp(now)||!['scheduled','lobby','active'].includes(game.status))return null;
 if(game.status==='active')return 'Live now';
 const seconds=game.scheduled_at-now;
 if(seconds<=0)return 'Scheduled start reached · waiting for host';
 const minutes=Math.ceil(seconds/60),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;
 return (days?days+'d ':'')+(hours?hours+'h ':'')+mins+'m until scheduled start';
}
const responseKey=(g:HomeGame)=>JSON.stringify([g.scheduled_at,g.status,g.answer,g.registered,g.assigned_seat,g.waitlist,g.deadline_at]);
type RsvpIO={read:()=>Promise<HomeGame>;respond:(choice:string,seat:number|null)=>Promise<{ok:boolean}>;join:()=>Promise<{ok:boolean}>;active:()=>boolean;now?:()=>number};
const needsPlace=(g:HomeGame)=>!g.registered&&g.answer?.status!=='yes';
export type RsvpResult={game:HomeGame;outcome:'saved'|'already_saved'|'full'|'waiting'};
export async function saveHomeRsvp(original:HomeGame,choice:string,io:RsvpIO):Promise<RsvpResult>{
 const before=await io.read(),now=io.now?.()??Math.floor(Date.now()/1000);
 if(before.id!==original.id||before.event_id!==original.event_id||responseKey(before)!==responseKey(original)||!responseOpen(before,now))throw Error('The game, deadline or saved response changed. Refresh attendance before trying again.');
 const selected=before.choices.find(c=>c.value===choice),reviewed=original.choices.find(c=>c.value===choice);
 if(!selected||selected.status!==reviewed?.status)throw Error('The host changed the response options. Refresh attendance.');
 if(selected.status==='yes'&&before.available===0&&needsPlace(before))return {game:before,outcome:'full'};
 const requestedSeat=selected.status==='yes'&&!before.registered?before.answer?.seat_number??null:null;
 if(!io.active())throw Error('Selected account or club changed.');
 if(before.answer?.status===selected.status&&before.answer.choice===choice&&before.answer.seat_number===requestedSeat)return {game:before,outcome:'already_saved'};
 let failure:unknown;
 try{if(!(await io.respond(choice,requestedSeat)).ok)throw Error('RSVP was not acknowledged.')}catch(e){failure=e}
 const after=await io.read();
 if(!io.active()||after.id!==before.id||after.event_id!==before.event_id)throw Error('Selected account or club changed.');
 if(after.answer?.status===selected.status&&after.answer.choice===choice&&after.answer.seat_number===requestedSeat)return {game:after,outcome:'saved'};
 if(selected.status==='yes'&&after.available===0&&needsPlace(after)&&responseOpen(after,io.now?.()??Math.floor(Date.now()/1000)))return {game:after,outcome:'full'};
 throw failure instanceof Error?failure:Error('The saved RSVP could not be verified. Refresh before retrying.');
}
export async function joinHomeWaitlist(original:HomeGame,io:RsvpIO):Promise<RsvpResult>{
 const before=await io.read(),now=io.now?.()??Math.floor(Date.now()/1000);
 if(before.id!==original.id||before.event_id!==original.event_id||responseKey(before)!==responseKey(original)||!responseOpen(before,now)||before.available!==0||!needsPlace(before)||before.waitlist||!io.active())throw Error('Waitlist availability changed. Refresh before joining.');
 if(!(await io.join()).ok)throw Error('Waitlist entry was not acknowledged.');
 const after=await io.read();
 if(!io.active()||after.id!==before.id||after.event_id!==before.event_id||!after.waitlist||after.answer?.status==='yes')throw Error('Saved waitlist entry could not be verified.');
 return {game:after,outcome:'waiting'};
}
