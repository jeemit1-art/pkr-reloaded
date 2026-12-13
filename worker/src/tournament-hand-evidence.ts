
/** A stable digest of all recorded additional entries, not a clock snapshot.
 * Recheck the exact canonical JSON inside the financial transaction. */
export const tournamentEntriesSQL=`SELECT json_group_array(json(item)) AS snapshot FROM (
 SELECT json_array(id,player_name,type,chips,amount_paid,created_at) AS item
 FROM tournament_rebuys WHERE game_id=? ORDER BY id LIMIT 1001
)`;
export async function tournamentEntriesEvidence(db:D1Database,game:string){
 const row=await db.prepare(tournamentEntriesSQL).bind(game).first<{snapshot:string}>();
 if(!row||!row.snapshot)return null;
 const values=JSON.parse(row.snapshot);
 if(!Array.isArray(values)||values.length>1000)return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.snapshot));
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
