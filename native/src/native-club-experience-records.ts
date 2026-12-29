// Non-game planning and personal reporting only. All currency is integer cents.
import type {Room as Event,RoomDetail,Player} from './api';
import type {SavedGame as Game,Ledger as RoomLedgerData,Leader,SavedDetail} from './records.ts';
import {personalLedger as verifyLedger,personalGamesForPeriod,personalResult} from './records.ts';
export type ExpenseShare={user_id:string;share_cents:number;status:'proposed'|'accepted'|'declined';responded_at:number|null};
export type ClubSharedExpense={id:string;event_id:string;game_id:string|null;category:Category;title:string;notes:string|null;amount_cents:number;paid_by_user_id:string;created_by:string;status:'proposed'|'cancelled';created_at:number;shares:ExpenseShare[]};
export type ClubExpenseList={expenses:ClubSharedExpense[];members:{user_id:string;display_name:string}[];note:string};
export type ExpenseProposal={title:string;category:Category;amount_cents:number;paid_by_user_id:string;member_ids:string[];notes?:string};
export function verifyClubAccess(room:RoomDetail,me:Pick<Player,'id'>,roomId:string,accountId:string,manager=false){
 if(!room||me?.id!==accountId||room.id!==roomId||room.status==='ended'||!Array.isArray(room.members)||room.members.some(m=>!m||!id(m.id)||!text(m.name,1,200)||!['host','cohost','member'].includes(m.role))||new Set(room.members.map(m=>m.id)).size!==room.members.length)throw Error('Club membership could not be verified.');
 const self=room.members.find(m=>m.id===accountId);
 if(!self||!['host','cohost','member'].includes(self.role)||manager&&!['host','cohost'].includes(self.role))throw Error('Approved club access required.');
 return self.role;
}
export type PersonalRow={gameId:string;date:string;net:number;buyin:number|null;cashout:number|null;historical:boolean};
export function linkedPlan(roomId:string,accountId:string,games:Game[],leaders:Leader[]){
 const all=checkedGames(games,roomId),matches=leaders.filter(l=>l.user_id===accountId);
 if(matches.length!==1)throw Error('Linked saved results require verification.');
 const leader=matches[0],selection=personalGamesForPeriod(leader,accountId,all,roomId,'all');
 if(selection.missing||selection.wanted.length!==leader.games_played||selection.wanted.length>500)throw Error('Linked saved sessions are incomplete or exceed the personal summary limit.');
 return {leader,...selection};
}
export function personalRows(roomId:string,accountId:string,games:Game[],leaders:Leader[],details:SavedDetail[]){
 const plan=linkedPlan(roomId,accountId,games,leaders),seen=new Set<string>();
 if(details.length!==plan.wanted.length)throw Error('Linked saved details are incomplete.');
 const rows=plan.wanted.map(g=>{
  const detail=details.find(d=>d.id===g.id);
  if(!detail||seen.has(detail.id)||detail.scheduled_at!==g.scheduled_at)throw Error('Saved session changed.');
  seen.add(detail.id);const p=personalResult(detail,roomId,g.id,plan.refs.get(g.id));
  if(!Number.isSafeInteger(p.net))throw Error('Saved result missing.');
  if(p.buy_in_total!=null&&p.cashout!=null&&p.cashout-p.buy_in_total!==p.net)throw Error('Saved player amounts do not reconcile.');
  return {gameId:g.id,date:new Date(g.scheduled_at*1000+36000000).toISOString().slice(0,10),net:p.net!,buyin:p.buy_in_total??null,cashout:p.cashout??null,historical:!!g.historical_import};
 });
 const total=rows.reduce((n,r)=>n+r.net,0);
 if(!Number.isSafeInteger(total)||total!==plan.leader.total_net||rows.filter(r=>r.net>0).length!==plan.leader.games_won)throw Error('Linked result totals do not reconcile.');
 return rows;
}
export function recordGroups(rows:PersonalRow[]){
 const months=new Map<string,{period:string;count:number;net:number}>(),years=new Map<string,{period:string;count:number;net:number}>();
 for(const r of rows){for(const [map,key] of [[months,r.date.slice(0,7)],[years,r.date.slice(0,4)]] as const){const v=map.get(key)||{period:key,count:0,net:0};v.count++;v.net+=r.net;if(!Number.isSafeInteger(v.net))throw Error('Result total out of range.');map.set(key,v)}}
 const sort=(a:{period:string},b:{period:string})=>b.period.localeCompare(a.period);
 return {months:[...months.values()].sort(sort),years:[...years.values()].sort(sort)};
}
export function personalCsv(rows:PersonalRow[]){
 const aud=(n:number|null)=>n===null?'':(n/100).toFixed(2);
 return ['Brisbane date,Recorded buy-ins AUD,Recorded cash-out AUD,Net result AUD,Historical import',...rows.map(r=>[r.date,aud(r.buyin),aud(r.cashout),aud(r.net),r.historical?'yes':'no'].join(','))].join('\r\n');
}
export function verifiedProposal(d:ExpenseProposal,members:ClubExpenseList['members']){
 if(!text(d.title,3,100)||d.notes!==undefined&&!text(d.notes,3,240)||!categories.includes(d.category)||!members.some(m=>m.user_id===d.paid_by_user_id))throw Error('Enter a valid description, category and approved payer.');
 const shares=expenseShares(d.amount_cents,d.member_ids);
 if(shares.some(x=>!members.some(m=>m.user_id===x.user_id)))throw Error('Choose approved participants.');
 return shares;
}
export function verifyProposalSaved(list:ClubExpenseList,room:string,account:string,expenseId:string,d:ExpenseProposal){
 const saved=checkedExpenses(list,room).expenses.find(x=>x.id===expenseId),shares=expenseShares(d.amount_cents,d.member_ids);
 return !!saved&&saved.created_by===account&&saved.game_id===null&&saved.title===d.title&&saved.category===d.category&&saved.notes===(d.notes??null)&&saved.status==='proposed'&&saved.amount_cents===d.amount_cents&&saved.paid_by_user_id===d.paid_by_user_id&&saved.shares.length===shares.length&&shares.every(x=>saved.shares.some(y=>y.user_id===x.user_id&&y.share_cents===x.share_cents&&y.status==='proposed'));
}

