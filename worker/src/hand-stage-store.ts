
import {stageChanged,type HandStage} from './hand-stage';
const evidenceSQL=`
 EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=?)
 AND EXISTS(SELECT 1 FROM tournament_state WHERE game_id=? AND status=? AND current_level=? AND level_started_at IS ? AND paused_elapsed=?)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM tournament_levels WHERE game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM tournament_levels l WHERE l.game_id=? AND l.level_num=json_extract(j.value,'$[0]')
  AND l.small_blind=json_extract(j.value,'$[1]') AND l.big_blind=json_extract(j.value,'$[2]')
  AND l.ante=json_extract(j.value,'$[3]') AND l.duration_secs=json_extract(j.value,'$[4]') AND l.is_break=json_extract(j.value,'$[5]')))
`;
export const stageGuardSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'tournament_hand_stage',?,CASE WHEN ${evidenceSQL}
 AND NOT EXISTS(SELECT 1 FROM pkr_financial_actor_events e WHERE e.game_id=? AND e.entity_type='tournament_hand_stage' AND e.entity_id=?)
 THEN 'insert' ELSE 'conflict' END,actor_id,action,request_id,?,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
export function stageGuardBindings(game:string,hand:string,previous:number,s:HandStage){
 return [hand,game,previous,game,...s.before,game,game,s.levels.length,JSON.stringify(s.levels),game,game,hand,JSON.stringify(s.before),JSON.stringify({after:s.after}),game];
}
export const stageAdvanceSQL=`
 UPDATE tournament_state SET status='paused',current_level=?,level_started_at=?,paused_elapsed=0
 WHERE game_id=? AND status=? AND current_level=? AND level_started_at IS ? AND paused_elapsed=?
 AND EXISTS(SELECT 1 FROM pkr_financial_actor_events e JOIN pkr_financial_write_context c ON c.game_id=e.game_id AND c.request_id=e.request_id
 WHERE e.game_id=tournament_state.game_id AND e.entity_type='tournament_hand_stage' AND e.entity_id=?)
`;
export function stageAdvanceBindings(game:string,hand:string,s:HandStage){
 if(!stageChanged(s))throw Error('No stage transition is recorded.');
 return [s.after[1],s.after[2],game,...s.before,hand];
}
export async function savedHandStage(db:D1Database,game:string,hand:string){
 const r=await db.prepare("SELECT json_extract(new_json,'$.after[1]') AS level FROM pkr_financial_actor_events WHERE game_id=? AND entity_type='tournament_hand_stage' AND entity_id=? AND operation='insert' ORDER BY id DESC LIMIT 1").bind(game,hand).first<{level:number}>();
 return r?.level??null;
}
