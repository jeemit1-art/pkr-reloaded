// worker/src/routes/billing.ts
// Handles Stripe subscription checkout, webhooks, and customer portal
import { Hono } from 'hono';
import { Env, User } from '../types';
import { authMiddleware,freeFirstGameEligible } from '../middleware';
import {verifiedPaidSubscription,type PaidPlan} from '../billing-entitlement';
import {createHostCheckout,readHost} from '../billing-checkout';
import {BillingBlocked,liveBillingConfigured,newCheckoutConfigured,stripeClient,requireCustomer,providerUrl,stripeId,validId} from '../billing-stripe';

const billing = new Hono<{ Bindings: Env }>();

// Billing is for PKR's own software subscription only. Staging remains
// payment-disabled; new production checkouts require explicit launch approval.
// ── GET /billing/plan — current plan status for logged-in user ────────────────
billing.get('/plan', authMiddleware, async (c) => {
  const user = await c.env.DB.prepare(
    'SELECT id, email, name, plan, trial_started_at, plan_expires_at, stripe_customer_id, stripe_subscription_id FROM users WHERE id=?'
  ).bind(c.get('userId')).first<User>();
  if (!user) return c.json({ error: 'Not found' }, 404);

  const now = Math.floor(Date.now() / 1000);

  // Initialise trial_started_at on first call if not set
  if (!user.trial_started_at) {
    await c.env.DB.prepare('UPDATE users SET trial_started_at=? WHERE id=?').bind(now, user.id).run();
    user.trial_started_at = now;
  }

  const TRIAL_DAYS = 5;
  const trialEnd = user.trial_started_at + TRIAL_DAYS * 86400;
  const trialActive = false; // No complimentary hosting access.
  const trialDaysLeft = 0;

  // Check if a paid plan has expired
  let effectivePlan = user.plan;
  if ((user.plan === 'starter' || user.plan === 'pro') && user.plan_expires_at && user.plan_expires_at < now) {
    effectivePlan = 'trial';
    await c.env.DB.prepare('UPDATE users SET plan=? WHERE id=?').bind('trial', user.id).run();
  }

  const paid=(effectivePlan==='starter'||effectivePlan==='pro')&&
    !!user.stripe_subscription_id?.startsWith('sub_')&&
    Number.isSafeInteger(user.plan_expires_at)&&Number(user.plan_expires_at)>now;
  const isActive=effectivePlan==='lifetime'||paid;
  const freeAvailable=!isActive&&await freeFirstGameEligible(c.env.DB,user.id,c.env.PKR_FREE_FIRST_GAME_V1==='1');
  const priorFree=!isActive&&c.env.PKR_FREE_FIRST_GAME_V1==='1'&&!freeAvailable
    ?await c.env.DB.prepare(
      'SELECT g.status FROM host_free_first_games h JOIN games g ON g.id=h.game_id WHERE h.host_id=? LIMIT 1'
    ).bind(user.id).first<{status:string}>():null;
  const freeGameInProgress=!!priorFree&&['scheduled','lobby','active'].includes(priorFree.status);

  return c.json({
    plan: effectivePlan,
    trial_active: trialActive,
    trial_days_left: trialDaysLeft,
    trial_end: trialEnd,
    plan_expires_at: user.plan_expires_at,
    is_active: isActive||freeAvailable,
    free_game_available:freeAvailable,
    free_game_in_progress:freeGameInProgress,
    has_payment: !!user.stripe_customer_id&&!!user.stripe_subscription_id,
    new_checkout_available: newCheckoutConfigured(c.env)&&effectivePlan!=='lifetime',
    // What this plan allows:
    max_groups: effectivePlan === 'pro' || effectivePlan === 'lifetime' ? null : 1,
    max_seats: effectivePlan === 'pro' || effectivePlan === 'lifetime' ? 15 : 9,
  });
});

// ── POST /billing/checkout — create Stripe Checkout session ──────────────────
billing.post('/checkout',authMiddleware,async(c)=>{
  const input=await c.req.json().catch(()=>null) as {plan?:unknown}|null;
  const plan=input?.plan;
  if(plan!=='starter'&&plan!=='pro')return c.json({error:'Invalid plan'},400);
  if(!newCheckoutConfigured(c.env))return c.json({error:'New PKR subscriptions are not enabled. Contact support.',code:'BILLING_UNAVAILABLE'},503);
  try{
    const url=await createHostCheckout(c.env,stripeClient(c.env),c.get('userId'),plan);
    return c.json({url});
  }catch(error){
    if(error instanceof BillingBlocked)return c.json({error:error.message,code:error.code},error.status);
    return c.json({error:'Checkout could not be verified. Refresh your saved status before retrying.',code:'BILLING_UNAVAILABLE'},503);
  }
});

