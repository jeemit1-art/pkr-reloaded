// Read-only reconciliation of persisted results and original obligations.
// Identical web/native implementation. Never use today's club buy-in rate,
// recalculate transfer instructions, infer payment receipt, or modify a game.
type Obj=Record<string,unknown>;
export type ReconciliationIssue={kind:'missing'|'legacy'|'mismatch';code:string;message:string;playerId?:string;transferId?:string;differenceCents?:number};
export type SavedReconciliation={gameId:string;state:'verified'|'incomplete'|'review';buyins:number|null;cashouts:number|null;net:number|null;transferTotal:number|null;variance:number|null;savedVariance:number|null;excludedUnusedSeats:string[];issues:ReconciliationIssue[]};
const obj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=256;
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const nonnegative=(v:unknown):v is number=>cents(v)&&v>=0;
const statuses=new Set(['owed','payer_claimed','not_received','paid','legacy']);
const safeSum=(a:number,b:number)=>{const n=a+b;if(!cents(n))throw Error('Unsafe integer-cent arithmetic');return n};
function sameId(primary:unknown,alternate:unknown):string|null{
 if(id(primary)&&id(alternate)&&primary!==alternate)return null;
 return id(primary)?primary:id(alternate)?alternate:null;
}
function normalisedTransfer(t:unknown,gameId:string){
 if(!obj(t)||!id(t.id)||t.game_id!==undefined&&t.game_id!==gameId)return null;
 const from=sameId(t.from,t.from_user),to=sameId(t.to,t.to_user);
 if(!from||!to||from===to||!nonnegative(t.amount)||t.amount===0||typeof t.status!=='string'||!statuses.has(t.status))return null;
 if(t.status==='paid'?(!cents(t.paid_at)||t.paid_at<=0):t.status!=='legacy'&&t.paid_at!=null)return null;
 return {id:t.id,from,to,amount:t.amount,status:t.status,paid_at:t.paid_at??null};
}
// A ledger is an independently read snapshot. Match each immutable obligation
// and its current recorded status, including timestamps; order is irrelevant.
function compareTransfers(detail:unknown[],ledger:unknown[],gameId:string){
 const read=(rows:unknown[])=>{const map=new Map<string,ReturnType<typeof normalisedTransfer>>();for(const raw of rows){const t=normalisedTransfer(raw,gameId);if(!t||map.has(t.id))return null;map.set(t.id,t)}return map};
 const a=read(detail),b=read(ledger);
 return !!a&&!!b&&a.size===b.size&&[...a].every(([key,t])=>JSON.stringify(t)===JSON.stringify(b.get(key)));
}
export function reconcileSavedGame(raw:unknown,roomId:string,gameId:string,ledger?:unknown):SavedReconciliation{
 const issues:ReconciliationIssue[]=[];
 const report:SavedReconciliation={gameId,state:'incomplete',buyins:null,cashouts:null,net:null,transferTotal:null,variance:null,savedVariance:null,excludedUnusedSeats:[],issues};
 const add=(kind:ReconciliationIssue['kind'],code:string,message:string,detail:Partial<ReconciliationIssue>={})=>issues.push({kind,code,message,...detail});
 if(!id(roomId)||!id(gameId)||!obj(raw)||raw.id!==gameId||raw.event_id!==roomId||raw.status!=='settled'){
  add('missing','game_scope','The exact saved game could not be verified.');return report;
 }
 if(raw.historical_import===true||raw.payment_history==='unverified')add('legacy','historical','Imported historical results have no verified payment evidence.');
 report.savedVariance=cents(raw.variance)?raw.variance:null;
 if(report.savedVariance===null)add('missing','variance_missing','Saved settlement variance is not recorded.');
 else if(report.savedVariance!==0)add('mismatch','saved_variance','The saved settlement has a non-zero variance.',{differenceCents:report.savedVariance});
 if(!Array.isArray(raw.players)||!raw.players.length)add('missing','players_missing','Original saved player results are missing.');
 if(!Array.isArray(raw.transfers))add('missing','transfers_missing','Original saved transfers are missing.');
 if(ledger!==undefined&&!Array.isArray(ledger))add('missing','ledger_missing','The saved club ledger could not be checked.');
 const positions=new Map<string,number>(),obligations=new Map<string,number>(),seen=new Set<string>(),unused=new Set<string>();
 let buyins=0,cashouts=0,net=0,transferTotal=0,playersComplete=Array.isArray(raw.players)&&raw.players.length>0,transfersComplete=Array.isArray(raw.transfers);
 if(Array.isArray(raw.reporting_unused_player_ids)){
  for(const value of raw.reporting_unused_player_ids){if(!id(value)||unused.has(value)){add('missing','unused_evidence','Invalid unused-seat evidence.');playersComplete=false;}else unused.add(value);}
 }
 try{
  if(Array.isArray(raw.players))for(const p of raw.players){
   if(!obj(p)||p.game_id!==gameId||!id(p.user_id)||seen.has(p.user_id)){add('missing','player_identity','Missing or duplicate saved player identity.');playersComplete=false;continue;}
   const pid=p.user_id;seen.add(pid);
   if(unused.has(pid)){
    // Only a server-verified, strictly empty seat may be excluded. The
    // reporting field is not itself permission to ignore a real result.
    if(p.buy_ins===0&&p.buy_in_total===0&&p.cashout===null&&p.net===null&&p.settled_at===null){report.excludedUnusedSeats.push(pid);continue;}
    add('mismatch','unused_not_empty','An identified unused seat contains financial data.',{playerId:pid});playersComplete=false;continue;
   }
   if(!nonnegative(p.buy_ins)||!nonnegative(p.buy_in_total)||p.buy_ins>0&&p.buy_in_total===0||!nonnegative(p.cashout)||!cents(p.net)){
    add('missing','player_amounts','Original buy-ins, cash-out or signed result are missing or invalid; no current-rate estimate is used.',{playerId:pid});playersComplete=false;continue;
   }
   buyins=safeSum(buyins,p.buy_in_total);cashouts=safeSum(cashouts,p.cashout);net=safeSum(net,p.net);
   positions.set(pid,p.net);obligations.set(pid,0);
   const delta=safeSum(safeSum(p.cashout,-p.buy_in_total),-p.net);
   if(delta!==0)add('mismatch','player_net','Cash-out less saved buy-ins differs from the saved signed result.',{playerId:pid,differenceCents:delta});
  }
  if([...unused].some(pid=>!seen.has(pid))||!positions.size){add('missing','roster_coverage','The saved result roster is incomplete.');playersComplete=false;}
  const transferIds=new Set<string>();
  if(Array.isArray(raw.transfers))for(const item of raw.transfers){
   const t=normalisedTransfer(item,gameId);
   if(!t||transferIds.has(t.id)){add('missing','transfer_identity','Missing, invalid or duplicate original transfer.');transfersComplete=false;continue;}
   transferIds.add(t.id);transferTotal=safeSum(transferTotal,t.amount);
   if(t.status==='legacy')add('legacy','legacy_transfer','Original payment status requires historical evidence.',{transferId:t.id});
   if(!positions.has(t.from)||!positions.has(t.to)){
    if(playersComplete)add('mismatch','transfer_player','Transfer refers to a player outside the saved result roster.',{transferId:t.id});
    transfersComplete=false;continue;
   }
   obligations.set(t.from,safeSum(obligations.get(t.from)!,-t.amount));obligations.set(t.to,safeSum(obligations.get(t.to)!,t.amount));
  }
  if(playersComplete){
   report.buyins=buyins;report.cashouts=cashouts;report.net=net;report.variance=safeSum(cashouts,-buyins);
   if(report.variance!==0)add('mismatch','cash_variance','Saved buy-ins and cash-outs do not balance.',{differenceCents:report.variance});
   if(net!==0)add('mismatch','net_variance','Saved signed results do not sum to zero.',{differenceCents:net});
   if(report.savedVariance!==null&&report.savedVariance!==report.variance)add('mismatch','variance_difference','Saved game variance differs from original recorded amounts.',{differenceCents:safeSum(report.variance,-report.savedVariance)});
   if(transfersComplete)for(const [pid,expected] of positions){const delta=safeSum(obligations.get(pid)??0,-expected);if(delta!==0)add('mismatch','transfer_net','Original incoming less outgoing transfers differ from saved signed result.',{playerId:pid,differenceCents:delta});}
  }
  if(transfersComplete&&playersComplete)report.transferTotal=transferTotal;
  if(Array.isArray(raw.transfers)&&Array.isArray(ledger)&&!compareTransfers(raw.transfers,ledger,gameId))add('missing','ledger_difference','Saved game transfers and the club ledger differ; recheck both snapshots.');
 }catch{add('missing','unsafe_amount','Amounts exceed safe integer-cent precision.');report.buyins=report.cashouts=report.net=report.variance=report.transferTotal=null;}
 if(issues.some(i=>i.kind==='missing'||i.kind==='legacy'))report.state='incomplete';else if(issues.length)report.state='review';else report.state='verified';
 return report;
}
