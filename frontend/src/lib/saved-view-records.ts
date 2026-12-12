// Read-only projections of saved records. Money is integer cents.
const whole=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const cents=(v:unknown):v is number=>whole(v)&&v>=0;
export type SavedPlayer={display_name:string;user_id?:string;seat_number:number|null;buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null};
export function recordedPlayer(p:SavedPlayer,legacyDefault?:number){
 if(!p||typeof p.display_name!=='string'||!p.display_name.trim()||!cents(p.buy_ins)||!(p.buy_in_total==null||cents(p.buy_in_total))||!(p.cashout===null||cents(p.cashout))||!(p.net===null||whole(p.net)))throw Error('A saved player record could not be verified.');
 const legacy=p.buy_ins>0&&!(cents(p.buy_in_total)&&p.buy_in_total>0);
 const invested=legacy?(cents(legacyDefault)&&legacyDefault>0&&cents(p.buy_ins*legacyDefault)?p.buy_ins*legacyDefault:null):p.buy_in_total??0;
 const cashed=p.cashout!==null;
 const net=cashed?(p.net!==null?p.net:!legacy&&invested!==null?p.cashout!-invested:null):null;
 return {invested,legacy,cashed,net};
}
export function recordedBank(players:SavedPlayer[],legacyDefault?:number){
 if(!Array.isArray(players))throw Error('Saved player list is unavailable.');
 const rows=players.map(p=>recordedPlayer(p,legacyDefault));
 const invested=rows.every(r=>r.invested!==null)?rows.reduce((n,r)=>n+r.invested!,0):null;
 const cashed=players.reduce((n,p)=>n+(p.cashout??0),0);
 if((invested!==null&&!cents(invested))||!cents(cashed))throw Error('Saved game totals are invalid.');
 return {invested,cashed,bank:invested===null?null:invested-cashed,legacy:rows.some(r=>r.legacy)};
}
export type ClockLevel={level_num:number;small_blind:number;big_blind:number;ante:number;duration_secs:number;is_break:boolean|number};
export type ClockState={status:string;current_level:number;level_started_at:number|null;paused_elapsed:number};
export type ClockSnapshot={state:ClockState|null;levels:ClockLevel[]};
export function verifyClock(raw:unknown):ClockSnapshot{
 if(!raw||typeof raw!=='object')throw Error('Tournament state is unavailable.');
 const d=raw as ClockSnapshot;
 if(!Array.isArray(d.levels)||d.levels.some(l=>!l||!cents(l.level_num)||l.level_num<1||!cents(l.duration_secs)||l.duration_secs===0||!cents(l.small_blind)||!cents(l.big_blind)||!cents(l.ante)||![0,1,true,false].includes(l.is_break))||new Set(d.levels.map(l=>l.level_num)).size!==d.levels.length)throw Error('Saved blind structure could not be verified.');
 if(d.state!==null){
  const s=d.state;
  if(!s||!['setup','running','paused','finished','completed','cancelled'].includes(s.status)||!cents(s.current_level)||!d.levels.some(l=>l.level_num===s.current_level))throw Error('Saved clock level could not be verified.');
  if(s.status==='running'&&(!cents(s.level_started_at)||s.level_started_at===0))throw Error('Saved running clock could not be verified.');
  if(s.status==='paused'&&!cents(s.paused_elapsed))throw Error('Saved paused clock could not be verified.');
 }
 return d;
}
export function clockRemaining(d:ClockSnapshot,nowMs:number):number|null{
 const s=d.state,l=d.levels.find(l=>l.level_num===s?.current_level);
 if(!s||!l||!Number.isFinite(nowMs)||['finished','completed','cancelled'].includes(s.status))return null;
 const elapsed=s.status==='running'?Math.max(0,Math.floor(nowMs/1000)-s.level_started_at!):s.status==='paused'?s.paused_elapsed:0;
 return Math.max(0,l.duration_secs-elapsed);
}
export function clockText(seconds:number|null){return seconds===null?'--:--':String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')}
export function accessRejected(error:unknown){return error instanceof Error&&/^(?:unauthorized|forbidden|group membership required|not found|http 40[134])\b|session expired|account no longer available/i.test(error.message)}
