import type {D1Database,D1PreparedStatement} from '@cloudflare/workers-types';
import {checkedSeries,seriesShift,sameSeriesChanges,type SeriesSnapshot,type SeriesChange} from './batch4-series';
import {savedGamePolicy} from './game-planning-policy';
type Stored={id:string;event_id:string;scheduled_at:number;status:string;location:string|null;options_json:string};
const seriesIdSQL="CASE WHEN json_valid(r.options_json) THEN json_extract(r.options_json,'$.series_id') END";
const select="SELECT g.id,g.event_id,g.scheduled_at,g.status,g.location,r.options_json FROM games g JOIN game_rsvp_arrivals r ON r.game_id=g.id";
const parse=(raw:string):Record<string,unknown>=>{try{const v=JSON.parse(raw);return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}};
export function seriesMetadata(raw:string|null|undefined){const m=parse(raw||'');return typeof m.series_id==='string'&&m.series_id.length>0&&m.series_id.length<=128?{series_id:m.series_id}:{};}
export async function loadSeries(db:D1Database,gameId:string,roomId:string){
 const seed=await db.prepare(select+' WHERE g.id=? AND g.event_id=?').bind(gameId,roomId).first<Stored>();
 if(!seed)return null;const metadata=seriesMetadata(seed.options_json);if(!metadata.series_id)return null;
 const result=await db.prepare(select+' WHERE g.event_id=? AND '+seriesIdSQL+'=? ORDER BY g.id LIMIT 5').bind(roomId,metadata.series_id).all<Stored>();
 const rows=result.results,first=parse(seed.options_json),count=first.series_count;
 if(typeof count!=='number'||!Number.isSafeInteger(count)||count<2||count>4||rows.length>count)throw Error('Series metadata needs review.');
 const cadence=first.series_cadence==='weekly'||first.series_cadence==='fortnightly'?first.series_cadence:null;
 const occurrences=rows.map(r=>{const m=parse(r.options_json);if(m.series_count!==count||m.series_id!==metadata.series_id)throw Error('Series metadata differs.');const expected=m.series_expected_scheduled_at;return {id:r.id,scheduled_at:r.scheduled_at,status:r.status,index:m.series_index,expected_at:typeof expected==='number'&&Number.isSafeInteger(expected)&&expected>0?expected:null,deadline_hours:savedGamePolicy(r.options_json).rsvp_deadline_hours,location:r.location};}).sort((a,b)=>Number(a.index)-Number(b.index));
 const complete=rows.length===count&&!!cadence&&rows.every(r=>{const m=parse(r.options_json);return m.series_cadence===cadence&&typeof m.series_expected_scheduled_at==='number'&&Number.isSafeInteger(m.series_expected_scheduled_at)});
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(rows)));
 const version=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
 const snapshot=checkedSeries({series_id:metadata.series_id,event_id:roomId,version,cadence,count,complete,occurrences},roomId,gameId);
 return {snapshot,rows};
}
// All assertions run inside the same D1 batch before any schedule write.
// A NULL actor violates the existing NOT NULL audit context constraint and
// aborts every statement if membership, any occurrence or its settings changed.
export const SERIES_GUARD_SQL="INSERT INTO pkr_financial_write_context(game_id,actor_id,action,request_id) VALUES(?,(SELECT em.user_id FROM event_members em WHERE em.event_id=? AND em.user_id=? AND em.role IN ('host','cohost') AND ? > unixepoch() AND (SELECT COUNT(*) FROM games g JOIN game_rsvp_arrivals r ON r.game_id=g.id WHERE g.event_id=? AND "+seriesIdSQL+"=?)=? AND NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE NOT EXISTS(SELECT 1 FROM games g JOIN game_rsvp_arrivals r ON r.game_id=g.id WHERE g.id=json_extract(x.value,'$.id') AND g.event_id=? AND g.status IS json_extract(x.value,'$.status') AND g.scheduled_at IS json_extract(x.value,'$.scheduled_at') AND g.location IS json_extract(x.value,'$.location') AND r.options_json IS json_extract(x.value,'$.options_json')))),'reschedule_series',?)";
export function seriesStatements(db:D1Database,stored:{snapshot:SeriesSnapshot;rows:Stored[]},actor:string,changes:SeriesChange[],requestId:string){
 const {snapshot,rows}=stored,statements:D1PreparedStatement[]=[];
 if(!actor||!requestId||!changes.length||changes.some(x=>!rows.some(r=>r.id===x.id)))throw Error('Invalid series change.');
 for(const change of changes){const r=snapshot.occurrences.find(x=>x.id===change.id)!;const validUntil=Math.min(change.from,change.to)-r.deadline_hours*3600;statements.push(db.prepare(SERIES_GUARD_SQL).bind(change.id,snapshot.event_id,actor,validUntil,snapshot.event_id,snapshot.series_id,rows.length,JSON.stringify(rows),snapshot.event_id,requestId));}
 for(const change of changes){
  statements.push(db.prepare("UPDATE games SET scheduled_at=? WHERE id=? AND event_id=? AND status='scheduled' AND scheduled_at=?").bind(change.to,change.id,snapshot.event_id,change.from));
  statements.push(db.prepare("UPDATE game_rsvp_arrivals SET options_json=json_set(options_json,'$.series_expected_scheduled_at',?) WHERE game_id=?").bind(change.to,change.id));
  statements.push(db.prepare("INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json) VALUES(?,'game_schedule',?,'update',?,'reschedule_series',?,?,?)").bind(change.id,change.id,actor,requestId,JSON.stringify({scheduled_at:change.from,series_id:snapshot.series_id}),JSON.stringify({scheduled_at:change.to,series_id:snapshot.series_id})));
 }
 for(const change of changes)statements.push(db.prepare('DELETE FROM pkr_financial_write_context WHERE game_id=? AND request_id=?').bind(change.id,requestId));
 return statements;
}
export async function shiftSeries(db:D1Database,stored:{snapshot:SeriesSnapshot;rows:Stored[]},actor:string,minutes:number,reviewed:SeriesChange[]){
 const changes=seriesShift(stored.snapshot,minutes),requestId=crypto.randomUUID();
 if(!sameSeriesChanges(changes,reviewed))throw Error('Reviewed occurrences changed. Preview again.');
 const statements=seriesStatements(db,stored,actor,changes,requestId);
 const results=await db.batch(statements);
 if(results.length!==statements.length||results.some(r=>!r.success||r.meta.changes!==1))throw Error('Series write could not be verified. Refresh before retrying.');
 return changes;
}
