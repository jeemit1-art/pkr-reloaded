import type {SavedDetail,SavedPlayer} from './records';
const isCents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
export type LivePlayer=SavedPlayer&{revision?:number};
export type LiveDetail=Omit<SavedDetail,'players'>&{players:LivePlayer[];buy_in?:number;format?:string;current_hand_no?:number;current_dealer_seat?:number|null;hand_tracking?:number;hand_terms_enabled?:boolean;hand_ante_enabled?:boolean;hand_stage_enabled?:boolean;offline_guests_enabled?:boolean;eliminated_player_ids?:string[];tournament_entries_revision?:string;rsvps?:{id:string;display_name:string;status:string;seat_number?:number|null}[]};
export type AuditRow={id:number;entity_type:string;entity_id:string;operation:string;actor_id:string|null;actor_name:string|null;action:string;old_json:string|null;new_json:string|null;changed_at:number};
export type AuditPage={game_id:string;kind:'actions';rows:AuditRow[];next_offset:number|null;note:string};
export type ScheduleInput={scheduled_at:number;location:string;notes:string;seats:number;format:'cash'|'tournament'|'rebuy'|'freezeout';repeat:'none'|'weekly'|'fortnightly';repeat_count?:number;rsvp_arrival_times?:string[];starting_chips?:number;rsvp_deadline_hours?:number;reminder_day?:boolean;reminder_soon?:boolean;reminder_deadline?:boolean;game_password?:string;tournament_config?:import('./tournament-create').Config;late_registration_cutoff?:number};
const money=(n:unknown):n is number=>isCents(n)&&n>=0;
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function parseCents(text:string):number{
 const t=text.trim();
 if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(t))throw Error('Enter an amount in dollars, with up to two decimal places.');
 const [d,c='']=t.split('.'),amount=Number(d)*100+Number(c.padEnd(2,'0'));
 if(!money(amount))throw Error('Invalid amount.');
 return amount;
}
export function parseCount(text:string,min=0,max=1000){
 if(!/^\d+$/.test(text.trim()))throw Error('Enter a whole number.');
 const n=Number(text);if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Enter a number from '+min+' to '+max+'.');
 return n;
}
export function scheduleInput(date:string,time:string,location:string,notes:string,seats:string,format:ScheduleInput['format'],password:string,now=Date.now()):ScheduleInput{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Enter the Brisbane date as YYYY-MM-DD and time as HH:MM.');
 const t=Date.parse(date+'T'+time+':00+10:00');
 if(!Number.isFinite(t)||new Date(t+36000000).toISOString().slice(0,16)!==date+'T'+time||t<=now)throw Error('Choose a valid future Brisbane date and time.');
 if(location.trim().length>180||notes.trim().length>1000||password.length>80)throw Error('Location, notes or password are too long.');
 if(!['cash','tournament','rebuy','freezeout'].includes(format))throw Error('Invalid game format.');
 return {scheduled_at:t/1000,location:location.trim(),notes:notes.trim(),seats:parseCount(seats,2,15),format,repeat:'none',...(password?{game_password:password}:{})};
}
export function verifyLive(d:LiveDetail,roomId:string,gameId:string){
 if(!d||d.id!==gameId||d.event_id!==roomId||!['scheduled','lobby','active','settled','cancelled'].includes(d.status)||!isCents(d.seats)||d.seats<2||d.seats>15||!Array.isArray(d.players)||!isCents(d.scheduled_at))
  throw Error('Game record does not match the selected club.');
 const seats=new Set<number>(),ids=new Set<string>();
 for(const p of d.players){
  if(!p||!validId(p.user_id)||p.game_id!==gameId||ids.has(p.user_id)||typeof p.display_name!=='string'||!money(p.buy_ins)||
    (p.buy_in_total!=null&&!money(p.buy_in_total))||(p.cashout!==null&&!money(p.cashout))||
    (p.revision!==undefined&&!money(p.revision))||
    (p.seat_number!==null&&(!isCents(p.seat_number)||p.seat_number<1||p.seat_number>d.seats||seats.has(p.seat_number))))throw Error('Game player data is incomplete or contains duplicated seats or accounts.');
  ids.add(p.user_id);if(p.seat_number!==null)seats.add(p.seat_number);
 }
 if(d.eliminated_player_ids!==undefined&&(!Array.isArray(d.eliminated_player_ids)||new Set(d.eliminated_player_ids).size!==d.eliminated_player_ids.length||d.eliminated_player_ids.some(id=>!ids.has(id))))throw Error('Saved tournament elimination identities require review.');
 if(d.tournament_entries_revision!==undefined&&(typeof d.tournament_entries_revision!=='string'||!/^[a-f0-9]{64}$/.test(d.tournament_entries_revision)))throw Error('Saved tournament entry evidence is invalid.');
 return d;
}
/** A playing roster is not the tournament financial participant list. */
export function activeHandPlayers(d:LiveDetail){
 return d.players.filter(p=>p.buy_ins>0&&p.seat_number!==null&&!(d.eliminated_player_ids??[]).includes(p.user_id));
}
export function canEdit(d:LiveDetail){
 return d.status==='active'&&d.format==='cash'&&!d.historical_import;
}
export function reviewedPlayer(d:LiveDetail,original:LivePlayer){
 if(!canEdit(d))throw Error('This game is no longer an editable cash game.');
 const p=d.players.find(r=>r.user_id===original.user_id);
 if(!p||p.display_name!==original.display_name||p.buy_ins!==original.buy_ins||p.buy_in_total!==original.buy_in_total||p.cashout!==original.cashout||p.revision!==original.revision||p.seat_number!==original.seat_number)throw Error('The player changed on another device. Refresh and review before editing.');
 return p;
}
function revision(p:LivePlayer){
 // Do not guess a revision: a server with revisions enabled requires it.
 return p.revision===undefined?{}:{expected_revision:p.revision};
}
export function buyinBody(p:LivePlayer,countText:string,amountText:string){
 const count=parseCount(countText),total=parseCents(amountText);
 if(!money(p.buy_in_total)||!money(p.buy_ins))throw Error('Original buy-in amount is missing. Review the existing record first.');
 if((count===0&&total!==0)||(count>0&&total===0))throw Error('A non-zero recorded buy-in requires a positive amount and count.');
 return {count,total,expected_count:p.buy_ins,expected_total:p.buy_in_total,...revision(p)};
}
export function cashoutBody(p:LivePlayer,amountText:string,clear=false){
 if(p.cashout!==null&&!money(p.cashout))throw Error('Original cash-out is invalid.');
 return {cashout:clear?null:parseCents(amountText),expected_cashout:p.cashout,...revision(p)};
}
export function totals(d:LiveDetail){
 let recordedIn=0,recordedOut=0,missingIn=0,missingOut=0,participants=0;
 for(const p of d.players){
  if(!money(p.buy_in_total)){missingIn++;continue;}
  recordedIn+=p.buy_in_total;
  if(p.buy_ins>0||p.buy_in_total>0||p.cashout!==null){
   participants++;
   if(p.cashout===null)missingOut++;
   else if(money(p.cashout))recordedOut+=p.cashout;else missingOut++;
  }
 }
 if(!Number.isSafeInteger(recordedIn)||!Number.isSafeInteger(recordedOut))throw Error('Game totals exceed supported precision.');
 return {recordedIn,recordedOut,missingIn,missingOut,participants,difference:recordedIn-recordedOut,balanced:missingIn===0&&missingOut===0&&recordedIn===recordedOut&&participants>=2};
}
const moneyFields=new Set(['buy_in_total','cashout','net','amount','amount_paid','buy_in_amount','variance']);
const fields:Record<string,string>={display_name:'Player',buy_ins:'Buy-in count',buy_in_total:'Recorded in',cashout:'Cash-out',net:'Net result',seat_number:'Seat',amount:'Amount',status:'Status',variance:'Variance',amount_paid:'Recorded payment',finishing_position:'Place'};
const parse=(value:string|null):Record<string,unknown>=>{
 try{const p=JSON.parse(value||'null');return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch{return {}}
};
export function auditChanges(row:AuditRow){
 const a=parse(row.old_json),b=parse(row.new_json);
 return Object.keys(fields).filter(k=>a[k]!==b[k]).map(k=>({label:fields[k],before:a[k],after:b[k],money:moneyFields.has(k)}));
}
