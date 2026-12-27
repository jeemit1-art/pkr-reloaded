export type PrimaryArea='Home'|'Games'|'Players'|'Results'|'Payments'|'';
/** Preserve the current workspace, never carry an individual game's or player's ID into a different club. */
export function clubDestination(area:PrimaryArea,roomId:string,pathname:string,tab:string,query:string){
 const p=new URLSearchParams(query),room=encodeURIComponent(roomId),target='/events/'+room;
 if(area==='Home')return '/dashboard?room='+room;
 if(area==='Players')return target+'?tab=members';
 if(area==='Results'){
  const view=p.get('view');
  return '/results?room='+room+(['history','insights','standings'].includes(view||'')?'&view='+view:tab==='history'?'&view=history':'');
 }
 if(area==='Payments'){
  const view=p.get('paymentsView'),status=p.get('payments'),section=p.get('paymentSection');
  if(section&&['outstanding','confirmations','history','reconciliation'].includes(section))return '/payments?room='+room+'&paymentSection='+section;
  return '/payments?room='+room+(['ledger','classic','tools'].includes(view||'')?'&paymentsView=ledger':'')+
    (['all','outstanding','paid'].includes(status||'')?'&payments='+status:'');
 }
 if(area==='Games'&&pathname==='/schedule')return '/schedule?room='+room;
 if(area==='Games')return target+'?tab='+(tab==='night'?'night':'games');
 return '/account?room='+room;
}
