// A failing guard violates the audit context's NOT NULL constraint inside
// financialBatch. No transfers, settings or results change on a stale review.
export const reopenGuard=`
 UPDATE pkr_financial_write_context SET actor_id=CASE WHEN EXISTS(
  SELECT 1 FROM games g WHERE g.id=? AND g.status='settled' AND g.results_token=? AND g.variance=0
   AND NOT EXISTS(SELECT 1 FROM tournament_state WHERE game_id=g.id)
   AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=g.id)
   AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=g.id)
   AND NOT EXISTS(SELECT 1 FROM settlement_notification_settings WHERE game_id=g.id AND enabled=1)
   AND (SELECT count(*) FROM settlements WHERE game_id=g.id)=1
   AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=g.id
    AND (status IS NOT 'owed' OR paid_at IS NOT NULL))
   AND (SELECT count(*) FROM game_players WHERE game_id=g.id AND buy_ins>0)>=2
   AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=g.id AND buy_ins>0
    AND (settled_at IS NULL OR net IS NULL OR cashout IS NULL OR buy_in_total IS NULL OR net!=cashout-buy_in_total))
 ) THEN actor_id ELSE NULL END WHERE game_id=?`;

export type PaidRecord={from_user:string;to_user:string;amount:number;paid_at:number};
export function matchReceipts(records:PaidRecord[],transfers:{from:string;to:string;amount:number}[]){
 const times=transfers.map(()=>null as number|null);
 for(const r of records){
  const i=transfers.findIndex(t=>t.from===r.from_user&&t.to===r.to_user&&t.amount===r.amount);
  if(i<0||times[i]!==null||!Number.isSafeInteger(r.paid_at)||r.paid_at<=0)
   throw Error('Paid records require separate reconciliation.');
  times[i]=r.paid_at;
 }
 return times;
}
export const receiptsSQL=`SELECT COALESCE(json_group_array(json_object('from_user',from_user,'to_user',to_user,'amount',amount,'paid_at',paid_at)),'[]')
 FROM (SELECT from_user,to_user,amount,paid_at FROM paid_carryover WHERE game_id=? ORDER BY from_user,to_user,amount,paid_at)`;
