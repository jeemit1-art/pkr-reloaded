// Read-only selection and amount presentation, shared by web and native.
// Never infer an obligation or authorise a payment mutation.
export type SelectionRow={
 game:{id:string;event_id:string;status:string;scheduled_at:number;results_token?:string|null;historical_import?:boolean;payment_history?:unknown};
 transfer:{id?:string|null;game_id?:string|null;from:string;to:string;amount:number;status?:unknown;paid_at?:number|null;from_name?:string;to_name?:string}
};
export function selectablePayment(row:SelectionRow,roomId:string){
 const {game:g,transfer:t}=row;
 return !!roomId&&g.event_id===roomId&&g.status==='settled'&&!g.historical_import&&g.payment_history!=='unverified'
  &&typeof t.id==='string'&&!!t.id.trim()&&(!t.game_id||t.game_id===g.id)&&!!t.from&&!!t.to&&t.from!==t.to
  &&Number.isSafeInteger(t.amount)&&t.amount>0&&['owed','payer_claimed','not_received','paid'].includes(String(t.status));
}
function identity(row:SelectionRow){return JSON.stringify([row.game.event_id,row.game.id,row.transfer.id])}
export function paymentSelectionToken(scope:string,row:SelectionRow){
 const {game:g,transfer:t}=row;
 return JSON.stringify([scope,g.event_id,g.id,g.status,g.results_token??null,g.scheduled_at,t.id,t.from,t.to,t.from_name??null,t.to_name??null,t.amount,t.status,t.paid_at??null]);
}
export function paymentSelection<T extends SelectionRow>(rows:readonly T[],roomId:string,scope:string,tokens:readonly string[],allowed:boolean,eligible:(row:T)=>boolean=()=>true){
 const count=new Map<string,number>();
 for(const r of rows)count.set(identity(r),(count.get(identity(r))||0)+1);
 const options=allowed?rows.filter(r=>selectablePayment(r,roomId)&&eligible(r)&&count.get(identity(r))===1):[];
 const chosen=new Set(tokens),selected=options.filter(r=>chosen.has(paymentSelectionToken(scope,r)));
 const cents=selected.reduce((total,r)=>total+r.transfer.amount,0);
 return {options,selected,tokens:options.map(r=>paymentSelectionToken(scope,r)),amount:Number.isSafeInteger(cents)?cents:null,
  excluded:rows.length-options.length,all:options.length>0&&selected.length===options.length,
  mixed:selected.length>0&&selected.length<options.length,paid:selected.filter(r=>r.transfer.status!=='paid'),owed:selected.filter(r=>r.transfer.status!=='owed')};
}
export function savedPaymentTone(scope:'mine'|'club',viewer:string,t:SelectionRow['transfer']):'neutral'|'gain'|'loss'|'warn'{
 if(!Number.isSafeInteger(t.amount)||t.amount<0)return 'warn';
 if(t.amount===0||t.status==='paid')return 'neutral';
 if(t.status!=='owed')return 'warn';
 if(scope!=='mine'||!viewer||t.from===t.to)return 'neutral';
 return t.from===viewer?'loss':t.to===viewer?'gain':'neutral';
}
