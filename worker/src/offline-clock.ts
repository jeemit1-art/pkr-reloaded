
type Level=[number,number,number,number,number,number];
type Base=['running'|'paused',number,number,number];
type Entry=[string,string,number,number,number];
type Elimination=[string,number,number];
type Seat=[string,number|null,number,number|null,number|null];
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const nullable=(v:unknown)=>v===null||n(v);
export function reviewedOfflineClock(raw:unknown,now:number){
 if(!raw||typeof raw!=='object')throw Error('Review the original and local tournament clock.');
 const b=raw as Record<string,unknown>,base=b.base,levels=b.levels,entries=b.entries,eliminations=b.eliminations,seats=b.seats,desired=b.desired;
 if(!n(b.prepared_at)||b.prepared_at>now||now-b.prepared_at>=43200)throw Error('Offline clock recovery expired or device time is inconsistent.');
 if(!Array.isArray(levels)||!levels.length||levels.length>100||
    levels.some((l,i)=>!Array.isArray(l)||l.length!==6||!l.every(n)||l[0]!==i+1||l[4]<30||l[4]>7200||(l[5]!==0&&l[5]!==1)||(!l[5]&&(l[1]<1||l[2]<=l[1]))))throw Error('Invalid reviewed blind structure.');
 if(!Array.isArray(base)||base.length!==4||(base[0]!=='running'&&base[0]!=='paused')||!n(base[1])||base[1]<1||base[1]>levels.length||!n(base[2])||base[2]<1||base[2]>b.prepared_at+30||!n(base[3]))throw Error('Original clock required.');
 if(!Array.isArray(desired)||desired.length!==2||!n(desired[0])||desired[0]<base[1]||desired[0]>levels.length||!n(desired[1])||desired[1]>levels[desired[0]-1][4])throw Error('Invalid reviewed paused clock.');
 const initial=Math.min(levels[base[1]-1][4],base[0]==='paused'?base[3]:Math.max(0,b.prepared_at-base[2]));
 if(desired[0]===base[1]&&desired[1]<initial)throw Error('A reviewed clock cannot run backwards.');
 if(!Array.isArray(entries)||entries.length>500||entries.some(x=>!Array.isArray(x)||x.length!==5||!id(x[0])||typeof x[1]!=='string'||!x[1]||x[1].length>32||!x.slice(2).every(n))||new Set(entries.map(x=>x[0])).size!==entries.length)throw Error('Invalid reviewed entries.');
 if(!Array.isArray(eliminations)||eliminations.length>100||eliminations.some(x=>!Array.isArray(x)||x.length!==3||!id(x[0])||!n(x[1])||x[1]<1||!n(x[2]))||new Set(eliminations.map(x=>x[0])).size!==eliminations.length)throw Error('Invalid reviewed eliminations.');
 if(!Array.isArray(seats)||seats.length<2||seats.length>100||seats.some(x=>!Array.isArray(x)||x.length!==5||!id(x[0])||!(x[1]===null||(n(x[1])&&x[1]>=1&&x[1]<=15))||!n(x[2])||!nullable(x[3])||!nullable(x[4]))||new Set(seats.map(x=>x[0])).size!==seats.length)throw Error('Invalid reviewed roster.');
 return {prepared_at:b.prepared_at,base:base as Base,levels:levels as Level[],entries:entries as Entry[],eliminations:eliminations as Elimination[],seats:seats as Seat[],desired:desired as [number,number]};
}
// Compare all recorded evidence in the same update, not merely before it.
export const offlineClockSQL=`
 UPDATE tournament_state SET status='paused',current_level=?,level_started_at=?,paused_elapsed=?
 WHERE game_id=? AND status=? AND current_level=? AND level_started_at IS ? AND paused_elapsed=?
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active')
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
 AND (SELECT COUNT(*) FROM tournament_levels WHERE game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM tournament_levels l WHERE l.game_id=? AND l.level_num=json_extract(j.value,'$[0]')
  AND l.small_blind=json_extract(j.value,'$[1]') AND l.big_blind=json_extract(j.value,'$[2]')
  AND l.ante=json_extract(j.value,'$[3]') AND l.duration_secs=json_extract(j.value,'$[4]') AND l.is_break=json_extract(j.value,'$[5]')))
 AND (SELECT COUNT(*) FROM tournament_rebuys WHERE game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM tournament_rebuys r WHERE r.game_id=? AND r.id=json_extract(j.value,'$[0]')
  AND r.type=json_extract(j.value,'$[1]') AND r.chips=json_extract(j.value,'$[2]') AND r.amount_paid=json_extract(j.value,'$[3]') AND r.created_at=json_extract(j.value,'$[4]')))
 AND (SELECT COUNT(*) FROM tournament_eliminations WHERE game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM tournament_eliminations e WHERE e.game_id=? AND e.id=json_extract(j.value,'$[0]')
  AND e.finishing_position=json_extract(j.value,'$[1]') AND e.eliminated_at=json_extract(j.value,'$[2]')))
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]')
  AND p.seat_number IS json_extract(j.value,'$[1]') AND p.buy_ins=json_extract(j.value,'$[2]')
  AND p.buy_in_total IS json_extract(j.value,'$[3]') AND p.cashout IS json_extract(j.value,'$[4]')))
`;
export function offlineClockBindings(game:string,b:ReturnType<typeof reviewedOfflineClock>,now:number){
 const [level,elapsed]=b.desired;
 const rows=[b.levels,b.entries,b.eliminations,b.seats];
 return [level,now-elapsed,elapsed,game,...b.base,game,game,game,game,game,...rows.flatMap(r=>[game,r.length,JSON.stringify(r),game])];
}
// If the update matched no row, the CHECK on operation rejects this insert;
// the entire financialBatch, including the attempted clock write, rolls back.
export const offlineClockAuditSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'tournament_clock',game_id,CASE WHEN changes()=1 THEN 'update' ELSE 'conflict' END,
 actor_id,action,request_id,?,? FROM pkr_financial_write_context WHERE game_id=?
`;
