/** Direct PKR merchant billing only. No player money, Connect or transfers. */
import type {Env} from './types';
import {legalLaunchApproved} from './legal-release';
import {isConfiguredAudPrice,type PaidPlan} from './billing-entitlement';

export type StripeRequest=(path:string,method?:'GET'|'POST',body?:Record<string,string>,idempotencyKey?:string)=>Promise<any>;
export const LIVE_FRONTEND='https://mypkr.app';
export const validId=(value:unknown,prefix:string):value is string=>
  typeof value==='string'&&value.startsWith(prefix)&&/^[a-zA-Z0-9_]+$/.test(value)&&value.length>prefix.length&&value.length<256;
export const stripeId=(value:any):string|null=>typeof value==='string'?value:typeof value?.id==='string'?value.id:null;

export function liveBillingConfigured(env:Env):boolean{
  return env.PKR_ENV==='production'&&env.FRONTEND_URL===LIVE_FRONTEND&&
    /^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY||'');
}
export function newCheckoutConfigured(env:Env):boolean{
  // A routine deploy cannot carry the previous version's paid-acquisition approval forward.
  return liveBillingConfigured(env)&&legalLaunchApproved(env)&&env.PKR_STRIPE_NEW_CHECKOUT_V1==='1'&&
    /^[a-f0-9]{40}$/.test(env.PKR_RELEASE_COMMIT||'')&&env.PKR_COMMERCIAL_APPROVED_COMMIT===env.PKR_RELEASE_COMMIT&&
    validId(env.PKR_STRIPE_ACCOUNT_ID,'acct_')&&
    validId(env.STRIPE_PRICE_STARTER,'price_')&&validId(env.STRIPE_PRICE_PRO,'price_')&&
    env.STRIPE_PRICE_STARTER!==env.STRIPE_PRICE_PRO&&
    /^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||'')&&
    env.PKR_STRIPE_FINANCIAL_POLICY_APPROVED==='1'&&
    ((env.PKR_STRIPE_TAX_MODE==='not_registered'&&!env.PKR_STRIPE_GST_RATE_ID)||
     (env.PKR_STRIPE_TAX_MODE==='au_gst_inclusive'&&validId(env.PKR_STRIPE_GST_RATE_ID,'txr_')));
}
export class BillingBlocked extends Error{
  constructor(readonly code:string,readonly status:409|503,message:string){super(message);}
}
export const blocked=(code:string,message:string):never=>{throw new BillingBlocked(code,409,message);};
export const unavailable=(message:string):never=>{throw new BillingBlocked('BILLING_UNAVAILABLE',503,message);};

export function stripeClient(env:Env):StripeRequest{
  return async(path,method='GET',body,idempotencyKey)=>{
    if(!liveBillingConfigured(env))return unavailable('Live PKR billing is not configured.');
    if(!path.startsWith('/')||path.startsWith('//')||path.includes('://'))throw Error('Invalid Stripe resource path');
    const headers:Record<string,string>={
      Authorization:'Bearer '+env.STRIPE_SECRET_KEY,
      'Content-Type':'application/x-www-form-urlencoded',
    };
    if(idempotencyKey)headers['Idempotency-Key']=idempotencyKey;
    const response=await fetch('https://api.stripe.com/v1'+path,{
      method,headers,body:body?new URLSearchParams(body).toString():undefined,
      redirect:'error',signal:AbortSignal.timeout(20000),
    });
    if(!response.ok)throw Error('Stripe request failed'); // never return provider payloads or secret values
    return response.json();
  };
}
export async function requireMerchant(env:Env,stripe:StripeRequest){
  if(!validId(env.PKR_STRIPE_ACCOUNT_ID,'acct_'))return unavailable('PKR merchant has not been verified.');
  const account=await stripe('/account');
  if(account?.id!==env.PKR_STRIPE_ACCOUNT_ID||account.country!=='AU'||
     account.charges_enabled!==true||account.details_submitted!==true)
    return unavailable('PKR merchant is not ready for subscription billing.');
}
export function requirePrice(price:any,priceId:string,plan:PaidPlan){
  if(price?.id!==priceId||price.livemode!==true||price.tax_behavior!=='inclusive'||!isConfiguredAudPrice(price,plan))
    return unavailable('Subscription pricing is not configured for the advertised AUD monthly plan.');
}
export function requireCustomer(customer:any,id:string,userId:string){
  if(!validId(id,'cus_')||customer?.id!==id||customer.deleted===true||
    customer.livemode!==true||customer.metadata?.pkr_user_id!==userId)
    return unavailable('Subscription customer could not be verified. Contact support.');
}
export function providerUrl(value:unknown,hostname:string):string{
  if(typeof value!=='string')return unavailable('Billing provider did not return a secure URL.');
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.hostname!==hostname||url.port||url.username||url.password)
      return unavailable('Billing provider did not return the expected secure URL.');
    return value;
  }catch{return unavailable('Billing provider did not return a secure URL.');}
}
export function terminalSubscription(status:unknown):boolean{return status==='canceled'||status==='incomplete_expired';}
export function verifiedList(value:any):any[]{
  if(value?.object!=='list'||!Array.isArray(value.data)||value.has_more!==false)
    return unavailable('Billing history needs review before another subscription can be opened.');
  return value.data;
}
export async function customerSubscriptions(stripe:StripeRequest,customer:string,knownSubscription:string|null){
  const rows=verifiedList(await stripe('/subscriptions?'+new URLSearchParams({customer,status:'all',limit:'100'})));
  if(rows.some(s=>!validId(s?.id,'sub_')||stripeId(s.customer)!==customer||s.livemode!==true||typeof s.status!=='string'))
    return unavailable('Subscription history could not be verified.');
  if(knownSubscription&&!rows.some(s=>s.id===knownSubscription))
    return unavailable('Existing subscription could not be reconciled. Contact support.');
  if(rows.some(s=>!terminalSubscription(s.status)))
    return blocked('ALREADY_SUBSCRIBED','A subscription already exists. Use Manage Subscription to update it.');
  return rows;
}