// Existing subscribers can still manage or cancel independently of the new-checkout gate.
billing.post('/portal',authMiddleware,async(c)=>{
  if(!liveBillingConfigured(c.env))return c.json({error:'Live PKR billing is not configured.'},503);
  try{
    const userId=c.get('userId');
    const user=await readHost(c.env.DB,userId);
    const customer=user?.stripe_customer_id;
    if(!validId(customer,'cus_'))return c.json({error:'No subscription found'},404);
    const stripe=stripeClient(c.env);
    if(c.env.PKR_STRIPE_ACCOUNT_ID){
      const account=await stripe('/account');
      if(account?.id!==c.env.PKR_STRIPE_ACCOUNT_ID)return c.json({error:'PKR merchant could not be verified.'},503);
    }
    requireCustomer(await stripe('/customers/'+encodeURIComponent(customer)),customer,userId);
    const session=await stripe('/billing_portal/sessions','POST',{customer,return_url:'https://mypkr.app/dashboard'});
    return c.json({url:providerUrl(session?.url,'billing.stripe.com')});
  }catch{
    return c.json({error:'Subscription management is temporarily unavailable. Contact support.'},503);
  }
});

// ── POST /billing/webhook — Stripe sends events here ─────────────────────────
// Set this URL in Stripe Dashboard → Webhooks → Add endpoint:
//   https://pkr-reloaded-worker.jeemit1.workers.dev/billing/webhook
// Events to listen for: checkout.session.completed, customer.subscription.updated,
//   customer.subscription.deleted, invoice.payment_failed
billing.post('/webhook', async (c) => {
  if(!liveBillingConfigured(c.env))return c.json({error:'Live PKR billing is not configured.'},503);
  const body = await c.req.text();
  const sig = c.req.header('stripe-signature');
  if (!sig) return c.json({ error: 'No signature' }, 400);

  // Verify webhook signature using Stripe's algorithm
  const valid = await verifyStripeSignature(body, sig, c.env.STRIPE_WEBHOOK_SECRET);
  if (!valid) return c.json({ error: 'Invalid signature' }, 400);

  let event:{id?:string;type:string;livemode?:boolean;account?:string;data:{object:any}};
  try{event=JSON.parse(body);}catch{return c.json({error:'Invalid webhook payload'},400);}
  if(!validId(event?.id,'evt_')||event.livemode!==true||typeof event.type!=='string'||
     !event.data?.object||typeof event.data.object!=='object'||event.account)
    return c.json({error:'Invalid direct live webhook event'},400);
  const stripe=stripeClient(c.env);
  if(c.env.PKR_STRIPE_ACCOUNT_ID){
    const account=await stripe('/account');
    if(account?.id!==c.env.PKR_STRIPE_ACCOUNT_ID)return c.json({error:'PKR merchant could not be verified.'},503);
  }
  const now=Math.floor(Date.now()/1000);
  const priceIds:Record<PaidPlan,string|undefined>={
    starter:c.env.STRIPE_PRICE_STARTER,pro:c.env.STRIPE_PRICE_PRO,
  };

  async function refreshSubscription(userId:string,subId:string,allowNew=false,customerFromCheckout?:string){
    const user=await c.env.DB.prepare(
      'SELECT stripe_customer_id,stripe_subscription_id,plan FROM users WHERE id=?'
    ).bind(userId).first<{stripe_customer_id:string|null;stripe_subscription_id:string|null;plan:string}>();
    if(!validId(subId,'sub_')||!user?.stripe_customer_id||user.plan==='lifetime')return;
    if(customerFromCheckout&&customerFromCheckout!==user.stripe_customer_id)return;
    if(!allowNew&&user.stripe_subscription_id!==subId)return;
    const actual=await stripe('/subscriptions/'+encodeURIComponent(subId)+'?expand%5B%5D=latest_invoice');
    // Stripe's current record is authoritative; delayed/replayed webhook bodies
    // cannot reactivate a canceled or unpaid subscription.
    if(actual?.id!==subId||actual.livemode!==true||stripeId(actual.customer)!==user.stripe_customer_id||
        actual.metadata?.pkr_user_id!==userId)
      throw new Error('Stripe subscription identity or live mode could not be verified');
    const entitlement=verifiedPaidSubscription(
      actual,userId,user.stripe_customer_id,priceIds,now
    );
    if(entitlement){
      if(allowNew&&user.stripe_subscription_id&&user.stripe_subscription_id!==subId){
        // A delayed Checkout event cannot replace a newer paid subscription.
        const previous=await stripe('/subscriptions/'+encodeURIComponent(user.stripe_subscription_id));
        // Do not replace a non-terminal previous subscription even if a second
        // Checkout event arrives; the duplicate must be resolved with support.
        if(previous?.id!==user.stripe_subscription_id||previous.livemode!==true||
           stripeId(previous.customer)!==user.stripe_customer_id||
           !['canceled','incomplete_expired'].includes(previous.status)||
           Number(previous.created)>=Number(actual.created))return;
      }
      await c.env.DB.prepare(
        "UPDATE users SET plan=?,plan_expires_at=?,stripe_subscription_id=? WHERE id=? AND stripe_customer_id=? AND stripe_subscription_id IS ? AND plan<>'lifetime'"
      ).bind(entitlement.plan,entitlement.periodEnd,subId,userId,user.stripe_customer_id,user.stripe_subscription_id).run();
    }else if(!allowNew&&user.stripe_subscription_id===subId){
      await c.env.DB.prepare(
        "UPDATE users SET plan='trial',plan_expires_at=? WHERE id=? AND stripe_subscription_id=? AND stripe_customer_id=? AND plan<>'lifetime'"
      ).bind(now-1,userId,subId,user.stripe_customer_id).run();
    }
  }

  switch(event.type){
    case 'checkout.session.completed':{
      const session=event.data.object;
      if(session.mode!=='subscription'||session.payment_status!=='paid'||session.livemode!==true)break;
      const userId=session.metadata?.pkr_user_id;
      const subId=typeof session.subscription==='string'?session.subscription:session.subscription?.id;
      const customer=typeof session.customer==='string'?session.customer:session.customer?.id;
      if(userId&&subId&&customer)
        await refreshSubscription(userId,subId,true,customer);
      break;
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.created':{
      const sub=event.data.object;
      if(sub.metadata?.pkr_user_id&&sub.id)
        await refreshSubscription(sub.metadata.pkr_user_id,sub.id);
      break;
    }
    case 'customer.subscription.deleted':{
      const sub=event.data.object;
      const customer=stripeId(sub.customer);
      if(sub.metadata?.pkr_user_id&&validId(sub.id,'sub_')&&validId(customer,'cus_')&&sub.livemode===true)
        await c.env.DB.prepare(
          "UPDATE users SET plan='trial',stripe_subscription_id=NULL,plan_expires_at=NULL WHERE id=? AND stripe_subscription_id=? AND stripe_customer_id=? AND plan<>'lifetime'"
        ).bind(sub.metadata.pkr_user_id,sub.id,customer).run();
      break;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed':{
      const invoice=event.data.object;
      const subId=invoice.subscription||invoice.parent?.subscription_details?.subscription;
      const id=typeof subId==='string'?subId:subId?.id;
      if(id){
        const current=await c.env.DB.prepare(
          'SELECT id FROM users WHERE stripe_subscription_id=?'
        ).bind(id).first<{id:string}>();
        if(current)await refreshSubscription(current.id,id);
      }
      break;
    }
  }

  return c.json({ ok: true });
});

