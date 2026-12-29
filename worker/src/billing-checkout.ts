/** One durable checkout attempt per host, including concurrent/retried requests.
 * A session is reused until Stripe proves it expired or its subscription ended.
 * Never issue a second payment link based on local timeout alone.
 */
import type {Env} from './types';
import {acceptsCurrentTerms,legalMetadata,verifiedLegalMetadata} from './legal-release';
import {HOST_PRICES,type PaidPlan} from './billing-entitlement';
import {blocked,unavailable,validId,stripeId,providerUrl,requireCustomer,requireMerchant,
  requirePrice,customerSubscriptions,newCheckoutConfigured,verifiedList,terminalSubscription,
  type StripeRequest} from './billing-stripe';

type Host={id:string;email:string;name:string;plan:string;stripe_customer_id:string|null;stripe_subscription_id:string|null};
type Attempt={user_id:string;attempt_id:string;plan:PaidPlan;price_id:string;customer_id:string;created_at:number;session_id:string|null};
const MAX_RETRY_SECONDS=20*3600; // inside Stripe's minimum idempotency retention window
const nowSeconds=()=>Math.floor(Date.now()/1000);
export async function readHost(db:D1Database,id:string):Promise<Host|null>{
  return db.prepare('SELECT id,email,name,plan,stripe_customer_id,stripe_subscription_id FROM users WHERE id=?').bind(id).first<Host>();
}
async function findAttempt(db:D1Database,id:string){
  return db.prepare('SELECT user_id,attempt_id,plan,price_id,customer_id,created_at,session_id FROM pkr_billing_checkout_attempts WHERE user_id=?').bind(id).first<Attempt>();
}
function verifySession(session:any,attempt:Attempt){
  if(!validId(session?.id,'cs_')||session.livemode!==true||session.mode!=='subscription'||
      stripeId(session.customer)!==attempt.customer_id||session.metadata?.pkr_user_id!==attempt.user_id||
      session.metadata?.pkr_attempt_id!==attempt.attempt_id||session.metadata?.plan!==attempt.plan||
      (attempt.session_id&&session.id!==attempt.session_id))
    return unavailable('Existing checkout session could not be verified.');
}
async function saveSession(db:D1Database,attempt:Attempt,session:any){
  verifySession(session,attempt);
  const result=await db.prepare(
    'UPDATE pkr_billing_checkout_attempts SET session_id=? WHERE user_id=? AND attempt_id=? AND (session_id IS NULL OR session_id=?)'
  ).bind(session.id,attempt.user_id,attempt.attempt_id,session.id).run();
  if(result.meta.changes!==1)return blocked('CHECKOUT_CONFLICT','Checkout changed. Refresh your subscription status.');
  return providerUrl(session.url,'checkout.stripe.com');
}
function openSession(session:any,attempt:Attempt,plan:PaidPlan,env:Env){
  verifySession(session,attempt);
  if(session.status!=='open')return blocked('CHECKOUT_PENDING','Your previous checkout needs review. Refresh your subscription status.');
  if(attempt.plan!==plan)return blocked('CHECKOUT_PENDING','Complete or let your existing checkout expire before selecting another plan.');
  const gross=HOST_PRICES[plan];
  const expectedTax=env.PKR_STRIPE_TAX_MODE==='au_gst_inclusive'?Math.round(gross/11):0;
  if(session.currency!=='aud'||session.amount_total!==gross||session.total_details?.amount_tax!==expectedTax||
    session.total_details?.amount_discount!==0||session.total_details?.amount_shipping!==0||
    !verifiedLegalMetadata(session.metadata)||
    session.metadata?.pkr_tax_mode!==env.PKR_STRIPE_TAX_MODE||
    session.metadata?.pkr_gst_rate!==(env.PKR_STRIPE_GST_RATE_ID||'none'))
    return unavailable('Checkout price or approved tax treatment differs. Contact support before paying.');
  return providerUrl(session.url,'checkout.stripe.com');
}
export async function createHostCheckout(env:Env,stripe:StripeRequest,userId:string,plan:PaidPlan,consent:unknown,now=nowSeconds()):Promise<string>{
  if(!newCheckoutConfigured(env))return unavailable('New PKR subscriptions are not enabled. Contact support.');
  if(!acceptsCurrentTerms(consent))return blocked('TERMS_REQUIRED','Review the current terms and confirm adult, lawful and recurring subscription use.');
  const db=env.DB;
  let host=await readHost(db,userId);
  if(!host)return unavailable('Host account could not be verified.');
  if(host.plan==='lifetime')return blocked('LIFETIME_ACCOUNT','Your lifetime hosting access does not require a subscription.');
  await requireMerchant(env,stripe);
  const priceId=plan==='starter'?env.STRIPE_PRICE_STARTER!:env.STRIPE_PRICE_PRO!;
  requirePrice(await stripe('/prices/'+encodeURIComponent(priceId)),priceId,plan);
  if(env.PKR_STRIPE_TAX_MODE==='au_gst_inclusive'){
    const rate=await stripe('/tax_rates/'+encodeURIComponent(env.PKR_STRIPE_GST_RATE_ID!));
    if(rate?.id!==env.PKR_STRIPE_GST_RATE_ID||rate.livemode!==true||rate.active!==true||
      rate.country!=='AU'||rate.inclusive!==true||rate.percentage!==10||rate.tax_type!=='gst'||rate.rate_type!=='percentage')
      return unavailable('Approved inclusive Australian GST rate could not be verified.');
  }

  let customerId=host.stripe_customer_id;
  if(!customerId){
    // A failed network response or concurrent first checkout reuses this key.
    const customer=await stripe('/customers','POST',{email:host.email,name:host.name,'metadata[pkr_user_id]':host.id},
      'pkr-customer-v1-'+host.id);
    customerId=stripeId(customer);
    if(!customerId)return unavailable('Billing customer creation could not be verified.');
    requireCustomer(customer,customerId,userId);
    await db.prepare("UPDATE users SET stripe_customer_id=? WHERE id=? AND stripe_customer_id IS NULL AND plan<>'lifetime'")
      .bind(customerId,userId).run();
    host=await readHost(db,userId);
    if(!host||host.plan==='lifetime'||host.stripe_customer_id!==customerId)
      return blocked('CHECKOUT_CONFLICT','Host billing changed. Refresh your subscription status.');
  }else{
    if(!validId(customerId,'cus_'))return unavailable('Existing billing customer could not be verified.');
    requireCustomer(await stripe('/customers/'+encodeURIComponent(customerId)),customerId,userId);
  }
  // A failed renewal or an incomplete subscription still belongs in the
  // existing customer portal, not in a second paid subscription.
  const subscriptions=await customerSubscriptions(stripe,customerId,host.stripe_subscription_id);
  for(let pass=0;pass<3;pass++){
    await db.prepare(
      'INSERT OR IGNORE INTO pkr_billing_checkout_attempts(user_id,attempt_id,plan,price_id,customer_id,created_at) VALUES(?,?,?,?,?,?)'
    ).bind(userId,crypto.randomUUID(),plan,priceId,customerId,now).run();
    const attempt=await findAttempt(db,userId);
    if(!attempt||attempt.customer_id!==customerId||!validId(attempt.price_id,'price_'))
      return unavailable('Existing checkout could not be reconciled.');
    if(attempt.session_id){
      if(!validId(attempt.session_id,'cs_'))return unavailable('Existing checkout could not be reconciled.');
      const session=await stripe('/checkout/sessions/'+encodeURIComponent(attempt.session_id));
      verifySession(session,attempt);
      if(session.status==='open')return openSession(session,attempt,plan,env);
      const ended=session.status==='complete'&&subscriptions.some(s=>s.id===stripeId(session.subscription)&&terminalSubscription(s.status));
      if(session.status!=='expired'&&!ended)
        return blocked('CHECKOUT_PENDING','Previous checkout has not been resolved. Refresh your subscription status.');
      // CAS prevents a concurrent old request removing a newer reservation.
      await db.prepare('DELETE FROM pkr_billing_checkout_attempts WHERE user_id=? AND attempt_id=? AND session_id=?')
        .bind(userId,attempt.attempt_id,attempt.session_id).run();
      continue;
    }
    // Recover a successfully created session after a dropped API response.
    const open=verifiedList(await stripe('/checkout/sessions?'+new URLSearchParams({customer:customerId,status:'open',limit:'100'})));
    if(open.length){
      if(open.length!==1||open[0].metadata?.pkr_attempt_id!==attempt.attempt_id)
        return blocked('CHECKOUT_PENDING','An earlier checkout is still open. Complete it or contact support.');
      openSession(open[0],attempt,plan,env);
      return saveSession(db,attempt,open[0]);
    }
    if(attempt.plan!==plan||attempt.price_id!==priceId)
      return blocked('CHECKOUT_PENDING','Another checkout is being prepared. Refresh before retrying.');
    if(!Number.isSafeInteger(attempt.created_at)||now<attempt.created_at||now-attempt.created_at>=MAX_RETRY_SECONDS)
      return blocked('CHECKOUT_REVIEW','An unresolved checkout requires support review before retrying.');
    const latest=await readHost(db,userId);
    if(!latest||latest.plan==='lifetime'||latest.stripe_customer_id!==customerId||latest.stripe_subscription_id!==host.stripe_subscription_id)
      return blocked('CHECKOUT_CONFLICT','Host billing changed. Refresh your subscription status.');
    // Every retry uses immutable reserved parameters and the same Stripe key.
    const session=await stripe('/checkout/sessions','POST',{
      customer:customerId,'line_items[0][price]':attempt.price_id,'line_items[0][quantity]':'1',
      mode:'subscription',success_url:'https://mypkr.app/dashboard?upgraded=1',
      cancel_url:'https://mypkr.app/dashboard?upgrade_cancelled=1',
      client_reference_id:userId,
      'subscription_data[metadata][pkr_user_id]':userId,
      'subscription_data[metadata][plan]':attempt.plan,
      'subscription_data[metadata][pkr_attempt_id]':attempt.attempt_id,
      'metadata[pkr_user_id]':userId,'metadata[plan]':attempt.plan,
      'metadata[pkr_attempt_id]':attempt.attempt_id,'payment_method_types[0]':'card',
      ...Object.fromEntries(Object.entries(legalMetadata).flatMap(([k,v])=>[[`metadata[${k}]`,v],[`subscription_data[metadata][${k}]`,v]])),
      'metadata[pkr_tax_mode]':env.PKR_STRIPE_TAX_MODE!,
      'metadata[pkr_gst_rate]':env.PKR_STRIPE_GST_RATE_ID||'none',
      'automatic_tax[enabled]':'false','adaptive_pricing[enabled]':'false','allow_promotion_codes':'false',
      'billing_address_collection':'required',
      ...(env.PKR_STRIPE_TAX_MODE==='au_gst_inclusive'?{'line_items[0][tax_rates][0]':env.PKR_STRIPE_GST_RATE_ID!}:{}),
    },'pkr-checkout-v1-'+attempt.attempt_id);
    openSession(session,attempt,plan,env);
    return saveSession(db,attempt,session);
  }
  return blocked('CHECKOUT_CONFLICT','Checkout changed. Refresh before retrying.');
}
