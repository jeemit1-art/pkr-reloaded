// Native historical review uses the same bounded CSV grammar as the web
// workspace and the original server's canonical import input validation.
import type {RoomMember,RoomDetail,Player} from './api';
import {verifyGames,verifyDetail,type SavedGame,type SavedDetail,type Leader} from './records.ts';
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

export type HistoricalInput={source_id:string;date:string;time:string;venue:string;rows:{source_name:string;member_id:string;buy_ins:number;buy_in_total:number;cashout:number}[]};
const plain=(v:unknown,max:number)=>typeof v==='string'&&v.trim()===v&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export function parseHistoricalInput(raw:unknown,now=Date.now()):HistoricalInput & {scheduled_at:number;day_start:number;total:number}{
 const x=raw as HistoricalInput;
 if(!x||typeof x!=='object'||!plain(x.source_id,80)||!(/^[A-Za-z0-9_.-]+$/).test(x.source_id)||
  !plain(x.date,10)||!(/^\d{4}-\d{2}-\d{2}$/).test(x.date)||x.date<'2000-01-01'||
  !plain(x.time,5)||!(/^(?:[01]\d|2[0-3]):[0-5]\d$/).test(x.time)||!plain(x.venue,180)||
  !Array.isArray(x.rows)||x.rows.length<2||x.rows.length>15)throw Error('Supply an exact historical date, time, source ID and 2–15 players.');
 const midnight=Date.parse(x.date+'T00:00:00Z');
 const today=new Date(now+36000000).toISOString().slice(0,10);
 if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==x.date||x.date>=today)
  throw Error('Only completed sessions before today in Brisbane are eligible.');
 const ids=new Set<string>(),names=new Set<string>();
 const rows=x.rows.map(r=>{
  if(!r||!plain(r.source_name,100)||!r.source_name||/^[=+\-@]/.test(r.source_name)||
   !plain(r.member_id,256)||!r.member_id||!integer(r.buy_ins,1,1000)||!integer(r.buy_in_total,1,999999999)||
   !integer(r.cashout,0,999999999)||ids.has(r.member_id)||names.has(r.source_name.toLowerCase()))
   throw Error('Each player needs a unique approved account, original buy-in count and exact non-negative cents. Buy-in totals must be positive.');
  ids.add(r.member_id);names.add(r.source_name.toLowerCase());
  return {source_name:r.source_name,member_id:r.member_id,buy_ins:r.buy_ins,buy_in_total:r.buy_in_total,cashout:r.cashout};
 }).sort((a,b)=>a.member_id<b.member_id?-1:a.member_id>b.member_id?1:0);
 const total=rows.reduce((n,r)=>n+r.buy_in_total,0);
 if(total!==rows.reduce((n,r)=>n+r.cashout,0))throw Error('Historical buy-ins and cash-outs must balance exactly.');
 return {source_id:x.source_id.toLowerCase(),date:x.date,time:x.time,venue:x.venue,rows,scheduled_at:Date.parse(x.date+'T'+x.time+':00+10:00')/1000,day_start:midnight/1000-36000,total};
}

