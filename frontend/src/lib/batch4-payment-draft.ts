// Reviewed private reminder identity. No delivery or payment evidence is inferred.
type Transfer={id?:string;from:string;to:string;from_name:string;to_name:string;amount:number;status?:string;paid_at?:number|null;payment_revision?:string|null};
type Game={id:string;event_id:string;status:string;scheduled_at:number;historical_import?:boolean;payment_history?:string};
type Contact={user_id?:string|null;phone:string;status:string};
export type PaymentDraft={room:string;game:string;viewer:string;target:string;phone:string;text:string;revision:string};
export function privatePaymentDraft(room:string,viewer:string,game:Game,t:Transfer,members:{id:string}[],contacts:Contact[],normalise:(s:string)=>string,text:(url:string)=>string,origin:string):PaymentDraft{
 if(!room||!viewer||!game.id||game.event_id!==room||game.status!=='settled'||game.historical_import||game.payment_history==='unverified'||!Number.isSafeInteger(game.scheduled_at)||game.scheduled_at<=0||!t.id||!t.from||!t.to||t.from===t.to||!Number.isSafeInteger(t.amount)||t.amount<=0||!['owed','not_received','payer_claimed'].includes(t.status||'')||t.paid_at!=null)throw Error('This saved payment is no longer eligible for a reminder.');
 const target=t.status==='payer_claimed'?t.to:t.from;
 if(members.filter(m=>m.id===target).length!==1)throw Error('The intended recipient is not a uniquely identified current club member.');
 if(!Array.isArray(contacts))throw Error('Saved contact evidence unavailable.');
 const joined=contacts.filter(c=>c.status==='joined'),matches=joined.filter(c=>c.user_id===target);
 const number=matches.length===1?normalise(matches[0].phone):'';
 const phone=number&&joined.filter(c=>normalise(c.phone)===number).length===1?number:'';
 const base=new URL(origin);
 if(base.origin!==origin||base.username||base.password||!(base.protocol==='https:'||base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname)))throw Error('Authorised payment origin unavailable.');
 const url=origin+'/payments?room='+encodeURIComponent(room);
 return {room,game:game.id,viewer,target,phone,text:text(url),revision:JSON.stringify([game.scheduled_at,t.id,t.from,t.to,t.from_name,t.to_name,t.amount,t.status,t.paid_at??null,t.payment_revision??null])};
}
export function samePaymentDraft(a:PaymentDraft,b:PaymentDraft){return a.room===b.room&&a.game===b.game&&a.viewer===b.viewer&&a.target===b.target&&a.phone===b.phone&&a.text===b.text&&a.revision===b.revision}
export function directedDraftLink(d:PaymentDraft){if(!/^[1-9]\d{8,14}$/.test(d.phone))throw Error('No unique directed WhatsApp number.');return 'https://wa.me/'+d.phone+'?text='+encodeURIComponent(d.text)}
export function maskedDraftPhone(d:PaymentDraft){return d.phone?'Number ending '+d.phone.slice(-4):'No unique joined contact'}
