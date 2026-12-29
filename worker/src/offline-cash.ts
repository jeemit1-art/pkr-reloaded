// Compare the whole observed seat against its original revision, then record
// both amounts in one mutation. No settlement or payment is executed.
type Amounts=[number,number,number|null];
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function amounts(v:unknown):v is Amounts{
 return Array.isArray(v)&&v.length===3&&money(v[0])&&v[0]<=1000&&money(v[1])&&
 (v[2]===null||money(v[2]))&&(v[0]===0)===(v[1]===0)&&(v[0]>0||v[2]===null);
}
export function reviewedOfflineSeat(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Review the saved seat before synchronising.');
 const b=raw as Record<string,unknown>;
 if(!money(b.seat_number)||b.seat_number<1||b.seat_number>15||
    !money(b.expected_revision)||!Number.isSafeInteger(b.expected_revision+1)||
    !amounts(b.before)||!amounts(b.after)||JSON.stringify(b.before)===JSON.stringify(b.after))
  throw Error('The original revision, seat and both exact recorded amounts are required.');
 return {seat_number:b.seat_number,expected_revision:b.expected_revision,before:b.before,after:b.after};
}
export const offlineSeatSQL=`
 UPDATE game_players SET buy_ins=?,buy_in_total=?,cashout=?
 WHERE game_id=? AND user_id=? AND seat_number=? AND buy_ins=? AND buy_in_total=? AND cashout IS ?
 AND net IS NULL AND settled_at IS NULL
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND status='active')
 AND EXISTS(SELECT 1 FROM game_player_revisions WHERE game_id=? AND user_id=? AND revision=?)
 AND NOT EXISTS(SELECT 1 FROM tournament_state WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
`;
export function offlineSeatBindings(game:string,user:string,b:ReturnType<typeof reviewedOfflineSeat>){
 return [...b.after,game,user,b.seat_number,...b.before,game,game,user,b.expected_revision,game,game,game,game,game];
}
