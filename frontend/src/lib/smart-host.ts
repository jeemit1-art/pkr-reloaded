import type {Game,GameDetail,GamePlayer} from './api';
import {isCurrentGame,isLiveGame,isUnfinishedGame} from './game-status';

export const FORMATS=['cash','tournament','rebuy','freezeout'] as const;
export type GameSetup={location:string;notes:string;seats:string;format:string;small_blind:string;big_blind:string;starting_chips:string};
export type GameTemplate={id:string;name:string;setup:GameSetup;arrivalTimes:string[]};
export type ChipRow={value:number;available:number;perPlayer:number};
export type ChipPlan={players:number;rows:ChipRow[]};
export type ImportPlayer={player:string;buyIn:number;cashOut:number};
export type ImportedSession={id:string;date:string;venue:string;players:ImportPlayer[]};
export type ImportReview={sessions:ImportedSession[];errors:string[]};
const safeText=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const whole=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export const moneyCents=(raw:string):number|null=>{
 if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw.trim()))return null;
 const [d,c='']=raw.trim().split('.');
 return Number(d)*100+Number(c.padEnd(2,'0'));
};
export function parseTemplate(value:unknown):GameTemplate|null {
 if(!value||typeof value!=='object')return null;
 const t=value as GameTemplate,s=t.setup;
 if(!safeText(t.id,80)||!t.id||!safeText(t.name,60)||!t.name.trim()||!s||
 !safeText(s.location,180)||!safeText(s.notes,400)||!FORMATS.includes(s.format as typeof FORMATS[number])||
 typeof s.seats!=='string'||!/^(?:[6-9]|1[0-5])$/.test(s.seats)||!safeText(s.small_blind,12)||!safeText(s.big_blind,12)||
 !safeText(s.starting_chips,12)||!Array.isArray(t.arrivalTimes)||t.arrivalTimes.length<1||t.arrivalTimes.length>8||
 t.arrivalTimes.some(x=>typeof x!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(x))||new Set(t.arrivalTimes).size!==t.arrivalTimes.length)return null;
 const a=s.small_blind===''?null:moneyCents(s.small_blind),b=s.big_blind===''?null:moneyCents(s.big_blind);
 if((s.small_blind!==''&&(a===null||a<=0))||(s.big_blind!==''&&(b===null||b<=0))||(a!==null&&b!==null&&a>b))return null;
 if(s.starting_chips!==''&&(!/^\d+$/.test(s.starting_chips)||!whole(Number(s.starting_chips),100,1000000000)))return null;
 // Explicit allow-list: passwords, dates, recurrence and extra properties are never retained.
 return {id:t.id,name:t.name.trim(),setup:{location:s.location,notes:s.notes,seats:s.seats,format:s.format,
 small_blind:s.small_blind,big_blind:s.big_blind,starting_chips:s.starting_chips},arrivalTimes:[...t.arrivalTimes]};
}
export function parseTemplates(v:unknown):GameTemplate[] {
 if(!Array.isArray(v)||v.length>30)throw Error('Invalid saved templates');
 const list=v.map(parseTemplate);
 if(list.some(t=>!t)||new Set(list.map(t=>t?.id)).size!==list.length)throw Error('Invalid saved template');
 return list as GameTemplate[];
}
export function parseChipPlan(v:unknown):ChipPlan {
 const p=v as ChipPlan;
 if(!p||!whole(p.players,1,15)||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>12||
 p.rows.some(r=>!r||!whole(r.value,1,1000000)||!whole(r.available,0,1000000)||!whole(r.perPlayer,0,1000000))||
 new Set(p.rows.map(r=>r.value)).size!==p.rows.length)throw Error('Enter distinct positive denominations and whole chip quantities.');
 return {players:p.players,rows:p.rows.map(r=>({value:r.value,available:r.available,perPlayer:r.perPlayer}))};
}
export function chipSummary(p:ChipPlan) {
 const plan=parseChipPlan(p);
 const rows=plan.rows.map(r=>({...r,required:r.perPlayer*plan.players,remaining:r.available-r.perPlayer*plan.players}));
 return {rows,stack:rows.reduce((s,r)=>s+r.value*r.perPlayer,0),totalValue:rows.reduce((s,r)=>s+r.value*r.available,0),ready:rows.some(r=>r.perPlayer>0)&&rows.every(r=>r.remaining>=0)};
}
export function focusGame(games:Game[],now=Math.floor(Date.now()/1000)):Game|null {
 const list=[...new Map(games.map(g=>[g.id,g])).values()];
 const active=list.filter(g=>isCurrentGame(g,now)).sort((a,b)=>Number(isLiveGame(b,now))-Number(isLiveGame(a,now))||a.scheduled_at-b.scheduled_at);
 return active[0]||list.filter(g=>g.status==='completed'||isUnfinishedGame(g,now)||g.status==='settled').sort((a,b)=>b.scheduled_at-a.scheduled_at)[0]||null;
}
/** Only loaded, club-scoped sessions are considered; this is not a complete club audit. */
export function hostReviewGames(games:Game[],roomId:string,focusId?:string,now=Math.floor(Date.now()/1000)):Game[]{
 return [...new Map(games.filter(g=>g.event_id===roomId&&g.id).map(g=>[g.id,g])).values()]
  .filter(g=>g.id!==focusId&&(g.status==='completed'||isUnfinishedGame(g,now)))
  .sort((a,b)=>b.scheduled_at-a.scheduled_at||a.id.localeCompare(b.id));
}
/** Payment records are reviewed independently of the arithmetic of the saved game.
 * Unknown or legacy statuses are not included in the outstanding or paid totals.
 * This is a read-only view, not a declaration that funds were received. */
