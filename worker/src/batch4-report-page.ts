import type {D1Database} from '@cloudflare/workers-types';
import {reportingUnusedSeats,reportingFields} from './reporting-unused-seats';
const MAX_GAMES=1000,PAGE=50;
type Row={id:string;event_id:string;scheduled_at:number;status:string;historical_import:number;players_json:string};
export async function reportPage(db:D1Database,roomId:string,offset:number,version:string|null,historical:boolean){
 const historicalField=historical?"EXISTS(SELECT 1 FROM pkr_historical_imports h WHERE h.event_id=g.event_id AND h.game_id=g.id)":"0";
 const sql="SELECT g.id,g.event_id,g.scheduled_at,g.status,"+historicalField+" AS historical_import,(SELECT json_group_array(json_object('game_id',p.game_id,'user_id',p.user_id,'display_name',p.display_name,'seat_number',p.seat_number,'buy_ins',p.buy_ins,'buy_in_total',p.buy_in_total,'cashout',p.cashout,'net',p.net,'settled_at',p.settled_at)) FROM (SELECT game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=g.id ORDER BY user_id) p) AS players_json FROM games g WHERE g.event_id=? AND g.status='settled' ORDER BY g.scheduled_at,g.id LIMIT "+(MAX_GAMES+1);
 const {results}=await db.prepare(sql).bind(roomId).all<Row>();
 if(results.length>MAX_GAMES)return {legacy:true as const};
 const unused=results.length?await reportingUnusedSeats(db,roomId):new Map<string,string[]>();
 const games=results.map(r=>({id:r.id,event_id:r.event_id,scheduled_at:r.scheduled_at,status:r.status,historical_import:r.historical_import===1,...reportingFields(unused.get(r.id)),players:JSON.parse(r.players_json)}));
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(games)));
 const current=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
 if((version!==null&&version!==current)||offset>games.length||offset>0&&offset===games.length)return null;
 return {event_id:roomId,version:current,total_games:games.length,offset,next_offset:offset+PAGE<games.length?offset+PAGE:null,games:games.slice(offset,offset+PAGE)};
}
