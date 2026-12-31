// Non-game planning and personal reporting only. All currency is integer cents.
import type {ClubExpenseList,Game,RoomLedgerData,Event} from '@domain/api';
import {knownPaymentState,paymentProjection} from '@domain/payment-state';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(v);
const int=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const text=(v:unknown,min=1,max=240):v is string=>typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!/[<>\x00-\x1f]/.test(v);
export const categories=['food','venue','supplies','other'] as const;
export type Category=typeof categories[number];
export function activeClubs(rs:Event[]){
 if(!Array.isArray(rs)||rs.some(r=>!r||!id(r.id)||!text(r.name,1,200))||new Set(rs.map(r=>r.id)).size!==rs.length)throw Error('Club membership records are invalid.');
 return rs.filter(r=>r.status!=='ended'&&['host','cohost','member'].includes(r.role||''));
}
export function checkedGames(rows:Game[],room:string){
 if(!Array.isArray(rows)||rows.length>5000||new Set(rows.map(g=>g?.id)).size!==rows.length||rows.some(g=>!g||!id(g.id)||g.event_id!==room||!int(g.scheduled_at,1)||!['scheduled','lobby','active','settled','cancelled'].includes(g.status)||g.location!=null&&!text(g.location,0,160)))throw Error('Saved game records could not be verified.');
 return rows;
}
export function personalLedger(room:string,account:string,history:Game[],all:Game[],saved:RoomLedgerData){
 const expected=checkedGames(all,room).filter(g=>g.status==='settled'),old=checkedGames(history,room);
 if(old.some(g=>g.status!=='settled')||expected.length!==old.length||expected.some(g=>!old.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at)))throw Error('Saved game lists do not reconcile.');
 if(!saved||!Array.isArray(saved.transfers))throw Error('Saved ledger unavailable.');
 const games=checkedGames(saved.games,room);
 if(games.length!==old.length||games.some(g=>g.status!=='settled'||!old.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at)))throw Error('Saved ledger omitted or changed a game.');
 let incomplete=[...games,...old,...expected].some(g=>g.historical_import||g.payment_history==='unverified');
 const seen=new Set<string>();
 for(const t of saved.transfers){
  if(!t||!id(t.id)||!games.some(g=>g.id===t.game_id)||!id(t.from)||!id(t.to)||t.from===t.to||!int(t.amount,1)||!knownPaymentState(t.status))throw Error('Invalid saved transfer.');
  const key=t.id;if(seen.has(key))throw Error('Duplicate saved transfer.');seen.add(key);
  if((t.from===account||t.to===account)&&t.status==='legacy')incomplete=true;
 }
 const totals=paymentProjection(saved.transfers,account);
 if(!totals)throw Error('Invalid recorded totals.');
 return incomplete?null:{owed:totals.payable,due:totals.receivable,awaiting:totals.confirmation,confirmationPay:totals.confirmationPay,confirmationReceive:totals.confirmationReceive,disputed:totals.disputed,disputedCount:totals.disputedCount};
}
export function expenseAmount(raw:string){
 if(!/^\d{1,5}(\.\d{1,2})?$/.test(raw.trim()))throw Error('Enter a valid AUD amount.');
 const [a,b='']=raw.trim().split('.'),c=Number(a)*100+Number(b.padEnd(2,'0'));
 if(!int(c,1,5000000))throw Error('Amount must be between $0.01 and $50,000.');
 return c;
}
export function expenseShares(amount:number,ids:string[]){
 if(!int(amount,1,5000000)||ids.length<2||ids.length>15||ids.some(x=>!id(x))||new Set(ids).size!==ids.length)throw Error('Select 2–15 different approved members.');
 const order=[...ids].sort((a,b)=>a.localeCompare(b,'en')),base=Math.floor(amount/order.length),rem=amount%order.length;
 return order.map((user_id,i)=>({user_id,share_cents:base+(i<rem?1:0)}));
}
export function checkedExpenses(value:ClubExpenseList,room:string){
 if(!value||!Array.isArray(value.members)||!Array.isArray(value.expenses)||value.expenses.length>100||value.members.some(m=>!m||!id(m.user_id)||!text(m.display_name,1,200))||new Set(value.members.map(m=>m.user_id)).size!==value.members.length||new Set(value.expenses.map(e=>e?.id)).size!==value.expenses.length)throw Error('Shared expense records unavailable.');
 for(const e of value.expenses){
  if(!e||!id(e.id)||e.event_id!==room||!categories.includes(e.category as Category)||!text(e.title,3,100)||e.notes!==null&&!text(e.notes,3,240)||!id(e.paid_by_user_id)||!id(e.created_by)||!(e.game_id===null||id(e.game_id))||!int(e.created_at,1)||!['proposed','cancelled'].includes(e.status)||!Array.isArray(e.shares))throw Error('Unverified shared expense.');
  const expected=expenseShares(e.amount_cents,e.shares.map(x=>x.user_id));
  if(e.shares.some(x=>!['proposed','accepted','declined'].includes(x.status)||!(x.responded_at===null||int(x.responded_at,1))||!expected.some(p=>p.user_id===x.user_id&&p.share_cents===x.share_cents)))throw Error('Shared expense cents do not reconcile.');
 }
 return value;
}
export const labelDate=(n:number)=>new Date(n*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'medium',timeStyle:'short'});
