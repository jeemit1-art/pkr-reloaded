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

/** Old sharing links must never lose the saved game, confuse results with
 * payments, or grant authority from query-string parameters. */
export function legacyGameDestination(game:{id:string;event_id:string;status:string},requestedId:string,room:{id:string;members:{id:string;role:string}[]},viewer:string,kind:string){
 if(!game||!requestedId||game.id!==requestedId||!game.event_id||room?.id!==game.event_id||!viewer||!Array.isArray(room.members))throw Error('This saved game could not be verified.');
 const matches=room.members.filter(m=>m.id===viewer);
 if(matches.length!==1||!['host','cohost','member'].includes(matches[0].role))throw Error('Access to this poker club could not be verified.');
 if(!['scheduled','lobby','active','settled','cancelled'].includes(game.status))throw Error('This saved game status could not be verified.');
 const gamePath='/games/'+encodeURIComponent(game.id);
 if(kind==='payments'||kind==='settlements')return game.status==='settled'?gamePaymentHref(game.event_id,game.id,['host','cohost'].includes(matches[0].role)):gamePath;
 if(kind==='results'||game.status==='settled'||game.status==='active'||game.status==='cancelled')return gamePath;
 return '/events/'+encodeURIComponent(game.event_id)+'?tab=night&game='+encodeURIComponent(game.id);
}
