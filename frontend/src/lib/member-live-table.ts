// Shared saved-record projection for the read-only member table.
// All money remains integer cents. No player or game mutation is performed.
export type LiveSeat={display_name:string;seat_number:number|null;buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;user_id?:string};
export type SavedLive={game:{id:string;event_id:string;seats:number;status:string;scheduled_at:number;location?:string|null;name?:string;results_token?:string|null};event:{name:string};players:LiveSeat[];totalIn:number;totalOut:number;bank:number;buyInAmt?:number};
export const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function seatAmounts(p:LiveSeat,defaultCents?:number){
 const invested=cents(p.buy_in_total)&&p.buy_in_total>0?p.buy_in_total:
  p.buy_ins===0?0:cents(defaultCents)&&defaultCents>0&&cents(p.buy_ins*defaultCents)?p.buy_ins*defaultCents:null;
 const cashed=p.cashout!==null&&cents(p.cashout);
 // A confirmed zero-dollar cash-out is still a cash-out. Never show an
 // active player's invested bank as a realised loss.
 const net=cashed?(Number.isSafeInteger(p.net)?p.net:invested!==null?p.cashout!-invested:null):null;
 return {invested,cashed,net,status:cashed?'cashed':invested!==null&&invested>0?'inplay':'waiting'} as const;
}
export function seatRails(n:number){
 if(!Number.isSafeInteger(n)||n<2||n>36)throw Error('Unsupported saved seat count.');
 const left=Math.ceil((n-2)/2),bottom=left+2;
 return {north:1,south:bottom,west:Array.from({length:left},(_,i)=>i+2),east:Array.from({length:n-bottom},(_,i)=>n-i)};
}
export function verifyLiveSnapshot(d:unknown):SavedLive{
 if(!d||typeof d!=='object')throw Error('The saved table response could not be verified.');
 const r=d as SavedLive;
 if(!r.game||typeof r.game.id!=='string'||!r.game.id||typeof r.game.event_id!=='string'||!r.game.event_id||!r.event||typeof r.event.name!=='string'||!Array.isArray(r.players)||!cents(r.totalIn)||!cents(r.totalOut)||!Number.isSafeInteger(r.bank)||r.totalIn-r.totalOut!==r.bank)throw Error('The saved table response could not be verified.');
 seatRails(r.game.seats);
 const seen=new Set<number>();
 for(const p of r.players){
  if(!p||typeof p.display_name!=='string'||!p.display_name.trim()||!cents(p.buy_ins)||!(p.cashout===null||cents(p.cashout))||!(p.net===null||Number.isSafeInteger(p.net))||!(p.buy_in_total==null||cents(p.buy_in_total)))throw Error('A saved player record needs review.');
  if(p.seat_number!==null){if(!Number.isSafeInteger(p.seat_number)||p.seat_number<1||p.seat_number>r.game.seats||seen.has(p.seat_number))throw Error('The saved seating plan needs review.');seen.add(p.seat_number);}
 }
 return r;
}
export function sameSavedSeat(a:LiveSeat,b:LiveSeat){return a.seat_number===b.seat_number&&a.display_name===b.display_name&&a.buy_ins===b.buy_ins&&a.buy_in_total===b.buy_in_total&&a.cashout===b.cashout&&a.net===b.net}
export function avatarSource(value:unknown){
 if(typeof value!=='string'||!value||value.length>48000)return '';
 if(/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value))return value;
 if(/^\/(?!\/)[^\\\u0000-\u0020]+$/.test(value))return value;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
}
export function issuedChips(p:LiveSeat,startingChips:unknown,bankCents:unknown){
 if(!cents(startingChips)||startingChips===0||!cents(bankCents)||bankCents===0||!cents(p.buy_in_total)||p.buy_ins===0||p.buy_ins*bankCents!==p.buy_in_total||!cents(p.buy_ins*startingChips))return null;
 return p.buy_ins*startingChips;
}