// ── Stripe webhook signature verification ─────────────────────────────────────
/**
 * Validate the raw Stripe webhook body, with Stripe's 300-second freshness
 * tolerance and cryptographic HMAC verification (instead of a string equality
 * comparison). Accept multiple v1 signatures to support secret rotation.
 *
 * This only authenticates a delivery. Persistent event-ID deduplication and
 * subscription-state ordering require a separate transactional work item.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<boolean> {
  try {
    if (!secret || !header) return false;
    let timestampString = '';
    const signatures: string[] = [];
    for (const part of header.split(',')) {
      const separator = part.indexOf('=');
      if (separator === -1) continue;
      const name = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      if (name === 't') timestampString = value;
      if (name === 'v1') signatures.push(value);
    }
    if (!/^\d{1,12}$/.test(timestampString) || signatures.length === 0) return false;
    const timestamp = Number(timestampString);
    const nowSeconds = Math.floor(nowMs / 1000);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 ||
        !Number.isSafeInteger(nowSeconds) || Math.abs(nowSeconds - timestamp) > 300) {
      return false;
    }

    const signed = new TextEncoder().encode(timestampString + '.' + payload);
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    for (const signature of signatures) {
      if (!/^[0-9a-f]{64}$/i.test(signature)) continue;
      const bytes = Uint8Array.from(signature.match(/.{2}/g)!, x => Number.parseInt(x, 16));
      if (await crypto.subtle.verify('HMAC', key, bytes, signed)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export default billing;
