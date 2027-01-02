// Pure projections of canonical saved records. No name matching, no inferred
// transfer directions, no fabricated payment evidence and no network writes.
import {knownPaymentState,paymentDirection,paymentProjection,paymentStateLabel} from './payment-state.ts';
import {withinReportPeriod,reportWindow,type CalendarPeriod,type DateRange} from './batch4-reporting.ts';
export type SavedGame={
 id:string;event_id:string;scheduled_at:number;location:string|null;seats:number;
 status:string;results_token:string|null;created_at?:number;historical_import?:boolean;player_count?:number;series_id?:string;
 payment_history?:'unverified';format?:string;reporting_unused_player_ids?:string[];
};
export type SavedPlayer={
 game_id:string;user_id:string;display_name:string;seat_number:number|null;
 buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;
 settled_at?:number|null;
};
export type PaymentState='owed'|'payer_claimed'|'paid'|'not_received'|'legacy';
export type SavedTransfer={
 id:string;game_id:string;from:string;to:string;from_name:string;to_name:string;
 amount:number;status:PaymentState;paid_at?:number|null;created_at?:number|null;payment_revision?:string|null;
};
export type Ledger={games:SavedGame[];transfers:SavedTransfer[]};
export type Leader={
 user_id:string;display_name:string;games_played:number;games_won:number;
 total_net:number;biggest_win:number;biggest_loss:number;last_played?:number|null;
 identity_review_required?:boolean;source_game_players?:{game_id:string;user_id:string}[];
};
export type SavedDetail=SavedGame&{players:SavedPlayer[];transfers?:unknown[];event_name?:string};
export type PaymentAction='sent'|'received'|'not_received';
export const isCents=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value);
const validId=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256;
const historyUnknown=(g:SavedGame)=>g.historical_import===true||g.payment_history==='unverified';
export function currency(cents:unknown,signed=false){
 if(!isCents(cents))return 'Not recorded';
 const prefix=cents<0?'-':signed&&cents>0?'+':'';
 return prefix+'$'+(Math.abs(cents)/100).toLocaleString('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2});
}
export function savedDate(epoch:number){
 if(!isCents(epoch)||epoch<0||epoch>253402300799)return 'Date not recorded';
 return new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(epoch*1000));
}
export function verifyGames(games:SavedGame[],roomId:string){
 if(!Array.isArray(games)||games.some(g=>!g||!validId(g.id)||g.event_id!==roomId||!isCents(g.scheduled_at))||new Set(games.map(g=>g.id)).size!==games.length)
  throw Error('Room game records could not be verified.');
 return games;
}
export function verifyDetail(detail:SavedDetail,roomId:string,gameId:string){
 if(!detail||detail.event_id!==roomId||detail.id!==gameId||detail.status!=='settled'||!Array.isArray(detail.players))
  throw Error('Saved game does not belong to the selected room or is not settled.');
 if(detail.players.some(p=>!p||p.game_id!==gameId||!validId(p.user_id)||typeof p.display_name!=='string'||!isCents(p.buy_ins)||p.buy_ins<0||
  (p.buy_in_total!=null&&(!isCents(p.buy_in_total)||p.buy_in_total<0))||
  (p.cashout!=null&&(!isCents(p.cashout)||p.cashout<0))||
  (p.net!=null&&!isCents(p.net)))||new Set(detail.players.map(p=>p.user_id)).size!==detail.players.length)
  throw Error('Saved player records are incomplete or invalid.');
 return detail;
}
/** Compare exact server-linked saved result references to each settled game's
 * persisted roster count. Missing values are not reconstructed or inferred. */