const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(v);
const int=(v:unknown,min=0,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const text=(v:unknown,min=1,max=240):v is string=>typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!/[<>\x00-\x1f]/.test(v);
export const categories=['food','venue','supplies','other'] as const;
export type Category=typeof categories[number];
export function activeClubs(rs:Event[]){
 if(!Array.isArray(rs)||rs.some(r=>!r||!id(r.id)||!text(r.name,1,200))||new Set(rs.map(r=>r.id)).size!==rs.length)throw Error('Club membership records are invalid.');
 return rs.filter(r=>r.status==='active'&&['host','cohost','member'].includes(r.role||''));
}
export function checkedGames(rows:Game[],room:string){
 if(!Array.isArray(rows)||rows.length>5000||new Set(rows.map(g=>g?.id)).size!==rows.length||rows.some(g=>!g||!id(g.id)||g.event_id!==room||!int(g.scheduled_at,1)||!['scheduled','lobby','active','settled','cancelled'].includes(g.status)||g.location!=null&&!text(g.location,0,160)))throw Error('Saved game records could not be verified.');
 return rows;
}
export type PersonalClubBalance={payable:number;receivable:number;awaiting:number};
export function personalLedger(room:string,account:string,history:Game[],all:Game[],saved:RoomLedgerData,leaders:Leader[]):PersonalClubBalance|null{
 const expected=checkedGames(all,room).filter(g=>g.status==='settled'),old=checkedGames(history,room);
 if(old.some(g=>g.status!=='settled')||expected.length!==old.length||expected.some(g=>!old.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at)))throw Error('Saved game lists do not reconcile.');
 if(!saved||!Array.isArray(saved.transfers))throw Error('Saved ledger unavailable.');
 const projection=verifyLedger(saved,room,account),games=checkedGames(saved.games,room);
 if(games.length!==old.length||games.some(g=>g.status!=='settled'||!old.some(h=>h.id===g.id&&h.scheduled_at===g.scheduled_at)))throw Error('Saved ledger omitted or changed a game.');
 if([...games,...old,...expected].some(g=>g.historical_import||g.payment_history==='unverified')||projection.historicalGames||projection.unverified)return null;
 if(!Array.isArray(leaders)||leaders.some(l=>!l||!id(l.user_id)))throw Error('Linked player records could not be verified.');
 const own=leaders.filter(l=>l.user_id===account);
 if(own.length>1||own.some(l=>l.identity_review_required||l.source_game_players?.some(ref=>ref.user_id!==account))||(!own.length&&projection.items.length))return null;
 return {payable:projection.payable,receivable:projection.receivable,awaiting:projection.awaiting};
}
export function consolidatedPersonalClubBalance(rows:readonly (PersonalClubBalance|null)[]):PersonalClubBalance|null{
 if(!rows.length||rows.some(r=>!r))return null;
 let payable=0,receivable=0,awaiting=0;
 for(const row of rows){
  if(!row||![row.payable,row.receivable,row.awaiting].every(v=>int(v)))return null;
  payable+=row.payable;receivable+=row.receivable;awaiting+=row.awaiting;
  if(![payable,receivable,awaiting].every(v=>int(v)))return null;
 }
 return {payable,receivable,awaiting};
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
