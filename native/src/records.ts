// Pure projections of canonical saved records. No name matching, no inferred
// transfer directions, no fabricated payment evidence and no network writes.
export type SavedGame={
 id:string;event_id:string;scheduled_at:number;location:string|null;seats:number;
 status:string;results_token:string|null;historical_import?:boolean;
 payment_history?:'unverified';format?:string;
};
export type SavedPlayer={
 game_id:string;user_id:string;display_name:string;seat_number:number|null;
 buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;
 settled_at?:number|null;
};
export type PaymentState='owed'|'payer_claimed'|'paid'|'not_received'|'legacy';
export type SavedTransfer={
 id:string;game_id:string;from:string;to:string;from_name:string;to_name:string;
 amount:number;status:PaymentState;paid_at?:number|null;
};
export type Ledger={games:SavedGame[];transfers:SavedTransfer[]};
export type Leader={
 user_id:string;display_name:string;games_played:number;games_won:number;
 total_net:number;biggest_win:number;biggest_loss:number;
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
export type ProfilePeriod='30'|'90'|'all';
export function personalGamesForPeriod(leader:Leader|undefined,memberId:string,games:SavedGame[],roomId:string,period:ProfilePeriod,now=Date.now()){
 if(!['30','90','all'].includes(period)||!Number.isSafeInteger(now)||now<0)throw Error('Invalid history selection.');
 const {linked,refs}=linkedSavedGames(leader,memberId,games,roomId);
 // Match the existing web period definition. An unavailable linked game
 // cannot safely be assumed to be outside a selected period.
 return {wanted:period==='all'?linked:linked.filter(g=>g.scheduled_at*1000>=now-Number(period)*86400000),refs,missing:Math.max(0,refs.size-linked.length)};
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
export function paymentStatus(state:PaymentState){
 return ({owed:'Outstanding',payer_claimed:'Sent — awaiting receipt',paid:'Recorded received',not_received:'Not received',legacy:'Historical — unverified'} as const)[state]||'Unverified status';
}
export function personalLedger(ledger:Ledger,roomId:string,memberId:string){
 if(!ledger||!Array.isArray(ledger.games)||!Array.isArray(ledger.transfers)||!validId(memberId))throw Error('Payment records could not be verified.');
 const games=verifyGames(ledger.games,roomId);
 if(games.some(g=>g.status!=='settled'))throw Error('Payment records include an unsettled game.');
 const byGame=new Map(games.map(g=>[g.id,g])),seen=new Set<string>();
 const items: {transfer:SavedTransfer;game:SavedGame;direction:'pay'|'receive';counterparty:string}[]=[];
 let payable=0,receivable=0,awaiting=0,unverified=0;
 for(const t of ledger.transfers){
  const game=byGame.get(t?.game_id);
  if(!t||!game||!validId(t.id)||seen.has(t.id)||!validId(t.from)||!validId(t.to)||t.from===t.to||!isCents(t.amount)||t.amount<=0||
    typeof t.from_name!=='string'||typeof t.to_name!=='string'||!['owed','payer_claimed','paid','not_received','legacy'].includes(t.status))
   throw Error('Payment records are incomplete or contain duplicate entries.');
  seen.add(t.id);
  if(historyUnknown(game))throw Error('An imported result unexpectedly contains payment instructions.');
  if(t.from!==memberId&&t.to!==memberId)continue;
  const direction=t.from===memberId?'pay':'receive';
  items.push({transfer:t,game,direction,counterparty:direction==='pay'?t.to_name:t.from_name});
  if(t.status==='legacy')unverified++;
  else if(t.status==='payer_claimed')awaiting+=t.amount;
  else if(t.status==='owed'||t.status==='not_received'){
   if(direction==='pay')payable+=t.amount;else receivable+=t.amount;
  }
 }
 if(![payable,receivable,awaiting].every(isCents))throw Error('Payment totals exceed the supported amount range.');
 return {items,payable,receivable,awaiting,unverified,historicalGames:games.filter(historyUnknown).length};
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
 const sum=(statuses:PaymentState[])=>{const n=items.filter(r=>statuses.includes(r.transfer.status)).reduce((total,r)=>total+r.transfer.amount,0);if(!isCents(n))throw Error('Payment totals exceed the supported amount range.');return n;};
 return {items,historicalGames:checked.historicalGames,unverified:items.filter(r=>r.transfer.status==='legacy').length,
  outstanding:sum(['owed','not_received','payer_claimed']),awaitingPayment:sum(['owed','not_received']),awaitingReceipt:sum(['payer_claimed']),confirmed:sum(['paid']),disputed:sum(['not_received'])};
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


// Native account-wide read-only projection. Never combine other members' money
// or conceal missing historical evidence behind a zero balance.
type PersonalClubMembership={id:string;name:string;role?:string;status?:string};
export type PersonalClubBalance={payable:number;receivable:number;awaiting:number};
export function verifiedPersonalClubs(rooms:PersonalClubMembership[]){
 if(!Array.isArray(rooms)||rooms.some(r=>!r||!validId(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>200)||new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Club memberships could not be verified.');
 return rooms.filter(r=>r.status==='active'&&['host','cohost','member'].includes(r.role||''));
}
export function verifiedPersonalClubBalance(roomId:string,memberId:string,games:SavedGame[],ledger:Ledger,leaders:Leader[]):PersonalClubBalance{
 const settled=verifyGames(games,roomId).filter(g=>g.status==='settled');
 const p=personalLedger(ledger,roomId,memberId);
 if(ledger.games.length!==settled.length||settled.some(g=>!ledger.games.some(l=>l.id===g.id&&l.scheduled_at===g.scheduled_at)))throw Error('Saved game and payment lists do not reconcile.');
 if(settled.some(historyUnknown)||p.historicalGames||p.unverified)throw Error('Historical payment evidence is incomplete.');
 if(!Array.isArray(leaders)||leaders.some(l=>!l||!validId(l.user_id)))throw Error('Linked player records could not be verified.');
 const own=leaders.filter(l=>l.user_id===memberId);
 if(own.length>1||own.some(l=>l.identity_review_required||l.source_game_players?.some(ref=>ref.user_id!==memberId))||(!own.length&&p.items.length))throw Error('Linked player identity requires review.');
 return {payable:p.payable,receivable:p.receivable,awaiting:p.awaiting};
}
export function consolidatedPersonalClubBalance(rows:readonly (PersonalClubBalance|null)[]):PersonalClubBalance|null{
 if(!rows.length||rows.some(r=>!r))return null;
 let payable=0,receivable=0,awaiting=0;
 for(const row of rows){
  if(!row||![row.payable,row.receivable,row.awaiting].every(v=>isCents(v)&&v>=0))return null;
  payable+=row.payable;receivable+=row.receivable;awaiting+=row.awaiting;
  if(![payable,receivable,awaiting].every(isCents))return null;
 }
 return {payable,receivable,awaiting};
}
