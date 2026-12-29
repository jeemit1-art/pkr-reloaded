
import type {TournamentReview} from './api';
import type {LiveDetail} from './host-records';
export type ClockLevel=[number,number,number,number,number,number]; // stage, small, big, ante, duration, break
export type ClockBase=['running'|'paused',number,number,number];
export type ClockEntry=[string,string,number,number,number];
export type ClockElimination=[string,number,number];
export type ClockSeat=[string,number|null,number,number|null,number|null];
export type ClockEvidence={levels:ClockLevel[];entries:ClockEntry[];eliminations:ClockElimination[];seats:ClockSeat[]};
export type OfflineClockRecord=ClockEvidence&{v:1;session:string;owner:string;id:string;room:string;at:number;base:ClockBase;local:{status:'running'|'paused';level:number;elapsed:number;anchor:number}};
const lifetime=12*3600000;
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const nullable=(v:unknown)=>v===null||n(v);
export function validateClockEvidence(e:ClockEvidence){
 if(!Array.isArray(e.levels)||!e.levels.length||e.levels.length>100||
    e.levels.some((l,i)=>!Array.isArray(l)||l.length!==6||!l.every(n)||l[0]!==i+1||l[4]<30||l[4]>7200||
    (l[5]!==0&&l[5]!==1)||(!l[5]&&(l[1]<1||l[2]<=l[1]))))throw Error('Invalid saved blind structure.');
 if(!Array.isArray(e.entries)||e.entries.length>500||e.entries.some(x=>!Array.isArray(x)||x.length!==5||!id(x[0])||typeof x[1]!=='string'||!x[1]||x[1].length>32||!x.slice(2).every(n))||
    new Set(e.entries.map(x=>x[0])).size!==e.entries.length)throw Error('Invalid saved tournament entries.');
 if(!Array.isArray(e.eliminations)||e.eliminations.length>100||e.eliminations.some(x=>!Array.isArray(x)||x.length!==3||!id(x[0])||!n(x[1])||x[1]<1||!n(x[2]))||
    new Set(e.eliminations.map(x=>x[0])).size!==e.eliminations.length)throw Error('Invalid saved eliminations.');
 if(!Array.isArray(e.seats)||e.seats.length<2||e.seats.length>100||e.seats.some(x=>!Array.isArray(x)||x.length!==5||!id(x[0])||!(x[1]===null||(n(x[1])&&x[1]>=1&&x[1]<=15))||!n(x[2])||!nullable(x[3])||!nullable(x[4]))||
    new Set(e.seats.map(x=>x[0])).size!==e.seats.length)throw Error('Invalid saved tournament roster.');
}
export function clockEvidence(g:LiveDetail,t: TournamentReview):ClockEvidence{
 const evidence:ClockEvidence={
  levels:t.levels.map(l=>[l.level_num,l.small_blind,l.big_blind,l.ante??0,l.duration_secs,l.is_break??0]),
  entries:t.rebuys.map(r=>[r.id,r.type,r.chips!,r.amount_paid,r.created_at!]),
  eliminations:t.eliminations.map(r=>[r.id!,r.finishing_position,r.eliminated_at!]),
  seats:g.players.map(p=>[p.user_id,p.seat_number,p.buy_ins,p.buy_in_total??null,p.cashout])
 };
 validateClockEvidence(evidence);return evidence;
}
export function clockBase(t:TournamentReview,game:string):ClockBase{
 const s=t.state;
 if(!s||s.game_id!==game||(s.status!=='running'&&s.status!=='paused')||!n(s.current_level)||s.current_level<1||!n(s.level_started_at)||s.level_started_at<1||!n(s.paused_elapsed))throw Error('Prepare a started tournament with a verified clock.');
 return [s.status,s.current_level,s.level_started_at,s.paused_elapsed];
}
export function prepareClock(g:LiveDetail,t:TournamentReview,owner:string,session:string,now=Date.now()):OfflineClockRecord{
 if(g.status!=='active'||g.format!=='tournament'||g.historical_import||!id(owner)||!id(session)||!id(g.id)||!id(g.event_id))throw Error('A verified active tournament is required.');
 const base=clockBase(t,g.id),e=clockEvidence(g,t),duration=e.levels[base[1]-1]?.[4];
 if(duration===undefined||base[2]>Math.floor(now/1000)+30)throw Error('Tournament clock or device time is inconsistent.');
 const elapsed=Math.min(duration,base[0]==='paused'?base[3]:Math.max(0,Math.floor(now/1000)-base[2]));
 return readClock(JSON.stringify({v:1,session,owner,id:g.id,room:g.event_id,at:now,...e,base,local:{status:base[0],level:base[1],elapsed,anchor:now}}),session,now);
}
export function readClock(raw:string,session:string,now=Date.now()):OfflineClockRecord{
 const r=JSON.parse(raw) as OfflineClockRecord;
 if(!r||r.v!==1||!session||r.session!==session||!id(r.owner)||!id(r.id)||!id(r.room)||!n(r.at)||now<r.at||now-r.at>=lifetime)throw Error('Offline tournament clock expired or unavailable.');
 validateClockEvidence(r);
 const b=r.base,l=r.local;
 if(!Array.isArray(b)||b.length!==4||(b[0]!=='running'&&b[0]!=='paused')||!n(b[1])||b[1]<1||b[1]>r.levels.length||!n(b[2])||b[2]<1||!n(b[3])||
    !l||(l.status!=='running'&&l.status!=='paused')||!n(l.level)||l.level<b[1]||l.level>r.levels.length||!n(l.elapsed)||l.elapsed>r.levels[l.level-1][4]||!n(l.anchor)||l.anchor<r.at||l.anchor>now)
  throw Error('Saved local clock is inconsistent.');
 return r;
}
export function projectClock(r:OfflineClockRecord,now=Date.now()){
 readClock(JSON.stringify(r),r.session,now);
 let {level,elapsed,status}=r.local;
 if(status==='running')elapsed+=Math.floor((now-r.local.anchor)/1000);
 while(status==='running'&&level<r.levels.length&&elapsed>=r.levels[level-1][4]){elapsed-=r.levels[level-1][4];level++;}
 const duration=r.levels[level-1][4],finished=level===r.levels.length&&elapsed>=duration;
 return {level,elapsed:Math.min(duration,elapsed),status,finished,remaining:Math.max(0,duration-elapsed)};
}
export function changeLocalClock(r:OfflineClockRecord,op:'pause'|'resume'|'next',now=Date.now()):OfflineClockRecord{
 const p=projectClock(r,now);let {level,elapsed,status}=p;
 if(op==='pause'){if(status!=='running')throw Error('Clock is already paused.');status='paused';}
 else if(op==='resume'){if(status!=='paused'||p.finished)throw Error('Clock cannot resume.');status='running';}
 else{if(level>=r.levels.length)throw Error('No further blind stages.');level++;elapsed=0;}
 return {...r,local:{status,level,elapsed,anchor:now}};
}
export function clockReconcileBody(r:OfflineClockRecord,now=Date.now()){
 const p=projectClock(r,now);
 if(p.status!=='paused')throw Error('Pause the local clock before reviewing it for synchronisation.');
 return {prepared_at:Math.floor(r.at/1000),base:r.base,levels:r.levels,entries:r.entries,eliminations:r.eliminations,seats:r.seats,desired:[p.level,p.elapsed] as [number,number]};
}
export function sameClockBaseline(r:OfflineClockRecord,g:LiveDetail,t:TournamentReview){
 if(g.id!==r.id||g.event_id!==r.room||g.status!=='active'||g.format!=='tournament'||g.historical_import)return false;
 const e=clockEvidence(g,t);
 const canonical=(a:unknown[])=>a.map(x=>JSON.stringify(x)).sort().join('\n');
 return JSON.stringify(clockBase(t,g.id))===JSON.stringify(r.base)&&JSON.stringify(e.levels)===JSON.stringify(r.levels)&&
  canonical(e.entries)===canonical(r.entries)&&canonical(e.eliminations)===canonical(r.eliminations)&&canonical(e.seats)===canonical(r.seats);
}
