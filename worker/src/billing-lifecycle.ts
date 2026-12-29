/** Direct Stripe subscription reconciliation. No raw event data or card details
 * persisted. D1 batch commits the receipt and entitlement as one transaction.
 * Provider snapshots are fetched only after obtaining a per-host fenced lease.
 */
import type {PaidPlan} from './billing-entitlement';
import {verifiedPaidSubscription} from './billing-entitlement';
import {verifyPaidPeriod,classifyCapturedCharge} from './billing-financial';
import {stripeId,validId,terminalSubscription,verifiedList,type StripeRequest} from './billing-stripe';

export const BILLING_EVENTS=['checkout.session.completed','customer.subscription.created','customer.subscription.updated',
  'customer.subscription.deleted','invoice.paid','invoice.payment_failed'] as const;
type EventType=typeof BILLING_EVENTS[number];
type Host={id:string;plan:string;stripe_customer_id:string;stripe_subscription_id:string|null;plan_expires_at:number|null};
type Entitlement={plan:string;subscription:string|null;expires:number|null};
type Input={id:string;type:EventType;customer:string;subscription:string;userHint:string|null};
export type BillingResult='processed'|'duplicate'|'ignored';
export class BillingRetry extends Error{}
const retry=(message:string):never=>{throw new BillingRetry(message);};
const unix=()=>Math.floor(Date.now()/1000);
const leaseSeconds=120;
export function parseBillingEvent(event:any,live:boolean):Input|null{
  if(!validId(event?.id,'evt_')||event.livemode!==live||event.account||typeof event.type!=='string'||
    !event.data?.object||typeof event.data.object!=='object')throw Error('Invalid direct Stripe event');
  if(!(BILLING_EVENTS as readonly string[]).includes(event.type))return null;
  const object=event.data.object,type=event.type as EventType;
  if(object.livemode!==live)throw Error('Webhook resource mode mismatch');
  const customer=stripeId(object.customer);
  let subscription:string|null=null;
  let hint:unknown=null;
  if(type==='checkout.session.completed'){
    if(object.mode!=='subscription')return null;
    subscription=stripeId(object.subscription);
    hint=object.metadata?.pkr_user_id;
  }else if(type.startsWith('customer.subscription.')){
    subscription=stripeId(object.id);hint=object.metadata?.pkr_user_id;
  }else{
    subscription=stripeId(object.subscription||object.parent?.subscription_details?.subscription);
    if(!subscription)return null; // not a subscription invoice
  }
  if(!validId(customer,'cus_')||!validId(subscription,'sub_'))throw Error('Invalid billing resource identity');
  if(hint!=null&&(typeof hint!=='string'||!hint||hint.length>256))throw Error('Invalid host metadata');
  return {id:event.id,type,customer,subscription,userHint:typeof hint==='string'?hint:null};
}
const receipt=(db:D1Database,id:string)=>db.prepare('SELECT event_id FROM pkr_billing_event_receipts WHERE event_id=?').bind(id).first();
const unchanged=(host:Host):Entitlement=>({plan:host.plan,subscription:host.stripe_subscription_id,expires:host.plan_expires_at});
async function readHost(db:D1Database,id:string){
  return db.prepare('SELECT id,plan,stripe_customer_id,stripe_subscription_id,plan_expires_at FROM users WHERE id=?').bind(id).first<Host>();
}
async function subscription(stripe:StripeRequest,id:string,host:Host,live:boolean,expand=true){
  const actual=await stripe('/subscriptions/'+encodeURIComponent(id)+(expand?'?expand%5B%5D=latest_invoice':''));
  if(actual?.id!==id||actual.livemode!==live||stripeId(actual.customer)!==host.stripe_customer_id||
    actual.metadata?.pkr_user_id!==host.id||typeof actual.status!=='string')
    return retry('Provider subscription identity could not be reconciled');
  return actual;
}
async function compute(host:Host,input:Input,stripe:StripeRequest,prices:Record<PaidPlan,string|undefined>,live:boolean,now:number):Promise<Entitlement>{
  if(host.plan==='lifetime')return unchanged(host);
  const actual=await subscription(stripe,input.subscription,host,live);
  // A deleted event is not authoritative on its own. Current provider status wins.
  const current=host.stripe_subscription_id===input.subscription;
  if(current&&terminalSubscription(actual.status))return {plan:'trial',subscription:null,expires:null};
  const paid=verifiedPaidSubscription(actual,host.id,host.stripe_customer_id,prices,now);
  if(!paid){
    if(actual.status==='active'&&actual.latest_invoice?.status==='paid')return retry('Paid subscription evidence requires review');
    if(actual.status==='active'&&current)return unchanged(host);
    // Initial unpaid or incomplete subscriptions remain unattached. A paid
    // invoice or later subscription update can recover without Checkout order.
    if(current)return {plan:'trial',subscription:input.subscription,expires:Math.min(host.plan_expires_at??now-1,now-1)};
    return unchanged(host);
  }
  // A paid invoice from an earlier cycle, a credit or a prorated plan change
  // cannot establish a new paid-through date. Preserve existing records and
  // request review/retry instead of silently downgrading a paid customer.
  const proof=verifyPaidPeriod(actual,paid.plan,paid.periodEnd,live,now);
  if(!proof)return retry('Paid invoice does not prove the current subscription period');
  const invoice=actual.latest_invoice;
  // Legacy Stripe API includes invoice.charge. Newer API exposes invoice
  // payments, linked to the PaymentIntent. Explicitly reconcile one payment.
  let chargeId=stripeId(invoice.charge);
  if(!chargeId){
    const payments=verifiedList(await stripe('/invoice_payments?'+new URLSearchParams({invoice:proof.invoiceId,limit:'100'})));
    const settled=payments.filter(p=>p.status==='paid');
    if(settled.length!==1)return retry('Invoice payment allocation requires review');
    const p=settled[0];
    if(p.livemode!==live||stripeId(p.invoice)!==proof.invoiceId||p.currency!=='aud'||p.amount_paid!==proof.grossCents)
      return retry('Invoice payment allocation could not be verified');
    const intentId=stripeId(p.payment?.payment_intent);
    if(p.payment?.type!=='payment_intent'||!validId(intentId,'pi_'))
      return retry('Non-card invoice payment requires review');
    const intent=await stripe('/payment_intents/'+encodeURIComponent(intentId));
    if(intent?.id!==intentId||intent.livemode!==live||stripeId(intent.customer)!==host.stripe_customer_id||
       intent.currency!=='aud'||intent.status!=='succeeded'||intent.amount_received!==proof.grossCents)
      return retry('Invoice PaymentIntent could not be verified');
    chargeId=stripeId(intent.latest_charge);
  }
  if(!validId(chargeId,'ch_'))return retry('Invoice capture requires review');
  const charge=await stripe('/charges/'+encodeURIComponent(chargeId));
  if(charge?.id!==chargeId||classifyCapturedCharge(charge,host.stripe_customer_id,live,proof.grossCents)!=='captured')
    return retry('Refund, dispute or unverified captured funds require review');
  if(!current){
    if(host.stripe_subscription_id){
      const previous=await subscription(stripe,host.stripe_subscription_id,host,live,false);
      if(!terminalSubscription(previous.status))return retry('Multiple nonterminal subscriptions require review');
      if(!Number.isSafeInteger(previous.created)||!Number.isSafeInteger(actual.created)||previous.created>=actual.created)
        return unchanged(host);
    }
    // Before attaching a different paid subscription, rule out another
    // nonterminal provider subscription, including one whose event is delayed.
    const rows=verifiedList(await stripe('/subscriptions?'+new URLSearchParams({customer:host.stripe_customer_id,status:'all',limit:'100'})));
    if(rows.some(s=>!validId(s?.id,'sub_')||stripeId(s.customer)!==host.stripe_customer_id||s.livemode!==live||typeof s.status!=='string'))
      return retry('Subscription list identity could not be reconciled');
    if(!rows.some(s=>s.id===actual.id)||rows.some(s=>s.id!==actual.id&&!terminalSubscription(s.status)))
      return retry('Concurrent or multiple subscriptions require review');
  }
  return {plan:paid.plan,subscription:input.subscription,expires:paid.periodEnd};
}
export async function reconcileBillingEvent(db:D1Database,stripe:StripeRequest,prices:Record<PaidPlan,string|undefined>,event:any,live:boolean,clock=unix):Promise<BillingResult>{
  const input=parseBillingEvent(event,live);
  if(!input)return 'ignored';
  if(await receipt(db,input.id))return 'duplicate';
  const matches=await db.prepare('SELECT id FROM users WHERE stripe_customer_id=? LIMIT 2').bind(input.customer).all<{id:string}>();
  if(matches.results.length>1)return retry('Billing customer belongs to more than one user');
  if(matches.results.length===0){
    // Unrelated merchant events are ignored. A PKR-specific event lacking
    // its mapped host is retried instead of losing a legitimate payment.
    if(input.userHint)return retry('PKR customer mapping not yet available');
    return 'ignored';
  }
  const id=matches.results[0].id;
  if(input.userHint&&input.userHint!==id)return retry('Billing customer and host metadata disagree');
  const token=crypto.randomUUID(),started=clock();
  const acquired=await db.prepare(
    'INSERT INTO pkr_billing_lifecycle_locks(user_id,token,lease_until) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,lease_until=excluded.lease_until WHERE pkr_billing_lifecycle_locks.lease_until<=?'
  ).bind(id,token,started+leaseSeconds,started).run();
  if(acquired.meta.changes!==1)return retry('Subscription reconciliation already running; retry delivery');
  try{
    if(await receipt(db,input.id))return 'duplicate';
    const host=await readHost(db,id);
    if(!host||host.stripe_customer_id!==input.customer)return retry('Host mapping changed; retry delivery');
    const next=await compute(host,input,stripe,prices,live,clock());
    const at=clock();
    // The receipt is the commit fence. Both writes are guarded by the same
    // lease token and by the user snapshot, including any operator changes.
    const record=db.prepare(
      'INSERT OR IGNORE INTO pkr_billing_event_receipts(event_id,user_id,event_type,processed_at,lease_token) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pkr_billing_lifecycle_locks WHERE user_id=? AND token=? AND lease_until>?) AND EXISTS(SELECT 1 FROM users WHERE id=? AND plan IS ? AND stripe_customer_id IS ? AND stripe_subscription_id IS ? AND plan_expires_at IS ?)'
    ).bind(input.id,id,input.type,at,token,id,token,at,id,host.plan,host.stripe_customer_id,host.stripe_subscription_id,host.plan_expires_at);
    const update=db.prepare(
      "UPDATE users SET plan=?,stripe_subscription_id=?,plan_expires_at=? WHERE id=? AND plan<>'lifetime' AND EXISTS(SELECT 1 FROM pkr_billing_event_receipts WHERE event_id=? AND user_id=? AND lease_token=?)"
    ).bind(next.plan,next.subscription,next.expires,id,input.id,id,token);
    const results=await db.batch([record,update]);
    if(results[0]?.meta.changes!==1)return retry('Subscription state or reconciliation lease changed; retry delivery');
    return 'processed';
  }finally{
    await db.prepare('DELETE FROM pkr_billing_lifecycle_locks WHERE user_id=? AND token=?').bind(id,token).run();
  }
}