export function savedResultCoverage(games:SavedGame[],leaders:Leader[],roomId:string):SavedGame[]|null{
 try{
  const settled=verifyGames(games,roomId).filter(g=>g.status==='settled');
  if(!Array.isArray(leaders)||settled.some(g=>!isCents(g.player_count)||g.player_count! < 0))return null;
  const excluded=new Map<string,Set<string>>(),expected=new Map<string,number>();
  for(const g of settled){const ids=g.reporting_unused_player_ids===undefined?[]:g.reporting_unused_player_ids;if(!Array.isArray(ids)||ids.some(x=>!validId(x))||new Set(ids).size!==ids.length||(ids.length>0&&ids.length>=g.player_count!))return null;excluded.set(g.id,new Set(ids));expected.set(g.id,g.player_count!-ids.length)}
  const counts=new Map(settled.map(g=>[g.id,0])),seen=new Set<string>(),owners=new Set<string>();
  for(const l of leaders){
   if(!l||!validId(l.user_id)||owners.has(l.user_id)||l.identity_review_required||!Array.isArray(l.source_game_players)||!isCents(l.games_played)||l.games_played!==l.source_game_players.length||!isCents(l.total_net)||!isCents(l.games_won)||l.games_won<0||l.games_won>l.games_played)return null;
   owners.add(l.user_id);const ownerGames=new Set<string>();
   for(const r of l.source_game_players){
    if(!r||!validId(r.game_id)||!validId(r.user_id)||!counts.has(r.game_id)||ownerGames.has(r.game_id)||excluded.get(r.game_id)?.has(r.user_id))return null;
    const k=JSON.stringify([r.game_id,r.user_id]);if(seen.has(k))return null;seen.add(k);ownerGames.add(r.game_id);counts.set(r.game_id,counts.get(r.game_id)!+1);
   }
  }
  if(settled.some(g=>counts.get(g.id)! > expected.get(g.id)!))return null;
  return settled.filter(g=>expected.get(g.id)===0||counts.get(g.id)! < expected.get(g.id)!);
 }catch{return null}
}
function linkedSavedGames(leader:Leader|undefined,memberId:string,games:SavedGame[],roomId:string){
 const settled=verifyGames(games,roomId).filter(g=>g.status==='settled');
 if(!leader||leader.user_id!==memberId||leader.identity_review_required||!Array.isArray(leader.source_game_players))
  throw Error('Your linked history needs verification before personal performance can be shown.');
 const refs=new Map<string,Set<string>>();
 for(const ref of leader.source_game_players){
  if(!ref||!validId(ref.game_id)||!validId(ref.user_id))throw Error('Invalid linked game reference.');
  const ids=refs.get(ref.game_id)||new Set<string>();ids.add(ref.user_id);refs.set(ref.game_id,ids);
 }
 const linked=settled.filter(g=>refs.has(g.id)).sort((a,b)=>b.scheduled_at-a.scheduled_at);
 return {linked,refs};
}
export function personalGames(leader:Leader|undefined,memberId:string,games:SavedGame[],roomId:string,limit:number){
 if(![5,10,20].includes(limit))throw Error('Invalid history selection.');
 const {linked,refs}=linkedSavedGames(leader,memberId,games,roomId);
 const wanted=linked.slice(0,limit);
 return {wanted,refs,missing:Math.max(0,Math.min(refs.size,limit)-wanted.length)};
}
export type ProfilePeriod='30'|'90'|'all'|CalendarPeriod;
export function nativePeriodContains(epoch:number,period:ProfilePeriod,now=Date.now(),range?:DateRange){return period==='all'||(period==='30'||period==='90'?epoch*1000>=now-Number(period)*86400000:withinReportPeriod(epoch,period,now/1000,range));}
export function personalGamesForPeriod(leader:Leader|undefined,memberId:string,games:SavedGame[],roomId:string,period:ProfilePeriod,now=Date.now(),range?:DateRange){
 if(!Number.isSafeInteger(now)||now<0||(period!=='30'&&period!=='90'&&period!=='all'&&!reportWindow(period,now/1000,range)))throw Error('Invalid history selection.');
 const {linked,refs}=linkedSavedGames(leader,memberId,games,roomId);
 // Match the existing web period definition. An unavailable linked game
 // cannot safely be assumed to be outside a selected period.
 return {wanted:linked.filter(g=>nativePeriodContains(g.scheduled_at,period,now,range)),refs,missing:Math.max(0,refs.size-linked.length)};
}
export function personalResult(detail:SavedDetail,roomId:string,gameId:string,ids:Set<string>|undefined){
 const saved=verifyDetail(detail,roomId,gameId);
 const matches=saved.players.filter(p=>ids?.has(p.user_id));
 if(ids?.size!==1||matches.length!==1||!isCents(matches[0].net))throw Error('Player history link is ambiguous or result is missing.');
 return matches[0];
}
export function paymentAction(t:SavedTransfer,memberId:string,enabled:boolean):PaymentAction[]{
 if(!enabled||!isCents(t.amount)||t.amount<=0||t.from===t.to)return [];
 if(t.from===memberId&&(t.status==='owed'||t.status==='not_received'))return ['sent'];
 if(t.to===memberId&&t.status==='payer_claimed')return ['received','not_received'];
 return [];
}
export function paymentStatus(state:PaymentState){return paymentStateLabel(state);}
export function personalLedger(ledger:Ledger,roomId:string,memberId:string){
 if(!ledger||!Array.isArray(ledger.games)||!Array.isArray(ledger.transfers)||!validId(memberId))throw Error('Payment records could not be verified.');
 const games=verifyGames(ledger.games,roomId);
 if(games.some(g=>g.status!=='settled'))throw Error('Payment records include an unsettled game.');
 const byGame=new Map(games.map(g=>[g.id,g])),seen=new Set<string>();
 const items: {transfer:SavedTransfer;game:SavedGame;direction:'pay'|'receive';counterparty:string}[]=[];
 for(const t of ledger.transfers){
  const game=byGame.get(t?.game_id);
  if(!t||!game||!validId(t.id)||seen.has(t.id)||!validId(t.from)||!validId(t.to)||t.from===t.to||!isCents(t.amount)||t.amount<=0||
    typeof t.from_name!=='string'||typeof t.to_name!=='string'||!knownPaymentState(t.status))
   throw Error('Payment records are incomplete or contain duplicate entries.');
  seen.add(t.id);
  if(historyUnknown(game))throw Error('An imported result unexpectedly contains payment instructions.');
  if(t.from!==memberId&&t.to!==memberId)continue;
  const direction=paymentDirection(t,memberId);
  if(!direction)continue;
  items.push({transfer:t,game,direction,counterparty:direction==='pay'?t.to_name:t.from_name});
 }
 const p=paymentProjection(items.map(r=>r.transfer),memberId);
 if(!p)throw Error('Payment totals exceed the supported amount range.');
 return {items,payable:p.payable,receivable:p.receivable,awaiting:p.confirmation,confirmationPay:p.confirmationPay,confirmationReceive:p.confirmationReceive,unverified:p.unverifiedCount,disputed:p.disputed,disputedCount:p.disputedCount,confirmed:p.paid,open:p.open,historicalGames:games.filter(historyUnknown).length};
}