export type HistoryGame=SavedGame&{historical_date?:string;variance?:number|null};
export type HistoryDetail=SavedDetail&{historical_date?:string;variance?:number|null};
export type HistoricalPreview={preview_hash:string;review:Omit<HistoricalInput,'rows'>&{event_id:string;total:number;rows:(HistoricalInput['rows'][number]&{member_name:string;net:number})[];payment_history:'unverified'};conflicts:{id:string;scheduled_at:number;status:string}[];already_imported:string|null;can_import:boolean};
const validId=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
export function reviewSource(raw:string,today=brisbaneDate()){
 const r=reviewCsv(raw,today),ids=r.sessions.map(s=>s.id.toLowerCase());
 if(new Set(ids).size!==ids.length)r.errors.push('Source IDs must be unique, ignoring case.');
 if(!r.errors.length)try{parseImported(r.sessions)}catch(e){r.errors.push(e instanceof Error?e.message:'Invalid source records.')}
 return r;
}
export function verifyRoster(room:RoomDetail,me:Pick<Player,'id'>,roomId:string,accountId:string,host=false){
 if(me.id!==accountId||room.id!==roomId||!Array.isArray(room.members)||room.members.some(m=>!validId(m.id)||typeof m.name!=='string'||!m.name.trim()||!['host','cohost','member'].includes(m.role))||new Set(room.members.map(m=>m.id)).size!==room.members.length||!room.members.some(m=>m.id===accountId&&(host?m.role==='host':['host','cohost'].includes(m.role))))throw Error(host?'Verified club owner access required.':'Verified host or co-host access required.');
 return room.members;
}
export function makeImport(session:ImportedSession,time:string,mapping:Record<number,string>,counts:Record<number,string>,members:RoomMember[],now=Date.now()):HistoricalInput{
 parseImported([session]);
 const rows=session.players.map((p,i)=>{
  const member_id=mapping[i]||'',count=counts[i]||'';
  if(!members.some(m=>m.id===member_id)||!/^\d+$/.test(count))throw Error('Choose each exact approved account and enter its original buy-in count.');
  return {source_name:p.player,member_id,buy_ins:Number(count),buy_in_total:p.buyIn,cashout:p.cashOut};
 });
 const s=parseHistoricalInput({source_id:session.id,date:session.date,time,venue:session.venue,rows},now);
 return {source_id:s.source_id,date:s.date,time:s.time,venue:s.venue,rows:s.rows};
}
export function checkPreview(p:HistoricalPreview,input:HistoricalInput,roomId:string,members:RoomMember[]){
 const total=input.rows.reduce((n,r)=>n+r.buy_in_total,0),r=p?.review;
 if(!r||r.event_id!==roomId||r.source_id!==input.source_id.toLowerCase()||r.date!==input.date||r.time!==input.time||r.venue!==input.venue||r.payment_history!=='unverified'||r.total!==total||!Array.isArray(r.rows)||r.rows.length!==input.rows.length||!Array.isArray(p.conflicts)||p.conflicts.some(c=>!validId(c.id)||!Number.isSafeInteger(c.scheduled_at)||brisbaneDate(c.scheduled_at*1000)!==input.date)||new Set(p.conflicts.map(c=>c.id)).size!==p.conflicts.length||typeof p.can_import!=='boolean'||!(p.already_imported===null||validId(p.already_imported))||p.can_import!==(!p.already_imported&&!p.conflicts.length)||!/^[a-f0-9]{64}$/.test(p.preview_hash))throw Error('Server preview could not be verified against the original source.');
 if(new Set(r.rows.map(x=>x.member_id)).size!==r.rows.length||r.rows.some(x=>!input.rows.some(y=>y.member_id===x.member_id&&y.source_name===x.source_name&&y.buy_ins===x.buy_ins&&y.buy_in_total===x.buy_in_total&&y.cashout===x.cashout)||x.net!==x.cashout-x.buy_in_total||!members.some(m=>m.id===x.member_id&&m.name===x.member_name)))throw Error('Server preview differs from reviewed accounts or original amounts.');
 return p;
}
export function historyCandidates(session:ImportedSession,games:SavedGame[],roomId:string){
 return verifyGames(games,roomId).filter(g=>brisbaneDate(g.scheduled_at*1000)===session.date).sort((a,b)=>a.scheduled_at-b.scheduled_at);
}
export function compareHistory(session:ImportedSession,g:HistoryDetail,roomId:string,mapping:Record<number,string>){
 parseImported([session]);verifyDetail(g,roomId,g.id);
 if(brisbaneDate(g.scheduled_at*1000)!==session.date)throw Error('Saved game is not from the original source date.');
 const played=g.players.filter(p=>p.buy_ins>0),ids=session.players.map((_,i)=>mapping[i]||'');
 const rows=session.players.map((p,i)=>{const id=ids[i],v=played.find(x=>x.user_id===id),valid=!!v&&Number.isSafeInteger(v.buy_in_total)&&Number(v.buy_in_total)>0&&Number.isSafeInteger(v.cashout)&&Number(v.cashout)>=0;
 return {source:p.player,saved:v?.display_name||null,sourceIn:p.buyIn,sourceOut:p.cashOut,savedIn:valid?v!.buy_in_total!:null,savedOut:valid?v!.cashout!:null,status:!id?'unmapped':ids.filter(x=>x===id).length>1?'duplicate':!valid?'unavailable':v!.buy_in_total===p.buyIn&&v!.cashout===p.cashOut?'matched':'different'}});
 const unmapped=played.filter(p=>!ids.includes(p.user_id));
 const all=played.length>0&&played.every(p=>Number.isSafeInteger(p.buy_in_total)&&Number(p.buy_in_total)>0&&Number.isSafeInteger(p.cashout)&&Number(p.cashout)>=0&&p.net===Number(p.cashout)-Number(p.buy_in_total))&&g.players.filter(p=>p.buy_ins===0).every(p=>[p.buy_in_total,p.cashout,p.net].every(n=>n==null||n===0));
 const reconciled=all&&g.variance===0&&played.reduce((n,p)=>n+Number(p.buy_in_total)-Number(p.cashout),0)===0;
 return {rows,unmapped,reconciled,matches:reconciled&&rows.every(r=>r.status==='matched')&&!unmapped.length&&played.length===rows.length};
}
export function verifyImported(roomId:string,id:string,input:HistoricalInput,g:HistoryDetail,list:HistoryGame[],history:HistoryGame[],leaders:Leader[]){
 verifyDetail(g,roomId,id);verifyGames(list,roomId);verifyGames(history,roomId);
 const ts=Date.parse(input.date+'T'+input.time+':00+10:00')/1000;
 const valid=(x:SavedGame)=>x.id===id&&x.event_id===roomId&&x.status==='settled'&&x.scheduled_at===ts&&(x.location||'')===input.venue&&x.seats===input.rows.length;
 if(!valid(g)||!list.some(valid)||!history.some(valid)||g.historical_import!==true||g.historical_date!==input.date||g.payment_history!=='unverified'||g.variance!==0||!Array.isArray(g.transfers)||g.transfers.length||g.players.length!==input.rows.length||!Array.isArray(leaders))throw Error('Saved historical game, original date or payment evidence could not be verified.');
 if(g.players.some(p=>!input.rows.some(r=>r.member_id===p.user_id&&r.source_name===p.display_name&&r.buy_ins===p.buy_ins&&r.buy_in_total===p.buy_in_total&&r.cashout===p.cashout&&r.cashout-r.buy_in_total===p.net)))throw Error('Saved player results differ from the original source.');
 for(const r of input.rows){const matches=leaders.filter(l=>Array.isArray(l.source_game_players)&&l.source_game_players.some(ref=>ref.game_id===id&&ref.user_id===r.member_id));if(matches.length!==1||matches[0].user_id!==r.member_id||matches[0].identity_review_required||matches[0].source_game_players!.filter(ref=>ref.game_id===id).length!==1)throw Error('Historical result was saved but leaderboard identity still requires review. Do not import again.')}
 return g;
}
