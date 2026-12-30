// Exact reviewed version of an existing recorded payment. This contract is
// shared by Worker, web and native; it grants no authorisation by itself.
type Obj=Record<string,unknown>;
const obj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const cents=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
export type PaymentReview={game_id:string;event_id:string;results_token:string|null;transfer_id:string;from:string;to:string;amount:number;status:string;paid_at:number|null;revision:string|null};
export function paymentReview(game:unknown,transfer:unknown):PaymentReview|undefined{
 if(!obj(game)||!obj(transfer)||game.status!=='settled'||!id(game.id)||!id(game.event_id)||!(game.results_token===null||id(game.results_token))||!id(transfer.id)||transfer.game_id!==undefined&&transfer.game_id!==game.id)return undefined;
 const from=id(transfer.from)?transfer.from:transfer.from_user,to=id(transfer.to)?transfer.to:transfer.to_user;
 if(!id(from)||!id(to)||from===to||id(transfer.from_user)&&transfer.from_user!==from||id(transfer.to_user)&&transfer.to_user!==to||!cents(transfer.amount)||transfer.amount<=0||typeof transfer.status!=='string'||!['owed','payer_claimed','not_received','paid'].includes(transfer.status))return undefined;
 const paid=transfer.paid_at??null,revision=transfer.payment_revision;
 if(transfer.status==='paid'?(!cents(paid)||paid<=0):paid!==null)return undefined;
 if(revision!==null&&!id(revision))return undefined;
 return {game_id:game.id,event_id:game.event_id,results_token:game.results_token,transfer_id:transfer.id,from,to,amount:transfer.amount,status:transfer.status,paid_at:paid as number|null,revision};
}
export function matchesPaymentReview(input:unknown,game:unknown,transfer:unknown){
 const expected=paymentReview(game,transfer);
 return !!expected&&obj(input)&&Object.keys(expected).every(k=>input[k]===expected[k as keyof PaymentReview]);
}
