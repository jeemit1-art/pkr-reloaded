// Canonical destinations are navigation only. The destination still checks membership.
export function gamePaymentHref(roomId:string,gameId:string,canManage:boolean,transferId?:string,playerId?:string){
 const p=new URLSearchParams({room:roomId,paymentsScope:canManage?'club':'mine',paymentSection:canManage?'reconciliation':'history',paymentStatus:'all'});
 if(gameId)p.set('paymentGame',gameId);
 if(gameId&&transferId)p.set('paymentTransfer',transferId);
 if(canManage&&playerId)p.set('paymentPlayer',playerId);
 return '/payments?'+p.toString();
}
const allowed=new Set(['room','paymentsScope','paymentSection','paymentStatus','paymentGroup','paymentPlayer','paymentSearch','paymentFrom','paymentTo','paymentOpen','paymentGame','paymentTransfer','paymentsView','payments']);
export function paymentReturnOrigin(href:string,room:string){
 if(!href.startsWith('/payments?')&&href!=='/payments'&&!href.startsWith('/payments#'))return null;
 const u=new URL(href,'https://pkr.invalid');
 if(u.origin!=='https://pkr.invalid'||u.pathname!=='/payments')return null;
 const rooms=u.searchParams.getAll('room');
 if(rooms.length>1||(rooms.length===1&&rooms[0]!==room))return null;
 const p=new URLSearchParams();
 u.searchParams.forEach((v,k)=>{if(allowed.has(k)&&!p.has(k))p.set(k,v)});
 p.set('room',room);p.sort();
 return '/payments?'+p.toString()+(u.hash==='#pkr-settlement'?u.hash:'');
}
