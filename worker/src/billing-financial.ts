/** Ordinary monthly subscription evidence. Credit, proration, refund and
 * dispute cases require review rather than extending an entitlement from a
 * historical paid invoice. This module does not issue refunds or tax invoices.
 */
import {HOST_PRICES,type PaidPlan} from './billing-entitlement';
import {stripeId,validId} from './billing-stripe';

export type FinancialProof={invoiceId:string;grossCents:number;periodStart:number;periodEnd:number};
export function verifyPaidPeriod(subscription:any,plan:PaidPlan,periodEnd:number,live:boolean,now:number):FinancialProof|null{
  const invoice=subscription?.latest_invoice,item=subscription?.items?.data?.[0];
  const cents=HOST_PRICES[plan];
  const start=item?.current_period_start??subscription?.current_period_start;
  if(!validId(subscription?.id,'sub_')||!validId(item?.id,'si_')||!validId(item?.price?.id,'price_')||
    !Number.isSafeInteger(start)||start<=0||start>now||!Number.isSafeInteger(periodEnd)||periodEnd<=now||
    periodEnd<=start||periodEnd-start>32*86400)return null;
  if(!validId(invoice?.id,'in_')||invoice.livemode!==live||invoice.status!=='paid'||invoice.currency!=='aud'||
    stripeId(invoice.customer)!==stripeId(subscription.customer)||
    stripeId(invoice.subscription??invoice.parent?.subscription_details?.subscription)!==subscription.id||
    invoice.amount_paid!==cents||invoice.total!==cents||invoice.amount_remaining!==0||invoice.paid_out_of_band===true||
    invoice.post_payment_credit_notes_amount!==0||invoice.pre_payment_credit_notes_amount!==0||
    !Number.isSafeInteger(invoice.status_transitions?.paid_at)||invoice.status_transitions.paid_at<=0||
    invoice.status_transitions.paid_at>now+300)return null;
  const lines=invoice.lines;
  if(lines?.has_more!==false||!Array.isArray(lines.data)||lines.data.length!==1)return null;
  const line=lines.data[0],parent=line.parent;
  const modern=parent?.type==='subscription_item_details'?parent.subscription_item_details:null;
  const price=stripeId(line.price??line.pricing?.price_details?.price);
  const sub=stripeId(line.subscription??modern?.subscription);
  const subItem=stripeId(line.subscription_item??modern?.subscription_item);
  const proration=line.proration??modern?.proration;
  if(line.livemode!==live||line.currency!=='aud'||line.quantity!==1||line.amount<=0||
     !Number.isSafeInteger(line.amount)||price!==item.price.id||sub!==subscription.id||subItem!==item.id||
     proration!==false||line.period?.start!==start||line.period?.end!==periodEnd)return null;
  return {invoiceId:invoice.id,grossCents:cents,periodStart:start,periodEnd};
}

/** Classify captured Stripe funds without treating a refund as revenue or
 * automatically cancelling an existing customer for a dispute. */
export function classifyCapturedCharge(charge:any,customerId:string,live:boolean,grossCents:number){
  if(!validId(charge?.id,'ch_')||charge.livemode!==live||stripeId(charge.customer)!==customerId||
     charge.currency!=='aud'||charge.status!=='succeeded'||charge.paid!==true||charge.captured!==true||
     charge.amount_captured!==grossCents||!Number.isSafeInteger(charge.amount_refunded)||
     charge.amount_refunded<0||charge.amount_refunded>grossCents||typeof charge.disputed!=='boolean')
    return 'unverified' as const;
  if(charge.disputed)return 'dispute_review' as const;
  if(charge.amount_refunded===grossCents)return 'full_refund_review' as const;
  if(charge.amount_refunded>0)return 'partial_refund_review' as const;
  return 'captured' as const;
}
