import assert from 'node:assert/strict';
import {loadConfig,verify,main} from './verify-stripe-launch.mjs';
const env={PKR_STRIPE_TAX_MODE:'not_registered',PKR_STRIPE_VERIFY_MODE:'live',PKR_STRIPE_ACCOUNT_ID:'acct_synthetic',STRIPE_SECRET_KEY:'rk_live_synthetic',
  STRIPE_PRICE_STARTER:'price_starter',STRIPE_PRICE_PRO:'price_pro',PKR_STRIPE_EXPECTED_WEBHOOK_URL:'https://pkr-reloaded-worker.jeemit1.workers.dev/billing/webhook'};
const c=loadConfig(env);
const list=data=>({object:'list',data,has_more:false});
function response(path){
  if(path==='/account')return {id:c.accountId,country:'AU',charges_enabled:true,details_submitted:true};
  if(path.startsWith('/prices/')){const id=path.split('/').pop().split('?')[0];return {id,active:true,livemode:true,currency:'aud',unit_amount:id===c.starter?999:1999,tax_behavior:'inclusive',
    type:'recurring',billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'},product:{active:true,livemode:true}};}
  if(path.startsWith('/webhook_endpoints?'))return list([{url:c.webhook,livemode:true,status:'enabled',enabled_events:['*']}]);
  if(path.startsWith('/billing_portal/configurations?'))return list([{active:true,is_default:true,livemode:true,features:{subscription_cancel:{enabled:true,mode:'at_period_end',proration_behavior:'none'},subscription_update:{enabled:false},invoice_history:{enabled:true},payment_method_update:{enabled:true}}}]);
  throw Error('Unexpected synthetic request');
}
const r=await verify(c,async p=>response(p));
assert.equal(r.audMonthlyPricesVerified,true);assert.equal(r.actualSandboxLifecycleVerified,false);
for(const patch of [{PKR_STRIPE_VERIFY_MODE:'test'},{STRIPE_SECRET_KEY:'sk_test_fake'},{STRIPE_PRICE_PRO:env.STRIPE_PRICE_STARTER},{PKR_STRIPE_EXPECTED_WEBHOOK_URL:'https://wrong.invalid/billing/webhook'}])assert.throws(()=>loadConfig({...env,...patch}));
for(const change of [(p,v)=>p==='/account'?{...v,id:'acct_wrong'}:v,(p,v)=>p.startsWith('/prices/')?{...v,currency:'usd'}:v,
  (p,v)=>p.startsWith('/prices/')?{...v,recurring:{...v.recurring,interval_count:3}}:v,
  (p,v)=>p.startsWith('/webhook_endpoints?')?{...v,data:[]}:v,(p,v)=>p.startsWith('/billing_portal/configurations?')?{...v,has_more:true}:v])
  await assert.rejects(verify(c,async p=>change(p,response(p))));
let calls=0;
await main(env,async(url,options)=>{calls++;assert.equal(options.method,'GET');assert.equal(options.redirect,'error');return new Response(JSON.stringify(response(url.slice('https://api.stripe.com/v1'.length))));});
assert.equal(calls,5);
const gst=loadConfig({...env,PKR_STRIPE_TAX_MODE:'au_gst_inclusive',PKR_STRIPE_GST_RATE_ID:'txr_synthetic'});
const rate={id:'txr_synthetic',livemode:true,active:true,country:'AU',inclusive:true,percentage:10,tax_type:'gst',rate_type:'percentage'};
assert.equal((await verify(gst,async p=>p==='/tax_rates/txr_synthetic'?rate:response(p))).configuredTaxModeVerified,true);
await assert.rejects(verify(gst,async p=>p==='/tax_rates/txr_synthetic'?{...rate,inclusive:false}:response(p)));
assert.throws(()=>loadConfig({...env,PKR_STRIPE_TAX_MODE:undefined}));console.log('PASS read-only merchant identity, mode, AUD prices, webhook events and portal configuration');
