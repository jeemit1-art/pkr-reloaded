/**
 * Stripe-paid host entitlement. Never infer payment from a chosen plan,
 * a Stripe customer ID, or the existence of a Checkout Session.
 */
export type PaidPlan='starter'|'pro';
export const HOST_PRICES:Record<PaidPlan,number>={starter:999,pro:1999};

export function verifiedPaidSubscription(
  subscription:any,
  userId:string,
  customerId:string,
  priceIds:Record<PaidPlan,string|undefined>,
  now:number=Math.floor(Date.now()/1000),
):{plan:PaidPlan;periodEnd:number}|null{
  if(!subscription||subscription.status!=='active'||
     subscription.metadata?.pkr_user_id!==userId)return null;
  const customer=typeof subscription.customer==='string'
    ?subscription.customer:subscription.customer?.id;
  if(!customerId||customer!==customerId)return null;
  const items=subscription.items?.data;
  if(!Array.isArray(items)||items.length!==1)return null;
  const item=items[0],price=item?.price;
  if(priceIds.starter&&priceIds.starter===priceIds.pro)return null;
  const plan=(['starter','pro'] as PaidPlan[]).find(p=>priceIds[p]&&priceIds[p]===price?.id);
  if(!plan||price?.currency!=='aud'||price?.unit_amount!==HOST_PRICES[plan]||
     !monthlyTerms(price)||item.quantity!==1)return null;
  const invoice=subscription.latest_invoice;
  // Requires the expanded invoice, confirming a real successful payment.
  if(!invoice||typeof invoice!=='object'||invoice.status!=='paid'||
     !Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<=0)return null;
  const periodEnd=Number(item.current_period_end??subscription.current_period_end);
  if(!Number.isSafeInteger(periodEnd)||periodEnd<=now)return null;
  return {plan,periodEnd};
}

function monthlyTerms(price:any):boolean{
  return price?.type==='recurring'&&price.billing_scheme==='per_unit'&&price.recurring?.interval==='month'&&
    price.recurring.interval_count===1&&price.recurring.usage_type==='licensed'&&
    price.recurring.trial_period_days==null&&price.custom_unit_amount==null&&price.transform_quantity==null;
}

export function isConfiguredAudPrice(price:any,plan:PaidPlan):boolean{
  return !!price&&price.active===true&&price.currency==='aud'&&
    price.unit_amount===HOST_PRICES[plan]&&
    monthlyTerms(price);
}

/** One effective host access calculation for web, native and API guards.
 * Expiration is computed on reads, never persisted by an unauthoritative GET.
 */
export function effectiveHostAccess(user:{plan:string;stripe_subscription_id:string|null;plan_expires_at:number|null},now:number){
  const paid=(user.plan==='starter'||user.plan==='pro')&&
    typeof user.stripe_subscription_id==='string'&&/^sub_[A-Za-z0-9_]+$/.test(user.stripe_subscription_id)&&
    Number.isSafeInteger(user.plan_expires_at)&&Number(user.plan_expires_at)>now;
  const plan:PaidPlan|'trial'|'lifetime'=user.plan==='lifetime'?'lifetime':paid?user.plan as PaidPlan:'trial';
  const premium=plan==='pro'||plan==='lifetime';
  return {plan,is_active:plan!=='trial',max_groups:premium?null:1,max_seats:premium?15:9};
}
