import {receiptsBeforeLocalEntries,type ObservedTournamentEntry} from './tournament-entry-observations';

/** A stable digest of all recorded additional entries, not a clock snapshot.
 * Recheck the exact canonical JSON inside the financial transaction. */
export const tournamentEntriesSQL=`SELECT json_group_array(json(item)) AS snapshot FROM (
 SELECT json_array(id,player_name,type,chips,amount_paid,created_at) AS item
 FROM tournament_rebuys WHERE game_id=? ORDER BY id LIMIT 1001
)`;
export async function tournamentEntriesEvidence(db:D1Database,game:string,prefix:ObservedTournamentEntry[]=[]){
 const row=await db.prepare(tournamentEntriesSQL).bind(game).first<{snapshot:string}>();
 if(!row||!row.snapshot)return null;
 const values=JSON.parse(row.snapshot);
 if(!Array.isArray(values)||values.length>1000)return null;
 const original=prefix.length?JSON.stringify(receiptsBeforeLocalEntries(values,prefix,(await db.prepare('SELECT user_id,display_name,seat_number FROM game_players WHERE game_id=?').bind(game).all<{user_id:string;display_name:string;seat_number:number|null}>()).results)):row.snapshot;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(original));
 return {raw:row.snapshot,revision:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
}
export const tournamentEntryBoundarySQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'tournament_hand_boundary',?,CASE WHEN
 EXISTS(SELECT 1 FROM tournament_state t JOIN games g ON g.id=t.game_id WHERE t.game_id=? AND t.status IN ('running','paused') AND g.status='active' AND g.current_hand_no=?)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (${tournamentEntriesSQL})=?
 THEN 'insert' ELSE 'conflict' END,actor_id,action,request_id,NULL,?
 FROM pkr_financial_write_context WHERE game_id=?
`;

/** Same-level observation reconciliation: recheck the saved rules and exact
 * participant identity inside the same transaction as the next hand. */
export const offlineTournamentEntryCreditSQL=`
 UPDATE tournament_state SET total_chips_in_play=total_chips_in_play+?
 WHERE game_id=? AND status='running' AND current_level=? AND starting_chips=? AND rebuy_allowed=? AND rebuy_levels=? AND addon_allowed=? AND addon_chips=?
 AND ((?='rebuy' AND rebuy_allowed=1 AND current_level<=rebuy_levels AND starting_chips=?)
 OR (?='addon' AND addon_allowed=1 AND addon_chips=?))
 AND total_chips_in_play<=?
 AND NOT EXISTS(SELECT 1 FROM tournament_rebuys WHERE id=?)
 AND EXISTS(SELECT 1 FROM games WHERE id=tournament_state.game_id AND status='active' AND current_hand_no=?)
 AND EXISTS(SELECT 1 FROM tournament_levels l WHERE l.game_id=tournament_state.game_id AND l.level_num=tournament_state.current_level AND l.is_break=0)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=tournament_state.game_id AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM game_players p WHERE p.game_id=tournament_state.game_id AND p.display_name=? AND p.buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations e WHERE e.game_id=p.game_id AND e.player_name=p.display_name))=1
 AND EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=tournament_state.game_id AND p.user_id=? AND p.seat_number=? AND p.display_name=? AND p.buy_ins>0)
`;
// The paused variant is usable only after the stage guard in the same batch.
export const offlineStagedEntryCreditSQL=offlineTournamentEntryCreditSQL.replace("status='running'","status IN ('running','paused')");
export const offlineTournamentEntryReceiptSQL=`
 INSERT INTO tournament_rebuys(id,game_id,player_name,type,chips,amount_paid,created_at)
 SELECT ?,?,?,?,?,?,unixepoch() WHERE changes()=1
`;
export function offlineTournamentEntryBindings(game:string,previous:number,policy:import('./tournament-entry-observations').TournamentEntryPolicy,entries:ObservedTournamentEntry[],roster:[string,number,number,string][]){
 return entries.map(e=>{
  const player=roster.find(p=>p[0]===e[1]&&p[1]===e[2]);if(!player)throw Error('Additional entry player changed.');
  const name=player[3];
  return {id:e[0],credit:[e[4],game,...policy,e[3],e[4],e[3],e[4],Number.MAX_SAFE_INTEGER-e[4],e[0],previous,name,e[1],e[2],name],receipt:[e[0],game,name,e[3],e[4],e[5]],observation:e};
 });
}
