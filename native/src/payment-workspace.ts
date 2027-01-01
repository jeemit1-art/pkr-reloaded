import type {SavedGame,SavedTransfer,PaymentState} from './records';
import {isOpenPayment,isDuePayment,paymentBucket,paymentProjection} from './payment-state.ts';
import {validPaymentFilter,paymentSectionIncludes} from './payment-filters.ts';
export type PaymentSection='outstanding'|'confirmations'|'history'|'reconciliation';
export type Filters={status:PaymentState|'all';direction:'all'|'pay'|'receive';search:string;from:string;to:string;playerId:string};
export type Row={game:SavedGame;transfer:SavedTransfer};
export const initialFilters=(section:PaymentSection):Filters=>({status:section==='history'?'paid':section==='confirmations'?'payer_claimed':'all',direction:'all',search:'',from:'',to:'',playerId:''});
export const rowKey=(r:Row)=>r.game.id+':'+r.transfer.id;
export const isOpen=(s:PaymentState)=>isOpenPayment(s);
function validDate(value:string){
 if(!value)return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function validDates(from:string,to:string){return validDate(from)&&validDate(to)&&(!from||!to||from<=to);}
export function paymentDay(timestamp:number){
 const parts=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Australia/Brisbane'}).formatToParts(new Date(timestamp*1000));
 return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value||'').join('-');
}
export function nativePaymentRows<T extends Row>(rows:T[],id:string,scope:'mine'|'club',section:PaymentSection,f:Filters):T[]{
 if(!validDates(f.from,f.to)||scope==='mine'&&(!id||section==='reconciliation'))return [];
 return rows.filter(({game:g,transfer:t})=>{
  if(scope==='mine'&&t.from!==id&&t.to!==id)return false;
  if(!paymentSectionIncludes(section,t.status))return false;
  const status=validPaymentFilter(section,f.status);
  if(status!=='all'&&t.status!==status)return false;
  if(scope==='mine'&&(section==='outstanding'||section==='confirmations')&&(f.direction==='pay'&&t.from!==id||f.direction==='receive'&&t.to!==id))return false;
  if(section==='reconciliation'&&f.playerId&&t.from!==f.playerId&&t.to!==f.playerId)return false;
  const name=scope==='club'?t.from_name+' '+t.to_name:t.from===id?t.to_name:t.from_name;
  if(f.search.trim()&&!name.toLocaleLowerCase('en-AU').includes(f.search.trim().toLocaleLowerCase('en-AU')))return false;
  const day=paymentDay(g.scheduled_at);return (!f.from||day>=f.from)&&(!f.to||day<=f.to);
 }).sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at||rowKey(a).localeCompare(rowKey(b)));
}
export function nativePlayerBalances(rows:Row[]){
 const map=new Map<string,{id:string;name:string;payable:number;receivable:number;awaiting:number;count:number}>();
 const get=(id:string,name:string)=>{const p=map.get(id)||{id,name,payable:0,receivable:0,awaiting:0,count:0};map.set(id,p);return p;};
 for(const {transfer:t} of rows){if(!isOpen(t.status))continue;const payer=get(t.from,t.from_name),recipient=get(t.to,t.to_name);if(isDuePayment(t.status)){payer.payable+=t.amount;recipient.receivable+=t.amount;}else{payer.awaiting+=t.amount;recipient.awaiting+=t.amount;}payer.count++;recipient.count++;}
 return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
export function eligibleCorrection({game:g,transfer:t}:Row){return g.status==='settled'&&!g.historical_import&&g.payment_history!=='unverified'&&t.game_id===g.id&&!!t.id&&t.status!=='legacy'&&t.from!==t.to&&Number.isSafeInteger(t.amount)&&t.amount>0;}
export function samePayment(a:Row,b:Row,status:PaymentState=a.transfer.status){return a.game.id===b.game.id&&a.game.event_id===b.game.event_id&&a.game.results_token===b.game.results_token&&b.game.status==='settled'&&a.transfer.id===b.transfer.id&&a.transfer.from===b.transfer.from&&a.transfer.to===b.transfer.to&&a.transfer.amount===b.transfer.amount&&b.transfer.status===status;}
export function directedPaymentPhone(input:string|undefined){
 const original=(input||'').trim(),digits=original.replace(/\D/g,'');
 if(/^04\d{8}$/.test(digits))return '61'+digits.slice(1);
 if(/^614\d{8}$/.test(digits))return digits;
 if(original.startsWith('+')&&/^\d{9,15}$/.test(digits)&&!digits.startsWith('0'))return digits;
 return '';
}

/** Presentation over a previously verified ledger. The game list is needed
 * even for a zero-transfer game; missing/unverified is never treated as zero. */
export function nativePaymentSummary<T extends Row>(rows:readonly T[],games:readonly SavedGame[],roomId:string,gameId:string,memberId?:string){
 const authorised=!!roomId&&games.every(g=>!!g.id&&g.event_id===roomId&&g.status==='settled')&&new Set(games.map(g=>g.id)).size===games.length;
 const indexed=new Map(games.map(g=>[g.id,g]));
 const valid=authorised&&rows.every(r=>r.game.event_id===roomId&&r.transfer.game_id===r.game.id&&indexed.has(r.game.id));
 const game=valid&&gameId?indexed.get(gameId):undefined;
 const scopedGames=valid?games.filter(g=>!gameId||g.id===gameId):[];
 const scopedRows=valid&&(!gameId||game)?rows.filter(r=>(!gameId||r.game.id===gameId)&&(memberId===undefined||r.transfer.from===memberId||r.transfer.to===memberId)):[];
 const projection=valid&&(!gameId||game)?paymentProjection(scopedRows.map(r=>r.transfer),memberId):null;
 const partial=!projection||scopedGames.some(g=>g.historical_import===true||g.payment_history==='unverified')||projection.unverifiedCount>0;
 return {game,games:scopedGames,rows:scopedRows,projection,partial};
}

/** Compare saved-game coverage from all three existing authorised sources.
 * A selected known game can be complete while other historical games are not.
 * Unknown, duplicate, mismatched or historical selected games never mean zero. */
export function nativePaymentCoverage(all:readonly SavedGame[],history:readonly SavedGame[],ledger:readonly SavedGame[],roomId:string,gameId=''){
 const sourceValid=(games:readonly SavedGame[])=>!!roomId&&games.every(g=>!!g.id&&g.event_id===roomId&&g.status==='settled'&&Number.isSafeInteger(g.scheduled_at))&&new Set(games.map(g=>g.id)).size===games.length;
 if(![all,history,ledger].every(sourceValid))return false;
 const selected=all.filter(g=>!gameId||g.id===gameId);
 if(gameId&&selected.length!==1)return false;
 const same=(games:readonly SavedGame[])=>{
  const subset=games.filter(g=>!gameId||g.id===gameId);
  return subset.length===selected.length&&subset.every(g=>selected.some(a=>a.id===g.id&&a.scheduled_at===g.scheduled_at)&&!g.historical_import&&g.payment_history!=='unverified');
 };
 return selected.every(g=>!g.historical_import&&g.payment_history!=='unverified')&&same(history)&&same(ledger);
}

/** Exact authorised player transfer selection: never substitute another game or a matching name/amount. */
export function exactProfileTransfer(rows:readonly Row[],roomId:string,gameId:string,transferId:string,playerId:string):SavedTransfer|null{
 if(!roomId||!gameId||!transferId||!playerId)return null;
 const found=rows.filter(r=>r.transfer.id===transferId);
 if(found.length!==1)return null;
 const {game,transfer}=found[0];
 return game.id===gameId&&game.event_id===roomId&&game.status==='settled'&&!game.historical_import&&game.payment_history!=='unverified'&&transfer.game_id===gameId&&(transfer.from===playerId||transfer.to===playerId)?transfer:null;
}
