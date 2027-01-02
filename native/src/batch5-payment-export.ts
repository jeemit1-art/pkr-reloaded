// Read-only CSV projection. Amounts are recorded obligations, not bank payments.
import type {Ledger,SavedGame} from './records';
import {verifyGames,personalLedger,verifiedManagerLedger,savedDate,isCents} from './records.ts';
import {nativePaymentRows,nativePaymentSummary,rowKey,type Row,type Filters,type PaymentSection} from './payment-workspace.ts';
import {paymentStateLabel} from './payment-state.ts';
export type ExportScope={roomId:string;viewer:string;scope:'mine'|'club';gameId:string;section:PaymentSection;filters:Filters};
type Roster=Parameters<typeof verifiedManagerLedger>[3];
const text=(value:unknown)=>{const s=String(value??'');return '"'+(/^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';};
const amount=(n:number)=>{if(!isCents(n)||n<=0)throw Error('Invalid saved transfer amount.');return Math.floor(n/100)+'.'+String(n%100).padStart(2,'0')};
const date=(n:unknown)=>isCents(n)&&n>0&&n<=253402300799?new Date(n*1000).toISOString():'';
export function paymentExportSignature(rows:readonly Row[]){
 const seen=new Set<string>();
 return JSON.stringify(rows.map(({game:g,transfer:t})=>{const key=rowKey({game:g,transfer:t});if(seen.has(key))throw Error('Duplicate saved transfer.');seen.add(key);return [g.id,g.event_id,g.scheduled_at,g.status,g.results_token,g.location,!!g.historical_import,g.payment_history??null,t.id,t.game_id,t.from,t.to,t.from_name,t.to_name,t.amount,t.status,t.paid_at??null,t.payment_revision??null]}));
}
function coverage(ledger:SavedGame[],all:SavedGame[]|null,scope:ExportScope){
 if(!all)return false;
 try{const listed=verifyGames(all,scope.roomId).filter(g=>g.status==='settled'&&(!scope.gameId||g.id===scope.gameId)),saved=ledger.filter(g=>!scope.gameId||g.id===scope.gameId),known=new Map(listed.map(g=>[g.id,g]));
 return (!scope.gameId||listed.length===1)&&listed.length===saved.length&&saved.every(g=>{const a=known.get(g.id);return !!a&&a.scheduled_at===g.scheduled_at&&!!a.historical_import===!!g.historical_import&&a.payment_history===g.payment_history&&!g.historical_import&&g.payment_history!=='unverified'})}catch{return false}
}
export function reviewPaymentExport(scope:ExportScope,expected:readonly Row[],ledger:Ledger,all:SavedGame[]|null,roster?:Roster){
 if(!scope.roomId||!scope.viewer||!['mine','club'].includes(scope.scope)||scope.scope==='mine'&&scope.section==='reconciliation')throw Error('Invalid export scope.');
 const checked=scope.scope==='club'?(roster?verifiedManagerLedger(ledger,scope.roomId,scope.viewer,roster):null):personalLedger(ledger,scope.roomId,scope.viewer);
 if(!checked)throw Error('Verified club manager access is required.');
 const summary=nativePaymentSummary(checked.items,ledger.games,scope.roomId,scope.gameId,scope.scope==='mine'?scope.viewer:undefined);
 if(!summary.projection||scope.gameId&&!summary.game)throw Error('Selected saved game is unavailable.');
 const rows=nativePaymentRows(summary.rows,scope.viewer,scope.scope,scope.section,scope.filters);
 if(!rows.length)throw Error('No matching saved records to export.');
 if(paymentExportSignature(rows)!==paymentExportSignature(expected))throw Error('Displayed payment records changed. Refresh and review the selection again.');
 const partial=summary.partial||!coverage(ledger.games,all,scope);
 const signature=JSON.stringify([scope.roomId,scope.viewer,scope.scope,scope.gameId,scope.section,scope.filters,partial,paymentExportSignature(rows)]);
 return {rows,partial,signature};
}
export function paymentExportCsv(scope:ExportScope,review:ReturnType<typeof reviewPaymentExport>,exportedAt:string){
 const filter=scope.filters;
 const selection=[scope.section,'status='+filter.status,'direction='+filter.direction,filter.from?'from='+filter.from:'',filter.to?'to='+filter.to:'',filter.search?'search='+filter.search:'',filter.playerId?'player='+filter.playerId:'',scope.gameId?'game='+scope.gameId:''].filter(Boolean).join(' · ');
 const meta=[['PKR saved payment records — AUD','Not bank payment evidence'],['Scope',scope.scope,'Exported at UTC',exportedAt],['Selection',selection],['Coverage',review.partial?'Incomplete or unverified history; missing values are not zero':'Saved ledger and listed game coverage matched; not independent bank evidence'],['Game ID','Scheduled Brisbane','Payer','Recipient','Amount AUD','Saved status','Recorded paid at UTC','Transfer ID','Personal direction']];
 const lines=review.rows.map(({game:g,transfer:t})=>[text(g.id),text(savedDate(g.scheduled_at)),text(t.from_name),text(t.to_name),amount(t.amount),text(paymentStateLabel(t.status)),text(date(t.paid_at)),text(t.id),text(scope.scope==='mine'?(t.from===scope.viewer?'Pay':'Receive'):'')].join(','));
 return '\uFEFF'+[...meta.map(r=>r.map(text).join(',')),...lines].join('\r\n')+'\r\n';
}
