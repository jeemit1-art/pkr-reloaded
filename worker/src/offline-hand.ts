
type Roster=[string,number,number,string];
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export const validObservedBoard=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=5&&v.every(c=>typeof c==='string'&&/^[2-9TJQKA][♠♥♦♣]$/.test(c))&&new Set(v).size===v.length;
export const validObservedId=(v:unknown):v is string=>typeof v==='string'&&/^native-observed-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function reviewedHandContext(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Review the original hand.');
 const b=raw as Record<string,unknown>,r=b.expected_roster;
 if((b.expected_mode!=='full'&&b.expected_mode!=='manual')||!validObservedBoard(b.expected_board)||!n(b.expected_pot_chips)||!n(b.expected_action_count)||b.expected_action_count>2200||
  (b.expected_action_count===0?b.expected_last_action_id!==null:!id(b.expected_last_action_id))||
  !Array.isArray(r)||r.length<2||r.length>15||r.some(p=>!Array.isArray(p)||p.length!==4||!id(p[0])||!n(p[1])||p[1]<1||p[1]>15||!n(p[2])||p[2]<1||typeof p[3]!=='string'||!p[3].trim()||p[3].length>120)||
  new Set(r.map(p=>p[0])).size!==r.length||new Set(r.map(p=>p[1])).size!==r.length)throw Error('Original hand, action sequence and exact roster required.');
 return {mode:b.expected_mode,board:b.expected_board,pot:b.expected_pot_chips,count:b.expected_action_count,last:b.expected_last_action_id as string|null,roster:r as Roster[]};
}
export const observedHandGuardSQL=`
 EXISTS(SELECT 1 FROM hands WHERE id=? AND game_id=? AND voided=0 AND mode=? AND pot_chips=? AND board=?)
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active')
 AND NOT EXISTS(SELECT 1 FROM hand_results WHERE hand_id=?)
 AND (SELECT COUNT(*) FROM hand_actions WHERE hand_id=?)=?
 AND (SELECT id FROM hand_actions WHERE hand_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1) IS ?
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND seat_number IS NOT NULL AND buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=game_players.game_id AND te.player_name=game_players.display_name))=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]')
  AND p.seat_number=json_extract(j.value,'$[1]') AND p.buy_ins=json_extract(j.value,'$[2]') AND p.display_name=json_extract(j.value,'$[3]') AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=p.game_id AND te.player_name=p.display_name)))
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
`;
export const observedActionInsertSQL=`
 INSERT INTO hand_actions(id,hand_id,game_id,user_id,display_name,street,action,chips)
 SELECT ?,?,?,?,?,?,?,? WHERE ${observedHandGuardSQL}
 ON CONFLICT(id) DO NOTHING
`;
export const observedBoardSQL=`
 UPDATE hands SET board=? WHERE id=? AND game_id=? AND ${observedHandGuardSQL}
`;
export function observedGuardBindings(game:string,hand:string,b:ReturnType<typeof reviewedHandContext>){
 return [hand,game,b.mode,b.pot,JSON.stringify(b.board),game,hand,hand,b.count,hand,b.last,game,b.roster.length,JSON.stringify(b.roster),game,game,game,game,game];
}
export const observedHandAuditSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,?,?,CASE WHEN changes()=1 THEN ? ELSE 'conflict' END,actor_id,action,request_id,?,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
