// Series metadata is explicit. Historical series without a saved baseline
// can be inspected but must not be bulk edited using a guessed cadence.
export type SeriesOccurrence={id:string;scheduled_at:number;status:string;index:number;expected_at:number|null;deadline_hours:number;location:string|null};
export type SeriesSnapshot={series_id:string;event_id:string;version:string;cadence:'weekly'|'fortnightly'|null;count:number;complete:boolean;occurrences:SeriesOccurrence[]};
export type SeriesChange={id:string;from:number;to:number};
export function seriesEligibility(row:SeriesOccurrence,now:number){
 if(row.status!=='scheduled')return 'Preserved: '+row.status;
 if(row.scheduled_at<=now)return 'Preserved: past session';
 if(row.expected_at===null)return 'Preserved: original cadence unavailable';
 if(row.expected_at!==row.scheduled_at)return 'Preserved: individually rescheduled';
 if(row.deadline_hours>0&&row.scheduled_at-row.deadline_hours*3600<=now)return 'Preserved: RSVP cutoff closed';
 return null;
}
export function seriesShift(snapshot:SeriesSnapshot,minutes:number,now=Math.floor(Date.now()/1000)):SeriesChange[]{
 if(!snapshot.complete||!snapshot.cadence||!Number.isSafeInteger(minutes)||minutes===0||Math.abs(minutes)>525600)throw Error('Enter a non-zero whole-minute change for a complete verified series (maximum one year).');
 const change:SeriesChange[]=[],dates=new Set<number>();
 for(const row of snapshot.occurrences){
  const preserve=seriesEligibility(row,now),next=preserve?row.scheduled_at:row.scheduled_at+minutes*60;
  if(!Number.isSafeInteger(next)||next<=0||next>253402300799)throw Error('Invalid resulting session date.');
  if(!preserve&&(next<=now||row.deadline_hours>0&&next-row.deadline_hours*3600<=now))throw Error('A moved session or RSVP cutoff would be in the past.');
  if(dates.has(next))throw Error('Two occurrences would share the same date and time. Review exceptions individually.');
  dates.add(next);if(!preserve)change.push({id:row.id,from:row.scheduled_at,to:next});
 }
 if(!change.length)throw Error('No future, unchanged scheduled occurrences are eligible.');
 return change;
}
export function checkedSeries(raw:unknown,roomId:string,gameId:string):SeriesSnapshot{
 if(!raw||typeof raw!=='object')throw Error('Saved series unavailable.');
 const s=raw as SeriesSnapshot;
 if(s.event_id!==roomId||typeof s.series_id!=='string'||!s.series_id||!/^[a-f0-9]{64}$/.test(s.version)||![null,'weekly','fortnightly'].includes(s.cadence)||typeof s.complete!=='boolean'||!Number.isSafeInteger(s.count)||s.count<2||s.count>4||!Array.isArray(s.occurrences)||!s.occurrences.length||s.occurrences.length>s.count)throw Error('Series records could not be verified.');
 const ids=new Set<string>(),indices=new Set<number>();
 for(const r of s.occurrences){if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!Number.isSafeInteger(r.index)||r.index<1||r.index>s.count||indices.has(r.index)||!Number.isSafeInteger(r.scheduled_at)||r.scheduled_at<=0||!['scheduled','lobby','active','settled','cancelled'].includes(r.status)||r.expected_at!==null&&(!Number.isSafeInteger(r.expected_at)||r.expected_at<=0)||!Number.isSafeInteger(r.deadline_hours)||r.deadline_hours<0||r.deadline_hours>168||r.location!==null&&typeof r.location!=='string')throw Error('Series records could not be verified.');ids.add(r.id);indices.add(r.index);}
 if(!ids.has(gameId)||s.complete&&s.occurrences.length!==s.count)throw Error('Series scope or coverage changed.');
 return s;
}
export function sameSeriesChanges(a:SeriesChange[],b:SeriesChange[]){return JSON.stringify(a.map(r=>[r.id,r.from,r.to]))===JSON.stringify(b.map(r=>[r.id,r.from,r.to]));}
