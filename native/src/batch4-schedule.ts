// Batch 4: presentation-only scheduling and RSVP helpers. All values use the
// existing saved Brisbane time convention. No game, seat or financial writes.
export type CalendarRecord={id:string;scheduled_at:number;status:string;location?:string|null;player_count?:number};
export function calendarDay(epoch:number):string{
 const date=new Date(epoch*1000);
 const parts=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const part=(type:string)=>parts.find(p=>p.type===type)?.value||'';
 return part('year')+'-'+part('month')+'-'+part('day');
}
export function agendaRecords<T extends CalendarRecord>(games:readonly T[],month:string,day:string|null=null):T[]{
 const seen=new Set<string>();
 return games.filter(g=>{if(!g.id||!Number.isSafeInteger(g.scheduled_at)||g.scheduled_at<=0||g.scheduled_at>253402300799||seen.has(g.id))return false;seen.add(g.id);const k=calendarDay(g.scheduled_at);return k.slice(0,7)===month&&(!day||k===day)}).sort((a,b)=>a.scheduled_at-b.scheduled_at||(a.id<b.id?-1:a.id>b.id?1:0));
}
type Planning={deadline_at:number|null;deadline_closed:boolean};
export function rsvpCutoff(planning:Planning|undefined,now:number){
 if(!planning||typeof planning.deadline_closed!=='boolean')return {closed:false,label:'RSVP deadline unavailable'};
 if(planning.deadline_at===null)return {closed:planning.deadline_closed,label:planning.deadline_closed?'RSVP closed':'No separate deadline; closes when the host starts the game'};
 const at=planning.deadline_at;
 if(!Number.isSafeInteger(at)||at<=0||at>253402300799||!Number.isFinite(now))return {closed:true,label:'RSVP deadline unavailable'};
 const date=new Date(at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
 if(planning.deadline_closed||now>=at)return {closed:true,label:'RSVP closed · '+date};
 const minutes=Math.max(1,Math.ceil((at-now)/60)),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60),mins=minutes%60;
 const remaining=[days?days+'d':'',hours?hours+'h':'',mins?mins+'m':''].filter(Boolean).join(' ');
 return {closed:false,label:'RSVP closes '+date+' · '+remaining+' remaining'};
}
type Wait={status:string;expires_at:number|null;position?:number|null};
export function waitlistLabel(wait:Wait|null|undefined,now:number):string{
 if(!wait)return 'Game is full';
 if(wait.status==='offered'){
  if(!Number.isSafeInteger(wait.expires_at)||wait.expires_at===null||wait.expires_at<=0||wait.expires_at>253402300799)return 'Offer expiry unavailable — refresh before responding';
  if(wait.expires_at<=now)return 'Availability offer expired — refresh your game';
  const expiry=new Date(wait.expires_at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  return 'Availability offer · expires '+expiry;
 }
 if(wait.status==='waiting')return typeof wait.position==='number'&&Number.isSafeInteger(wait.position)&&wait.position>0?'Queue position '+wait.position:'Waiting · queue position unavailable';
 if(wait.status==='claimed')return 'Waitlist entry claimed — check your saved RSVP and seat';
 if(wait.status==='expired')return 'Availability offer expired';
 if(wait.status==='withdrawn')return 'Waitlist entry withdrawn';
 return 'Waitlist status unavailable';
}
export function reservedSeatCount(seats:readonly (number|null|undefined)[],capacity:number):number|null{
 if(!Number.isSafeInteger(capacity)||capacity<1||capacity>15)return null;
 return new Set(seats.filter((n):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=1&&n<=capacity)).size;
}
