import type {ObservedGuest} from './cash-hand-transition';

// All writes are part of the audited hand-start transaction. A duplicate seat,
// previously recorded ID or name collision must fail, never silently link.
export const offlineGuestInsertSQL=`
 INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,created_at)
 SELECT ?,?,?,?,1,?,unixepoch()
 WHERE NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND (seat_number=? OR display_name=? COLLATE NOCASE))
 AND NOT EXISTS(SELECT 1 FROM game_player_revisions WHERE user_id=?)
 AND NOT EXISTS(SELECT 1 FROM event_players WHERE event_id=(SELECT event_id FROM games WHERE id=?) AND display_name=? COLLATE NOCASE)
 AND NOT EXISTS(SELECT 1 FROM event_members m JOIN users u ON u.id=m.user_id WHERE m.event_id=(SELECT event_id FROM games WHERE id=?) AND u.name=? COLLATE NOCASE)
 AND NOT EXISTS(SELECT 1 FROM game_players p JOIN games g ON g.id=p.game_id WHERE g.event_id=(SELECT event_id FROM games WHERE id=?) AND p.display_name=? COLLATE NOCASE)
`;
export const offlineGuestEventSQL=`INSERT INTO event_players(id,event_id,display_name,games_played) SELECT ?,event_id,?,1 FROM games WHERE id=?`;
export function offlineGuestBindings(game:string,g:ObservedGuest){
 return [game,g[0],g[2],g[1],g[4],game,g[1],g[2],g[0],game,g[2],game,g[2],game,g[2]];
}
