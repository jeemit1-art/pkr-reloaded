// Read-only projections of saved session data. Never infer a payment,
 // match a guest to a member by name, or substitute invented activity.
export type HubPlayer={user_id:string;display_name:string;seat_number:number|null;buy_ins:number;buy_in_total?:number|null;cashout:number|null;net:number|null;settled_at?:number|null};
export type HubGuest={id:string;display_name:string;status:string;seat_number:number|null;arrival_option:string;updated_at?:number};
export type HubBoard={guests:HubGuest[];players:{display_name:string;seat_number:number}[]};
export const safeMoney=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export const safeNet=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
export function hubSeats(capacity:unknown,players:HubPlayer[],board:HubBoard|null){
 const count=typeof capacity==='number'&&Number.isSafeInteger(capacity)&&capacity>0&&capacity<=100?capacity:0;
 const seats=Array.from({length:count},(_,i)=>({number:i+1,players:players.filter(p=>p.seat_number===i+1),reservations:board?.guests.filter(g=>g.status==='yes'&&g.seat_number===i+1)||[],boardPlayers:board?.players.filter(p=>p.seat_number===i+1)||[]}));
 return seats.map(s=>({...s,occupied:!!(s.players.length||s.boardPlayers.length),reserved:!!s.reservations.length,conflict:s.players.length>1||s.reservations.length>1||s.boardPlayers.length>1}));
}
export function hubTotals(players:HubPlayer[],saved:boolean){
 const participants=players.filter(p=>safeMoney(p.buy_ins)&&p.buy_ins>0);
 const invalidCount=players.some(p=>!safeMoney(p.buy_ins));
 const completeIn=players.every(p=>safeMoney(p.buy_in_total)&&((p.buy_ins>0&&p.buy_in_total>0)||(p.buy_ins===0&&p.buy_in_total===0)));
 const completeOut=players.every(p=>safeMoney(p.cashout)||(!saved&&p.cashout===null)||(saved&&p.buy_ins===0&&p.cashout===null));
 const sum=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);return Number.isSafeInteger(n)?n:null};
 const totalIn=players.length&&!invalidCount&&completeIn?sum(players.map(p=>Number(p.buy_in_total))):null;
 const totalOut=players.length&&!invalidCount&&completeOut?sum(players.map(p=>p.cashout===null?0:Number(p.cashout))):null;
 const cashouts=participants.filter(p=>safeMoney(p.cashout)).length;
 return {participants:participants.length,cashouts,missingCashouts:participants.length-cashouts,totalIn,totalOut,bank:totalIn!==null&&totalOut!==null&&safeNet(totalIn-totalOut)?totalIn-totalOut:null,net:saved&&players.length&&players.every(p=>safeNet(p.net))?sum(players.map(p=>Number(p.net))):null};
}
export function hubFilter(p:HubPlayer,filter:string,saved:boolean){
 return filter==='all'||filter==='seated'&&p.seat_number!==null||filter==='bought-in'&&safeMoney(p.buy_ins)&&p.buy_ins>0||filter==='cashed-out'&&safeMoney(p.cashout)||filter==='pending'&&p.buy_ins>0&&p.cashout===null||saved&&filter==='positive'&&safeNet(p.net)&&p.net>0||saved&&filter==='negative'&&safeNet(p.net)&&p.net<0;
}