export function verifyPaymentUpdate(before:SavedTransfer,action:PaymentAction,memberId:string,
 response:{ok:boolean;status:PaymentState}|null,ledger:Ledger,roomId:string){
 const next=action==='sent'?'payer_claimed':action==='received'?'paid':'not_received';
 const data=personalLedger(ledger,roomId,memberId);
 const saved=data.items.find(r=>r.transfer.id===before.id)?.transfer;
 if(!paymentAction(before,memberId,true).includes(action)||
    (response!==null&&(response?.ok!==true||response.status!==next))||
    !saved||saved.game_id!==before.game_id||saved.from!==before.from||saved.to!==before.to||
    saved.amount!==before.amount||saved.status!==next||
    (next==='paid'?(!isCents(saved.paid_at)||saved.paid_at<=0):saved.paid_at!==null))
  throw Error('The saved payment record differs from your confirmation. Review the latest status before trying again.');
 return data;
}

export function verifiedManagerLedger(ledger:Ledger,roomId:string,memberId:string,room:{id:string;members:{id:string;role:string}[]}){
 if(!room||room.id!==roomId||!Array.isArray(room.members)||room.members.filter(m=>m.id===memberId&&['host','cohost'].includes(m.role)).length!==1)
  throw Error('Verified host or co-host access is required.');
 const checked=personalLedger(ledger,roomId,memberId);
 const games=new Map(ledger.games.map(g=>[g.id,g]));
 const items=ledger.transfers.map(transfer=>({transfer,game:games.get(transfer.game_id)!}));
 const p=paymentProjection(items.map(r=>r.transfer));
 if(!p)throw Error('Payment totals exceed the supported amount range.');
 return {items,historicalGames:checked.historicalGames,unverified:p.unverifiedCount,
  outstanding:p.open,awaitingPayment:p.due,awaitingReceipt:p.confirmation,confirmed:p.paid,disputed:p.disputed,disputedCount:p.disputedCount};
}


