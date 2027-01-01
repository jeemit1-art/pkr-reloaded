export type AttendanceSession={game_id:string;date:number;status:'settled'|'cancelled';eligibility:'eligible'|'unknown';response:'yes'|'no'|'maybe'|'unanswered'|'unknown';outcome:'recorded'|'unused'|'unknown'|'not_applicable'};
export type PlayerAttendance={event_id:string;player_id:string;viewer_id:string;joined_at:number;complete:boolean;sessions:AttendanceSession[]};
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export function checkedPlayerAttendance(raw:unknown,room:string,player:string,viewer:string):PlayerAttendance{
 const x=raw as PlayerAttendance;
 if(!x||x.event_id!==room||x.player_id!==player||x.viewer_id!==viewer||!integer(x.joined_at)||typeof x.complete!=='boolean'||!Array.isArray(x.sessions)||x.sessions.length>500)throw Error('Attendance scope or coverage could not be verified.');
 const ids=new Set<string>();
 for(const g of x.sessions){
  if(!g||typeof g.game_id!=='string'||!g.game_id||ids.has(g.game_id)||!integer(g.date)||g.date>253402264799||!['settled','cancelled'].includes(g.status)||!['eligible','unknown'].includes(g.eligibility)||!['yes','no','maybe','unanswered','unknown'].includes(g.response)||!['recorded','unused','unknown','not_applicable'].includes(g.outcome)||g.status==='cancelled'&&g.outcome!=='not_applicable'||g.status==='settled'&&g.outcome==='not_applicable'||g.outcome==='recorded'&&g.eligibility!=='eligible')throw Error('Invalid saved attendance evidence.');
  ids.add(g.game_id);
 }
 return x;
}
export type AttendanceTotals={settled:number;cancelled:number;eligible:number;eligibilityUnknown:number;yes:number;no:number;maybe:number;unanswered:number;responseUnknown:number;recorded:number;unused:number;outcomeUnknown:number;recordedRate:number|null;responseRate:number|null};
export function attendanceTotals(sessions:AttendanceSession[]):AttendanceTotals{
 const t:AttendanceTotals={settled:0,cancelled:0,eligible:0,eligibilityUnknown:0,yes:0,no:0,maybe:0,unanswered:0,responseUnknown:0,recorded:0,unused:0,outcomeUnknown:0,recordedRate:null,responseRate:null};
 for(const r of sessions){
  if(r.status==='cancelled'){t.cancelled++;continue}
  t.settled++;
  if(r.eligibility!=='eligible'){t.eligibilityUnknown++;continue}
  t.eligible++;
  if(r.response==='unknown')t.responseUnknown++;else t[r.response]++;
  if(r.outcome==='recorded')t.recorded++;else if(r.outcome==='unused')t.unused++;else t.outcomeUnknown++;
 }
 // This is a recorded-result coverage rate, never a physical attendance
 // rate. Unknown eligibility or outcome prevents a complete percentage.
 if(t.eligible>0&&!t.eligibilityUnknown&&!t.outcomeUnknown)t.recordedRate=t.recorded*100/t.eligible;
 if(t.eligible>0&&!t.eligibilityUnknown&&!t.responseUnknown)t.responseRate=(t.yes+t.no+t.maybe)*100/t.eligible;
 return t;
}
export function monthlyAttendance(sessions:AttendanceSession[]){
 const months=new Map<string,AttendanceSession[]>();
 for(const r of sessions){const key=new Date(r.date*1000+36000000).toISOString().slice(0,7),rows=months.get(key)||[];rows.push(r);months.set(key,rows)}
 return [...months].sort(([a],[b])=>b.localeCompare(a)).map(([month,rows])=>({month,...attendanceTotals(rows)}));
}
