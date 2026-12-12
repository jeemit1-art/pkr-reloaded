import type {LiveDetail} from './host-records';
export function reviewedCashClose(g:LiveDetail){
 if(g.status!=='active'||g.format!=='cash'||g.historical_import)throw Error('Only an active saved cash game can be finalised.');
 const ids=new Set<string>(),names=new Set<string>(),seats=new Set<number>();
 let totalIn=0,totalOut=0,count=0;
 const rows=g.players.map(p=>{
  const name=p.display_name.trim();
  if(!p.user_id||!name||name!==p.display_name||ids.has(p.user_id)||names.has(name.toLowerCase())||!Number.isSafeInteger(p.buy_ins)||p.buy_ins<0||(p.seat_number!==null&&(!Number.isSafeInteger(p.seat_number)||p.seat_number<1||p.seat_number>g.seats||seats.has(p.seat_number))))throw Error('Duplicate or invalid saved player roster.');
  ids.add(p.user_id);names.add(name.toLowerCase());if(p.seat_number!==null)seats.add(p.seat_number);
  if(!Number.isSafeInteger(p.buy_in_total)||p.buy_in_total===undefined||p.buy_in_total===null||p.buy_in_total<0||(p.cashout!==null&&(!Number.isSafeInteger(p.cashout)||p.cashout<0)))throw Error('Missing or invalid recorded amount.');
  if(p.buy_ins===0&&(p.buy_in_total!==0||p.cashout!==null))throw Error('An unused seat contains money.');
  if(p.buy_ins>0&&(p.buy_in_total<=0||p.cashout===null))throw Error('Confirm all participating players.');
  if(p.buy_ins>0){count++;totalIn+=p.buy_in_total;totalOut+=p.cashout!;}
  return {user_id:p.user_id,display_name:p.display_name,seat_number:p.seat_number,buy_ins:p.buy_ins,buy_in_total:p.buy_in_total,cashout:p.cashout};
 }).sort((a,b)=>a.user_id.localeCompare(b.user_id));
 if(count<2||!Number.isSafeInteger(totalIn)||!Number.isSafeInteger(totalOut)||totalIn!==totalOut)throw Error('Review and balance all saved buy-ins and cash-outs.');
 return rows;
}
export const requestId=(prefix:string)=>prefix+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
export function parseBoard(value:string){
 const cards=value.trim()?value.trim().split(/\s+/):[];
 if(cards.length>5||new Set(cards).size!==cards.length||cards.some(c=>!/^[2-9TJQKA][♠♥♦♣]$/.test(c)))throw Error('Enter up to five distinct cards, for example A♠ K♥ T♦.');
 return cards;
}
export type Pot={chips:number;eligible:string[];label:string};
export type PotReview={game_id:string;hand_id:string;pot_chips:number;last_action_id:string|null;dealer_seat:number;seats:number;roster:{display_name:string;seat_number:number}[];pots:Pot[];uncalledReturns:{display_name:string;chips:number}[]};
export function allocatePots(review:PotReview,choices:Record<number,string[]>){
 if(!review.pots.length||review.seats<2||review.seats>15)throw Error('Invalid saved pot review.');
 const left=Math.ceil((review.seats-2)/2),right=Math.floor((review.seats-2)/2),order=[1];
 for(let i=0;i<right;i++)order.push(left+3+i);order.push(left+2);for(let i=left-1;i>=0;i--)order.push(2+i);
 const dealer=order.indexOf(review.dealer_seat);if(dealer<0)throw Error('Invalid saved dealer.');
 const clockwise=order.slice(dealer+1).concat(order.slice(0,dealer+1));
 return review.pots.map((p,i)=>{
  const names=choices[i]||[];
  if(!names.length||new Set(names).size!==names.length||names.some(n=>!p.eligible.includes(n))||!Number.isSafeInteger(p.chips)||p.chips<=0)throw Error('Select eligible winner(s) for every pot.');
  if(names.length===1)return {potIdx:i,winnerName:names[0],chips:p.chips,label:p.label};
  const ranked=names.map(name=>({name,index:clockwise.indexOf(review.roster.find(r=>r.display_name===name)?.seat_number??-1)})).sort((a,b)=>a.index-b.index);
  if(ranked.some(r=>r.index<0))throw Error('Winner seat missing.');
  const split_winners=ranked.map((r,j)=>({winnerName:r.name,chips:Math.floor(p.chips/names.length)+(j<p.chips%names.length?1:0)}));
  return {potIdx:i,winnerName:split_winners.map(r=>r.winnerName).join(', '),chips:p.chips,label:p.label,split_winners};
 });
}