type ManagerPaymentRow=ReturnType<typeof verifiedManagerLedger>['items'][number];
type ManagerRoster=Parameters<typeof verifiedManagerLedger>[3];
export function canRecordManagerPaid(row:ManagerPaymentRow){
 const {game,transfer:t}=row;
 return game.status==='settled'&&!historyUnknown(game)&&t.game_id===game.id&&
  validId(t.id)&&validId(t.from)&&validId(t.to)&&t.from!==t.to&&isCents(t.amount)&&t.amount>0&&
  ['owed','payer_claimed','not_received'].includes(t.status);
}
function sameManagerPayment(a:ManagerPaymentRow,b:ManagerPaymentRow){
 const x=a.transfer,y=b.transfer;
 return a.game.id===b.game.id&&a.game.event_id===b.game.event_id&&a.game.results_token===b.game.results_token&&
  x.id===y.id&&x.game_id===y.game_id&&x.from===y.from&&x.to===y.to&&x.amount===y.amount;
}
/** Re-read the actual authorised room ledger before an existing host override.
 * A stale amount, participant, game, result token or status cannot be approved. */
export function managerPaidCandidate(expected:ManagerPaymentRow,ledger:Ledger,roomId:string,memberId:string,roster:ManagerRoster){
 const data=verifiedManagerLedger(ledger,roomId,memberId,roster);
 const current=data.items.find(r=>r.transfer.id===expected.transfer.id);
 if(!current||expected.game.event_id!==roomId||!canRecordManagerPaid(expected)||!canRecordManagerPaid(current)||
  !sameManagerPayment(expected,current)||expected.transfer.status!==current.transfer.status||
  expected.transfer.paid_at!==current.transfer.paid_at)
  throw Error('The saved payment changed. Review the latest record before confirming.');
 return current;
}
/** A successful or uncertain API response is never a synthetic paid record.
 * Verify the exact persisted transfer and actual receipt timestamp. */
export function verifyManagerPaid(before:ManagerPaymentRow,response:{ok:boolean;status:PaymentState}|null,ledger:Ledger,roomId:string,memberId:string,roster:ManagerRoster){
 const data=verifiedManagerLedger(ledger,roomId,memberId,roster);
 const after=data.items.find(r=>r.transfer.id===before.transfer.id);
 if(!canRecordManagerPaid(before)||!after||!sameManagerPayment(before,after)||after.transfer.status!=='paid'||
  !isCents(after.transfer.paid_at)||after.transfer.paid_at<=0||
  (response!==null&&(response?.ok!==true||response.status!=='paid')))
  throw Error('The saved payment does not match your confirmation. Refresh its current status before retrying.');
 return data;
}

/** Presentation-only classification, consistent with the web Games hub. */
export function gameNeedsReview(game:Pick<SavedGame,'status'|'scheduled_at'>,now=Math.floor(Date.now()/1000)){
 const day=86400;return game.status==='active'?game.scheduled_at<now-2*day:['scheduled','lobby'].includes(game.status)&&game.scheduled_at<now-day;
}
export function isCurrentGame(game:Pick<SavedGame,'status'|'scheduled_at'>,now=Math.floor(Date.now()/1000)){
 return ['scheduled','lobby','active'].includes(game.status)&&!gameNeedsReview(game,now);
}
export function upcomingGames(games:SavedGame[],now=Math.floor(Date.now()/1000)){return games.filter(g=>isCurrentGame(g,now)).sort((a,b)=>Number(b.status==='active')-Number(a.status==='active')||a.scheduled_at-b.scheduled_at);}