export function transferReview(transfers:unknown){
 const result={available:Array.isArray(transfers),count:0,paid:0,owed:0,claimed:0,disputed:0,unverified:0};
 if(!Array.isArray(transfers))return result;
 const seen=new Set<string>();
 for(const row of transfers){
  result.count++;
  if(!row||!whole(row.amount,1,Number.MAX_SAFE_INTEGER)||
     (typeof row.id==='string'&&row.id&&seen.has(row.id))){
   result.unverified++;continue;
  }
  if(typeof row.id==='string'&&row.id)seen.add(row.id);
  if(row.status==='paid')result.paid++;
  else if(row.status==='owed')result.owed++;
  else if(row.status==='payer_claimed')result.claimed++;
  else if(row.status==='not_received')result.disputed++;
  else result.unverified++;
 }
 return result;
}
export function recap(g:GameDetail) {
 const players=g.players.filter(p=>Number.isSafeInteger(p.buy_ins)&&p.buy_ins>0);
 const complete=players.filter(p=>Number.isSafeInteger(p.cashout)&&Number(p.cashout)>=0);
 const knownIn=players.filter(p=>Number.isSafeInteger(p.buy_in_total)&&Number(p.buy_in_total)>0);
 const transfers=Array.isArray(g.transfers)?g.transfers:null;
 const buyIns=players.length>0&&knownIn.length===players.length?knownIn.reduce((n,p)=>n+Number(p.buy_in_total),0):null;
 const cashOuts=players.length>0&&complete.length===players.length?complete.reduce((n,p)=>n+Number(p.cashout),0):null;
 const other=g.players.filter(p=>!players.includes(p));
 const uniquePlayers=g.players.every(p=>typeof p.user_id==='string'&&p.user_id.length>0)&&
  new Set(g.players.map(p=>p.user_id)).size===g.players.length;
 const validTotals=Number.isSafeInteger(buyIns)&&Number.isSafeInteger(cashOuts);
 return {players:players.length,allPlayers:g.players.length,cashouts:complete.length,buyIns,cashOuts,
  transfers:transfers?.length??null,paid:transfers?.filter(t=>t.status==='paid').length??null,
  reconciled:g.status==='settled'&&g.variance===0&&uniquePlayers&&validTotals&&buyIns!==null&&cashOuts===buyIns&&
   players.every(p=>Number.isSafeInteger(p.net)&&p.net===Number(p.cashout)-Number(p.buy_in_total))&&
   other.every(p=>[p.buy_ins,p.buy_in_total,p.cashout,p.net].every(v=>v==null||v===0))};
}
export function personalPlayer(g:GameDetail,id:string):GamePlayer|null {
 // No matching on display names: unlinked guest records must be resolved by a host.
 return g.players.find(p=>p.user_id===id)||null;
}
export function savedActivity(g:GameDetail) {
 const rows:{id:string;at:number;label:string;detail:string}[]=[];
 const add=(id:string,at:unknown,label:string,detail:string)=>{
  if(typeof at==='number'&&Number.isSafeInteger(at)&&at>0)rows.push({id,at,label,detail});
 };
 add('created',g.created_at,'Session created','Saved game record');
 for(const r of g.rsvps||[])add('rsvp:'+r.id,(r as typeof r&{updated_at?:number}).updated_at||r.created_at,'RSVP record',r.display_name+' · '+r.status);
 for(const p of g.players||[])add('player:'+p.user_id,p.settled_at,'Player result saved',p.display_name);
 for(const t of g.transfers||[])if(t.status==='paid')add('payment:'+(t.id||t.from+':'+t.to),t.paid_at,'Payment marked paid','Recorded confirmation');
 return rows.sort((a,b)=>b.at-a.at);
}
export const IMPORT_HEADER='session_id,date,venue,player,buy_in,cash_out';
/** Strict bounded RFC-style CSV parser. No spreadsheet formulas are evaluated. */
function csvRows(raw:string):string[][]{
 if(raw.length>512000)throw Error('CSV exceeds 500 KB.');
 const s=raw.replace(/^\uFEFF/,'');const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 function cell(){row.push(field.trim());field='';closed=false;}
 function end(){cell();if(row.some(Boolean))rows.push(row);row=[];if(rows.length>1001)throw Error('Import at most 1,000 player rows at a time.');}
 for(let i=0;i<s.length;i++){const c=s[i];
  if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c===','){cell();continue;}if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;end();continue;}
  if(closed)throw Error('Unexpected text after a quoted field.');
  if(c==='"'){if(field)throw Error('Unexpected quote in CSV field.');quoted=true;continue;}
  field+=c;
 }
 if(quoted)throw Error('Unclosed quoted CSV field.');
 if(field||row.length||closed)end();return rows;
}
function isoDate(s:string):string|null {
 const au=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/),v=au?au[3]+'-'+au[2]+'-'+au[1]:s;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;
 const time=Date.parse(v+'T00:00:00Z');
 if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==v||v<'2000-01-01')return null;
 return v;
}
export function brisbaneDate(value:Date|number=new Date()):string{
 const parts=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value);
 const get=(key:string)=>parts.find(p=>p.type===key)?.value||'';
 return get('year')+'-'+get('month')+'-'+get('day');
}
export function reviewCsv(raw:string,today=brisbaneDate()):ImportReview{
 let rows:string[][];try{rows=csvRows(raw);}catch(e){return {sessions:[],errors:[(e as Error).message]};}
 if(!rows.length||rows[0].map(s=>s.toLowerCase()).join(',')!==IMPORT_HEADER)return {sessions:[],errors:['Use the exact six-column CSV template.']};
 if(rows.length<2)return {sessions:[],errors:['No player records found.']};
 const byId=new Map<string,ImportedSession>(),errors:string[]=[];
 for(let i=1;i<rows.length;i++){
  const [id,rawDate,venue,player,rawIn,rawOut]=rows[i];const line=i+1;
  if(rows[i].length!==6){errors.push('Row '+line+': expected six columns.');continue;}
  const date=isoDate(rawDate),buyIn=moneyCents(rawIn),cashOut=moneyCents(rawOut);
  if(!id||!safeText(id,80)||!/^[A-Za-z0-9_.-]+$/.test(id)||!date||date>today||
    !safeText(venue,180)||!player||!safeText(player,100)||/^[=+\-@]/.test(player)||buyIn===null||cashOut===null){
   errors.push('Row '+line+': check session ID, past date, player and non-negative dollar amounts.');continue;
  }
  const session=byId.get(id)||{id,date,venue,players:[]};
  if(session.date!==date||session.venue!==venue){errors.push('Row '+line+': session ID has inconsistent date or venue.');continue;}
  if(session.players.some(p=>p.player.toLowerCase()===player.toLowerCase())){errors.push('Row '+line+': duplicate player in session '+id+'.');continue;}
  session.players.push({player,buyIn,cashOut});byId.set(id,session);
 }
 for(const s of byId.values()){
  if(s.players.length<2||s.players.length>15)errors.push('Session '+s.id+': expected 2–15 player records.');
  if(s.players.reduce((n,p)=>n+p.buyIn-p.cashOut,0)!==0)errors.push('Session '+s.id+': buy-ins and cash-outs do not balance.');
 }
 return {sessions:[...byId.values()].sort((a,b)=>b.date.localeCompare(a.date)),errors};
}
export function parseImported(v:unknown):ImportedSession[]{
 if(!Array.isArray(v)||v.length>500)throw Error('Invalid imported reference archive');
 let total=0;const ids=new Set<string>();
 for(const s of v as ImportedSession[]){
  if(!s||!safeText(s.id,80)||!s.id||!safeText(s.date,10)||!isoDate(s.date)||!safeText(s.venue,180)||ids.has(s.id)||
   !Array.isArray(s.players)||s.players.length<2||s.players.length>15||
   s.players.some(p=>!p||!p.player||!safeText(p.player,100)||!whole(p.buyIn,0,999999999)||!whole(p.cashOut,0,999999999))||
   new Set(s.players.map(p=>p.player.toLowerCase())).size!==s.players.length||
   s.players.reduce((n,p)=>n+p.buyIn-p.cashOut,0)!==0)throw Error('Invalid saved imported records');
  total+=s.players.length;ids.add(s.id);
 }
 if(total>1000)throw Error('Reference archive is limited to 1,000 player rows.');
 return v as ImportedSession[];
}
export function scopeKey(userId:string,roomId:string,feature:string){
 if(!userId||!roomId||!feature)throw Error('An approved account and room are required.');
 return 'pkr:smart:v1:'+encodeURIComponent(userId)+':'+encodeURIComponent(roomId)+':'+encodeURIComponent(feature);
}
