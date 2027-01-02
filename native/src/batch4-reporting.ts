// Read-only reporting and directory projections. All dates use the existing
// Brisbane convention. No changes to saved epoch timestamps or financial data.
export type CalendarPeriod='Month'|'Quarter'|'Year'|'Financial year'|'Season'|'All time'|'Custom';
export type DateRange={from:string;to:string};
export const periodNames:CalendarPeriod[]=['Month','Quarter','Year','Financial year','Season','All time','Custom'];
export const periodName=(p:CalendarPeriod)=>p==='Season'?'Last 6 calendar months':p;
const dayMs=86400000,offset=36000000;
function dateStart(value:string):number|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const [y,m,d]=value.split('-').map(Number);
 if(y<1970||y>9998)return null;
 const time=Date.UTC(y,m-1,d),check=new Date(time);
 return check.getUTCFullYear()===y&&check.getUTCMonth()===m-1&&check.getUTCDate()===d?(time-offset)/1000:null;
}
export function reportWindow(period:CalendarPeriod,now=Date.now()/1000,range?:DateRange):{start:number;end:number}|null{
 if(!periodNames.includes(period)||!Number.isFinite(now)||now<0)return null;
 if(period==='All time')return {start:0,end:Infinity};
 if(period==='Custom'){
  const start=dateStart(range?.from||''),last=dateStart(range?.to||'');
  return start!==null&&last!==null&&last>=start?{start,end:last+dayMs/1000}:null;
 }
 const local=new Date(now*1000+offset),y=local.getUTCFullYear(),m=local.getUTCMonth();
 const at=(year:number,month:number)=>(Date.UTC(year,month,1)-offset)/1000;
 if(period==='Month')return {start:at(y,m),end:at(y,m+1)};
 if(period==='Quarter'){const q=Math.floor(m/3)*3;return {start:at(y,q),end:at(y,q+3)};}
 if(period==='Year')return {start:at(y,0),end:at(y+1,0)};
 if(period==='Financial year'){const fy=m<6?y-1:y;return {start:at(fy,6),end:at(fy+1,6)};}
 return {start:at(y,m-5),end:at(y,m+1)};
}
export function withinReportPeriod(epoch:number,period:CalendarPeriod,now=Date.now()/1000,range?:DateRange){
 const window=reportWindow(period,now,range);return !!window&&Number.isSafeInteger(epoch)&&epoch>=window.start&&epoch<window.end;
}
export function reportDate(epoch:number){if(!Number.isSafeInteger(epoch)||epoch<0||epoch>253402264799)throw Error('Invalid saved date');return new Date(epoch*1000+offset).toISOString().slice(0,10);}
export function netStatistics(values:number[]){
 if(values.some(v=>!Number.isSafeInteger(v)))return null;
 let total=0,wins=0,losses=0,draws=0,best:number|null=null,worst:number|null=null;
 for(const n of values){total+=n;if(!Number.isSafeInteger(total))return null;if(n>0){wins++;best=best===null?n:Math.max(best,n)}else if(n<0){losses++;worst=worst===null?n:Math.min(worst,n)}else draws++;}
 return {total,count:values.length,wins,losses,draws,average:values.length?Math.round(total/values.length):null,winRate:values.length?wins*100/values.length:null,best,worst};
}
export type DirectoryOrder='name'|'activity'|'games'|'net';
export type DirectoryEvidence={user_id:string;games_played:number;total_net:number;last_played?:number|null;identity_review_required?:boolean};
export function directoryEvidence(leaders:DirectoryEvidence[]|null,id:string){
 const matches=leaders?.filter(l=>l.user_id===id)||[];
 if(matches.length!==1||matches[0].identity_review_required||!Number.isSafeInteger(matches[0].games_played)||matches[0].games_played<0||!Number.isSafeInteger(matches[0].total_net))return null;
 return matches[0];
}
export type RecordedActivity='all'|'recorded'|'zero'|'unknown';
export function recordedActivityMatches(filter:RecordedActivity,leaders:DirectoryEvidence[]|null,id:string){if(filter==='all')return true;const e=directoryEvidence(leaders,id);return filter==='unknown'?e===null:filter==='recorded'?!!e&&e.games_played>0:!!e&&e.games_played===0;}
export function orderedDirectory<T extends {id:string;name:string}>(members:T[],leaders:DirectoryEvidence[]|null,order:DirectoryOrder,displayName:(m:T)=>string=m=>m.name){
 const named=(a:T,b:T)=>displayName(a).localeCompare(displayName(b),'en-AU')||a.id.localeCompare(b.id);
 const measure=(m:T)=>{const e=directoryEvidence(leaders,m.id);if(!e)return null;const n=order==='activity'?e.last_played:order==='games'?e.games_played:e.total_net;return typeof n==='number'&&Number.isSafeInteger(n)?n:null;};
 return [...members].sort((a,b)=>{if(order==='name')return named(a,b);const x=measure(a),y=measure(b);return x===null?(y===null?named(a,b):1):y===null?-1:y-x||named(a,b)});
}
export function tiedRank<T>(rows:T[],index:number,value:(r:T)=>number|null){if(index<0||index>=rows.length)return null;const n=value(rows[index]);if(n===null)return null;return 1+rows.filter(r=>{const v=value(r);return v!==null&&v>n}).length;}
export type CsvRecord={id:string;date:number;venue:string;net:number;buyin:number|null;cashout:number|null;historical:boolean};
function csvText(s:string){const safe=/^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(s)?"'"+s:s;return '"'+safe.replace(/"/g,'""')+'"';}
function csvAmount(n:number|null){if(n===null)return '';if(!Number.isSafeInteger(n))throw Error('Invalid saved amount');return (n<0?'-':'')+Math.floor(Math.abs(n)/100)+'.'+String(Math.abs(n)%100).padStart(2,'0');}
export function personalResultsCsv(rows:CsvRecord[],selection='Selected period'){
 const ids=new Set<string>(),lines=['Game ID,Date (Brisbane),Venue,Net (AUD),Recorded buy-ins (AUD),Recorded cash-out (AUD),Source,Report selection,Completeness'];
 for(const r of rows){if(!r.id||ids.has(r.id))throw Error('Duplicate or missing saved game');ids.add(r.id);lines.push([csvText(r.id),reportDate(r.date),csvText(r.venue),csvAmount(r.net),csvAmount(r.buyin),csvAmount(r.cashout),r.historical?'Historical import':'Saved session',csvText(selection),csvText(r.buyin===null||r.cashout===null?'Verified net; missing amounts not recorded':'Verified saved result')].join(','));}
 return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
