import {prepareSettlementPositions} from './settle';
export type ReviewedSeat={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total:number;cashout:number|null};
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function reviewedCashPositions(raw:unknown){
 if(!Array.isArray(raw)||raw.length<2||raw.length>100)throw Error('Review the complete saved player roster.');
 const ids=new Set<string>(),names=new Set<string>(),seats=new Set<number>();
 const snapshot:ReviewedSeat[]=raw.map(p=>{
  if(!p||typeof p!=='object'||typeof p.user_id!=='string'||!p.user_id||p.user_id.length>256||
     typeof p.display_name!=='string'||p.display_name.trim()!==p.display_name||!p.display_name||p.display_name.length>120||
     ids.has(p.user_id)||names.has(p.display_name.toLowerCase())||!money(p.buy_ins)||!money(p.buy_in_total)||
     !(p.cashout===null||money(p.cashout))||
     !(p.seat_number===null||(money(p.seat_number)&&p.seat_number>=1&&p.seat_number<=15&&!seats.has(p.seat_number))))throw Error('A saved player record is missing, duplicated or invalid.');
  ids.add(p.user_id);names.add(p.display_name.toLowerCase());if(p.seat_number!==null)seats.add(p.seat_number);
  if(p.buy_ins===0){if(p.buy_in_total!==0||p.cashout!==null)throw Error('An unused seat contains recorded money. Review the saved roster.');}
  else if(p.buy_in_total<=0||p.cashout===null)throw Error('Every participating player needs a positive recorded buy-in and a confirmed cash-out.');
  return {user_id:p.user_id,display_name:p.display_name,seat_number:p.seat_number,buy_ins:p.buy_ins,buy_in_total:p.buy_in_total,cashout:p.cashout};
 });
 const results=snapshot.filter(p=>p.buy_ins>0).map(p=>({...p,cashout:p.cashout!}));
 const totals=prepareSettlementPositions(results,0);
 return {snapshot,...totals};
}
