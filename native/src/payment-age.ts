// PAY12: read-only ageing from the actual recorded transfer date.
// A game schedule, result date, or reminder timestamp is NOT a due date.
// Existing club ledger/filter calendar uses Australia/Brisbane. No club
// time zone or agreed due date is persisted in the current events schema.
type AgeGame={status?:unknown;historical_import?:unknown;payment_history?:unknown};
type AgeTransfer={status?:unknown;amount?:unknown;created_at?:unknown};
export type PaymentAge={kind:'recorded';days:number;recordedDay:string}|{kind:'unknown'}|{kind:'not_applicable'};
const validStamp=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=253402300799;
const formatter=new Intl.DateTimeFormat('en-AU',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Australia/Brisbane'});
function clubDay(stamp:number){
 const parts=formatter.formatToParts(new Date(stamp*1000));
 const part=(kind:string)=>parts.find(x=>x.type===kind)?.value||'';
 return part('year')+'-'+part('month')+'-'+part('day');
}
export function paymentAge(game:AgeGame,transfer:AgeTransfer,now=Math.floor(Date.now()/1000)):PaymentAge{
 if(!game||!transfer||game.status!=='settled'||game.historical_import===true||game.payment_history==='unverified'||!['owed','not_received','payer_claimed'].includes(String(transfer.status))||typeof transfer.amount!=='number'||!Number.isSafeInteger(transfer.amount)||transfer.amount<=0)return {kind:'not_applicable'};
 const stamp=transfer.created_at;
 if(!validStamp(stamp)||!validStamp(now)||stamp>now)return {kind:'unknown'};
 const recordedDay=clubDay(stamp),today=clubDay(now);
 const days=(Date.parse(today+'T00:00:00Z')-Date.parse(recordedDay+'T00:00:00Z'))/86400000;
 return Number.isSafeInteger(days)&&days>=0?{kind:'recorded',days,recordedDay}:{kind:'unknown'};
}
export function paymentAgeLabel(game:AgeGame,transfer:AgeTransfer,now=Math.floor(Date.now()/1000)):string|null{
 const age=paymentAge(game,transfer,now);
 if(age.kind==='not_applicable')return null;
 if(age.kind==='unknown')return 'Recording date unavailable · due date not recorded';
 return (age.days===0?'Recorded today':age.days===1?'1 day since recording':age.days+' days since recording')+' · due date not recorded';
}
