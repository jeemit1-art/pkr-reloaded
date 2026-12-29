import type {Env} from './types';
import {listRoomPlayerMerges,saveRoomPlayerMerge,removeRoomPlayerMerge,validLink,type RoomPlayerMerge} from './room-player-merges';

export function roomMergeMode(env:Pick<Env,'PKR_ROOM_MERGES_D1'>):'legacy'|'migrating'|'d1'{
 return env.PKR_ROOM_MERGES_D1==='1'?'d1':env.PKR_ROOM_MERGES_D1==='migrating'?'migrating':'legacy';
}
async function requireCutover(db:D1Database){
 const row=await db.prepare('SELECT ready FROM pkr_room_merge_cutover WHERE id=1').first<{ready:number}>();
 if(row?.ready!==1)throw Error('Player history index is not verified. Contact PKR support.');
}
export async function roomMergeLinks(env:Env,eventId:string):Promise<RoomPlayerMerge[]>{
 if(roomMergeMode(env)!=='d1')return listRoomPlayerMerges(env.KV,eventId);
 await requireCutover(env.DB);
 const r=await env.DB.prepare('SELECT from_user_id,to_user_id,from_name,to_name,created_at,created_by FROM pkr_room_merges WHERE event_id=? ORDER BY created_at,from_user_id LIMIT 81').bind(eventId).all<RoomPlayerMerge>();
 if(r.results.length>80||!r.results.every(validLink))throw Error('Player history index requires review.');
 return r.results;
}
// Compare the complete reviewed alias snapshot and current host role within
// the transaction. The NOT NULL audit constraint aborts stale changes.
export async function changeRoomMerge(env:Env,eventId:string,actor:string,action:'merge'|'undo',link:RoomPlayerMerge,expected:RoomPlayerMerge[]){
 if(!validLink(link)||!expected.every(validLink)||expected.length>80)throw Error('Invalid player history link.');
 const mode=roomMergeMode(env);
 if(mode==='migrating')throw Error('Player history linking is temporarily paused for a verified storage migration.');
 if(mode==='legacy'){
  if(action==='merge')return saveRoomPlayerMerge(env.KV,eventId,link);
  return removeRoomPlayerMerge(env.KV,eventId,link,actor);
 }
 await requireCutover(env.DB);
 if(action==='merge'&&(expected.length>=80||expected.some(x=>x.from_user_id===link.from_user_id)))throw Error('Player history links changed.');
 if(action==='undo'&&!expected.some(x=>x.from_user_id===link.from_user_id))throw Error('Player history link no longer exists.');
 const audit=env.DB.prepare(`
  INSERT INTO pkr_room_merge_audit(id,event_id,action,actor_id,payload_json,created_at)
  VALUES(?,?,CASE WHEN
   EXISTS(SELECT 1 FROM pkr_room_merge_cutover WHERE id=1 AND ready=1)
   AND EXISTS(SELECT 1 FROM event_members WHERE event_id=? AND user_id=? AND role='host')
   AND (SELECT COUNT(*) FROM pkr_room_merges WHERE event_id=?)=?
   AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
    SELECT 1 FROM pkr_room_merges m WHERE m.event_id=?
    AND m.from_user_id=json_extract(j.value,'$.from_user_id')
    AND m.to_user_id=json_extract(j.value,'$.to_user_id')
    AND m.from_name=json_extract(j.value,'$.from_name')
    AND m.to_name=json_extract(j.value,'$.to_name')
    AND m.created_at=json_extract(j.value,'$.created_at')
    AND m.created_by=json_extract(j.value,'$.created_by')
   )) THEN ? ELSE NULL END,?,?,?)
 `).bind(crypto.randomUUID(),eventId,eventId,actor,eventId,expected.length,JSON.stringify(expected),eventId,action,actor,JSON.stringify(link),Date.now());
 const mutation=action==='merge'?env.DB.prepare('INSERT INTO pkr_room_merges(event_id,from_user_id,to_user_id,from_name,to_name,created_at,created_by) VALUES(?,?,?,?,?,?,?)').bind(eventId,link.from_user_id,link.to_user_id,link.from_name,link.to_name,link.created_at,link.created_by):
 env.DB.prepare('DELETE FROM pkr_room_merges WHERE event_id=? AND from_user_id=?').bind(eventId,link.from_user_id);
 const result=await env.DB.batch([audit,mutation]);
 if(result.length!==2||result.some(r=>r.meta.changes!==1))throw Error('Player history link transaction was not confirmed.');
}
