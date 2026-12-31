// Read-only classification of saved payment records; never changes a settlement.
// Keep the byte-identical native copy in sync (the parity fixture checks this).
export const PAYMENT_STATES=['owed','payer_claimed','not_received','paid','legacy'] as const;
export type SavedPaymentState=typeof PAYMENT_STATES[number];
export type PaymentBucket='due'|'confirmation'|'paid'|'unverified';
export type PaymentDirection='pay'|'receive';
export type PaymentLike={from:string;to:string;amount:number;status?:unknown};
export function knownPaymentState(status:unknown):status is SavedPaymentState{
 return typeof status==='string'&&PAYMENT_STATES.includes(status as SavedPaymentState);
}
export function paymentBucket(status:unknown):PaymentBucket{
 switch(status){case 'owed':case 'not_received':return 'due';case 'payer_claimed':return 'confirmation';case 'paid':return 'paid';default:return 'unverified';}
}
export function isDuePayment(status:unknown){return paymentBucket(status)==='due';}
export function isOpenPayment(status:unknown){const bucket=paymentBucket(status);return bucket==='due'||bucket==='confirmation';}
export function isDisputedPayment(status:unknown){return status==='not_received';}
export function paymentStateLabel(status:unknown){
 switch(status){case 'owed':return 'Outstanding';case 'payer_claimed':return 'Awaiting confirmation';case 'not_received':return 'Reported not received';case 'paid':return 'Recorded paid';case 'legacy':return 'Historical / unverified';default:return 'Unverified status';}
}
export function paymentDirection(t:Pick<PaymentLike,'from'|'to'>,memberId:string):PaymentDirection|null{
 if(!memberId||!t.from||!t.to||t.from===t.to)return null;
 return t.from===memberId?'pay':t.to===memberId?'receive':null;
}
export type PaymentProjection={due:number;confirmation:number;paid:number;open:number;disputed:number;payable:number;receivable:number;confirmationPay:number;confirmationReceive:number;paidOut:number;paidIn:number;dueCount:number;confirmationCount:number;paidCount:number;disputedCount:number;unverifiedCount:number;};
/** Input must be the caller's verified, deduplicated saved ledger. The optional
 * member ID restricts totals to the actual payer/recipient, not display names.
 * Disputed is a subset of due. Confirmation is never a second due amount. */
export function paymentProjection(rows:readonly PaymentLike[],memberId?:string):PaymentProjection|null{
 const result:PaymentProjection={due:0,confirmation:0,paid:0,open:0,disputed:0,payable:0,receivable:0,confirmationPay:0,confirmationReceive:0,paidOut:0,paidIn:0,dueCount:0,confirmationCount:0,paidCount:0,disputedCount:0,unverifiedCount:0};
 if(memberId!==undefined&&!memberId)return null;
 for(const row of rows){
  if(!row||!row.from||!row.to||row.from===row.to||!Number.isSafeInteger(row.amount)||row.amount<=0)return null;
  const direction=memberId===undefined?null:paymentDirection(row,memberId);
  if(memberId!==undefined&&!direction)continue;
  const bucket=paymentBucket(row.status),amount=row.amount;
  if(bucket==='unverified'){result.unverifiedCount++;continue;}
  result[bucket]+=amount;
  if(bucket==='due'){
   result.dueCount++;
   if(direction==='pay')result.payable+=amount;
   if(direction==='receive')result.receivable+=amount;
   if(isDisputedPayment(row.status)){result.disputed+=amount;result.disputedCount++;}
  }else if(bucket==='confirmation'){
   result.confirmationCount++;
   if(direction==='pay')result.confirmationPay+=amount;
   if(direction==='receive')result.confirmationReceive+=amount;
  }else{
   result.paidCount++;
   if(direction==='pay')result.paidOut+=amount;
   if(direction==='receive')result.paidIn+=amount;
  }
 }
 result.open=result.due+result.confirmation;
 return Object.values(result).every(n=>Number.isSafeInteger(n)&&n>=0)?result:null;
}

// D01: Home always uses the authenticated member's obligations, even for
// a host. A disputed obligation remains due; a reported-sent transfer is
// separate. Incomplete evidence must never appear as $0.
export type HomePaymentTarget='pay'|'receive'|'confirmations';
export type HomePaymentAmounts={payable:number;receivable:number;confirmation:number};
export function homePaymentAmounts(rows:readonly PaymentLike[]|null,memberId:string,missingEvidence=false):HomePaymentAmounts|null{
 if(!rows||!memberId||missingEvidence)return null;
 const p=paymentProjection(rows,memberId);
 return p&&!p.unverifiedCount?{payable:p.payable,receivable:p.receivable,confirmation:p.confirmation}:null;
}
export function homePaymentMetrics(amounts:HomePaymentAmounts|null){
 return [
  {target:'pay' as const,label:'To pay',cents:amounts?.payable??null,detail:'Includes reported non-receipt'},
  {target:'receive' as const,label:'To receive',cents:amounts?.receivable??null,detail:'Includes reported non-receipt'},
  {target:'confirmations' as const,label:'Awaiting confirmation',cents:amounts?.confirmation??null,detail:'Reported sent, not recorded paid'},
 ];
}
export function homePaymentDestination(target?:HomePaymentTarget):{section:'outstanding'|'confirmations';direction:'all'|'pay'|'receive'}{
 return target==='confirmations'?{section:'confirmations',direction:'all'}:{section:'outstanding',direction:target==='pay'||target==='receive'?target:'all'};
}
export function homePaymentQuery(roomId:string,target:HomePaymentTarget){
 const d=homePaymentDestination(target);
 return '/payments?room='+encodeURIComponent(roomId)+'&paymentsScope=mine&paymentSection='+d.section+'&paymentGroup='+d.direction;
}
