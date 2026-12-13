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


// Register initial tournament entries before any hand or additional receipt.
// Credit the original configured chip supply once, in the same audited batch
// as guest rows and immutable opening stack evidence. The WHERE conditions
// and changes() audit make a stale or partial registration roll back.
export const tournamentGuestCreditSQL=`
 UPDATE tournament_state SET total_chips_in_play=total_chips_in_play+?
 WHERE game_id=? AND status IN ('running','paused') AND current_level=1
 AND starting_chips=? AND buy_in_amount=?
 AND total_chips_in_play=starting_chips*?
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND buy_ins>0)=?
 AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND buy_ins>0 AND (buy_ins<>1 OR buy_in_total IS NOT tournament_state.buy_in_amount OR seat_number IS NULL OR cashout IS NOT NULL OR net IS NOT NULL OR settled_at IS NOT NULL))
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=0)
 AND EXISTS(SELECT 1 FROM tournament_levels WHERE game_id=? AND level_num=1 AND is_break=0)
 AND NOT EXISTS(SELECT 1 FROM hands WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM tournament_rebuys WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
`;
export function tournamentGuestCreditBindings(game:string,terms:[number,number],originalCount:number,guests:ObservedGuest[]){
 return [terms[0]*guests.length,game,...terms,originalCount,game,originalCount,game,game,game,game,game,game,game,game,game,game];
}

// Reuses the initial-entry economic guard, plus the exact reviewed predecessor.
export const tournamentLateGuestCreditSQL=`
 UPDATE tournament_state SET total_chips_in_play=total_chips_in_play+?
 WHERE game_id=? AND status IN ('running','paused') AND current_level=? AND current_level<=? AND COALESCE((SELECT cutoff_level FROM tournament_registration_policy WHERE game_id=tournament_state.game_id),1)=?
 AND starting_chips=? AND buy_in_amount=?
 AND total_chips_in_play=starting_chips*?
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND buy_ins>0)=?
 AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND buy_ins>0 AND (buy_ins<>1 OR buy_in_total IS NOT tournament_state.buy_in_amount OR seat_number IS NULL OR cashout IS NOT NULL OR net IS NOT NULL OR settled_at IS NOT NULL))
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=?)
 AND EXISTS(SELECT 1 FROM tournament_levels WHERE game_id=? AND level_num=tournament_state.current_level AND is_break=0)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND NOT EXISTS(SELECT 1 FROM tournament_rebuys WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
`;
export function tournamentLateGuestCreditBindings(game:string,terms:[number,number],originalCount:number,guests:ObservedGuest[],previous:number,level=1,cutoff=1){
 if(!Number.isSafeInteger(previous)||previous<1||!Number.isSafeInteger(level)||!Number.isSafeInteger(cutoff)||level<1||level>cutoff||cutoff>100)throw Error('Late registration requires a completed previous hand.');
 const args=tournamentGuestCreditBindings(game,terms,originalCount,guests);args.splice(9,0,previous);args.splice(2,0,level,cutoff,cutoff);return args;
}
