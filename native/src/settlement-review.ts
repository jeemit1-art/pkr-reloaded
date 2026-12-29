import type {LiveDetail} from './host-records';

type Row = {
 user_id:string; display_name:string; buy_ins:number; buy_in_total:number;
 cashout:number|null; place?:number;
};
type Receipt = {game_id:string;settlement_id:string;variance:number;review_id?:string;results_token:string;settled_at:number;results:(Row & {net:number})[];transfers:unknown[]};
function requireMatch(ok:unknown): asserts ok {
 if(!ok) throw Error('The saved settlement does not match the review. Check completed games before making any further changes.');
}
const validId=(id:unknown):id is string=>typeof id==='string'&&id.trim().length>0;

// Compare obligations independently of payment status. A player may already
// have acknowledged a payment on another device between these two reads.
function obligations(rows:Row[], transfers:unknown[]|undefined, gameId?:string){
 requireMatch(Array.isArray(transfers));
 const balance=new Map(rows.map(p=>[p.user_id,p.cashout!-p.buy_in_total]));
 const names=new Map(rows.map(p=>[p.user_id,p.display_name]));
 const seen=new Set<string>();
 const edges=transfers.map(value=>{
  requireMatch(value&&typeof value==='object');
  const t=value as Record<string,unknown>;
  if(gameId){
   requireMatch(t.game_id===gameId&&validId(t.id)&&!seen.has(t.id));
   seen.add(t.id);
  }
  const from=gameId?t.from_user:t.from,to=gameId?t.to_user:t.to,amount=t.amount;
  requireMatch(validId(from)&&validId(to)&&typeof amount==='number'&&Number.isSafeInteger(amount)&&amount>0);
  const debt=balance.get(from),credit=balance.get(to);
  requireMatch(debt!==undefined&&credit!==undefined&&debt<=-amount&&credit>=amount);
  requireMatch(names.get(from)===t.from_name&&names.get(to)===t.to_name);
  balance.set(from,debt+amount);balance.set(to,credit-amount);
  return JSON.stringify([from,to,amount]);
 });
 requireMatch([...balance.values()].every(n=>n===0));
 return JSON.stringify(edges.sort());
}

// read() returns a fresh verifyLive result scoped to the selected room and game.
// Only the read may follow a lost response. Never replay the write automatically.
export async function finaliseReviewed(rows:Row[],write:()=>Promise<Receipt>,read:()=>Promise<LiveDetail>,reviewId?:string){
 const participants=rows.filter(p=>p.buy_ins>0);
 requireMatch(participants.length>=2&&participants.every(p=>p.cashout!==null));
 let receipt:Receipt|undefined;
 try{receipt=await write();requireMatch(receipt)}catch(error){
  if(!(error instanceof UnconfirmedWrite))throw error;
 }
 let game:LiveDetail;
 try{game=await read()}catch{throw Error('Could not check whether the results were saved. Check completed games before retrying.')}
 requireMatch(game.status==='settled'&&!game.historical_import&&validId(game.results_token));
 requireMatch(game.players.filter(p=>p.buy_ins>0).length===participants.length);
 requireMatch(game.players.every(p=>p.buy_ins>0||(p.buy_in_total===0&&p.cashout===null&&p.net===null)));
 const edges=obligations(participants,game.transfers,game.id);
 if(receipt){
  requireMatch(receipt.game_id===game.id&&validId(receipt.settlement_id)&&receipt.variance===0&&receipt.review_id===reviewId);
  requireMatch(receipt.results_token===game.results_token&&Array.isArray(receipt.results)&&receipt.results.length===participants.length);
  requireMatch(obligations(participants,receipt.transfers)===edges);
 }
 for(const p of participants){
  const saved=game.players.find(x=>x.user_id===p.user_id);
  const matches=(x?:Omit<Row,"buy_in_total">&{buy_in_total?:number|null;net?:number|null})=>x&&x.display_name===p.display_name&&x.buy_ins===p.buy_ins&&
   x.buy_in_total===p.buy_in_total&&x.cashout===p.cashout&&x.net===p.cashout!-p.buy_in_total;
  requireMatch(saved&&matches(saved)&&Number.isSafeInteger(saved.settled_at)&&saved.settled_at!>0);
  if(receipt){
   const result=receipt.results.find(x=>x.user_id===p.user_id);
   requireMatch(matches(result)&&result?.place===p.place&&receipt.settled_at===saved.settled_at);
  }
 }
}
export class UnconfirmedWrite extends Error {}
export type {Receipt};
