// Read-only configuration verification. No customer or payment writes.
import {pathToFileURL} from 'node:url';
const LIVE='https://pkr-reloaded-worker.jeemit1.workers.dev/billing/webhook';
const EVENTS=['checkout.session.completed','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed'];
const require=(value,message)=>{if(!value)throw new Error(message);};
const valid=(v,prefix)=>typeof v==='string'&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v)&&v.length>prefix.length;
function list(value){
  require(value?.object==='list'&&Array.isArray(value.data)&&value.has_more===false,'Configuration list incomplete; review manually');
  return value.data;
}
export function loadConfig(env){
  const mode=env.PKR_STRIPE_VERIFY_MODE;
  require(mode==='live'||mode==='test','Select explicit live or test verification mode');
  require(valid(env.PKR_STRIPE_ACCOUNT_ID,'acct_'),'Approved PKR merchant account ID required');
  require(typeof env.STRIPE_SECRET_KEY==='string'&&new RegExp('^(sk|rk)_'+mode+'_').test(env.STRIPE_SECRET_KEY),'Stripe key mode mismatch');
  const starter=env.STRIPE_PRICE_STARTER,pro=env.STRIPE_PRICE_PRO;
  require(valid(starter,'price_')&&valid(pro,'price_')&&starter!==pro,'Distinct Starter and Pro prices required');
  const taxMode=env.PKR_STRIPE_TAX_MODE,gstRate=env.PKR_STRIPE_GST_RATE_ID;
  require((taxMode==='not_registered'&&!gstRate)||(taxMode==='au_gst_inclusive'&&valid(gstRate,'txr_')),'Explicit GST mode and rate configuration required');
  const webhook=env.PKR_STRIPE_EXPECTED_WEBHOOK_URL;
  let url;try{url=new URL(webhook);}catch{throw Error('Explicit expected webhook URL required');}
  require(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/billing/webhook','Invalid expected webhook URL');
  if(mode==='live')require(webhook===LIVE,'Unexpected live webhook URL');
  else require(webhook!==LIVE&&url.hostname!=='pkr-reloaded-worker-staging.jeemit1.workers.dev',
    'Test billing requires a separate approved endpoint, not production or offline staging');
  return {mode,accountId:env.PKR_STRIPE_ACCOUNT_ID,key:env.STRIPE_SECRET_KEY,starter,pro,webhook,taxMode,gstRate};
}
export async function verify(config,request){
  const live=config.mode==='live';
  const account=await request('/account');
  require(account?.id===config.accountId&&account.country==='AU','Wrong merchant or merchant country');
  if(live)require(account.charges_enabled===true&&account.details_submitted===true,'Live merchant onboarding incomplete');
  for(const [id,cents] of [[config.starter,999],[config.pro,1999]]){
    const p=await request('/prices/'+encodeURIComponent(id)+'?expand%5B%5D=product');
    require(p?.id===id&&p.active===true&&p.livemode===live&&p.currency==='aud'&&p.unit_amount===cents&&p.tax_behavior==='inclusive'&&
      p.type==='recurring'&&p.billing_scheme==='per_unit'&&p.recurring?.interval==='month'&&p.recurring.interval_count===1&&
      p.recurring.usage_type==='licensed'&&p.recurring.trial_period_days==null&&p.custom_unit_amount==null&&
      p.transform_quantity==null&&p.product?.active===true&&p.product.livemode===live,'Subscription price or product does not match reviewed AUD monthly plan');
  }
  if(config.taxMode==='au_gst_inclusive'){
    const rate=await request('/tax_rates/'+encodeURIComponent(config.gstRate));
    require(rate?.id===config.gstRate&&rate.livemode===live&&rate.active===true&&rate.country==='AU'&&rate.inclusive===true&&rate.percentage===10&&rate.tax_type==='gst'&&rate.rate_type==='percentage','Approved inclusive GST rate configuration mismatch');
  }
  const endpoints=list(await request('/webhook_endpoints?limit=100')).filter(e=>e.url===config.webhook&&e.livemode===live&&e.status==='enabled');
  require(endpoints.length===1,'Exactly one enabled PKR webhook endpoint required');
  const events=endpoints[0].enabled_events;
  require(Array.isArray(events)&&(events.includes('*')||EVENTS.every(e=>events.includes(e))),'Required webhook events missing');
  const portals=list(await request('/billing_portal/configurations?active=true&is_default=true&limit=100')).filter(p=>p.active&&p.is_default&&p.livemode===live);
  require(portals.length===1,'Default active customer portal missing');
  const f=portals[0].features||{};
  require(f.subscription_cancel?.enabled===true&&f.invoice_history?.enabled===true&&f.payment_method_update?.enabled===true,'Portal cancellation, invoice history or payment-method update missing');
  require(f.subscription_cancel?.mode==='at_period_end'&&f.subscription_cancel?.proration_behavior==='none'&&f.subscription_update?.enabled===false,'Launch portal requires paid-period cancellation and no unreviewed plan changes');
  return {mode:config.mode,merchantIdentityVerified:true,audMonthlyPricesVerified:true,webhookEventConfigurationVerified:true,
    customerPortalConfigurationVerified:true,configuredTaxModeVerified:true,merchantPolicyApprovalVerified:false,taxAndInvoicePolicyVerified:false,
    actualWebhookDeliveryVerified:false,actualSandboxLifecycleVerified:false};
}
export async function main(env=process.env,fetchFn=fetch){
  const c=loadConfig(env);
  return verify(c,async path=>{
    require(path.startsWith('/')&&!path.startsWith('//')&&!path.includes('://'),'Invalid Stripe read path');
    try{const r=await fetchFn('https://api.stripe.com/v1'+path,{method:'GET',
      headers:{Authorization:'Bearer '+c.key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(20000)});
      if(!r.ok)throw Error();return await r.json();}
    catch{throw Error('Stripe read-only configuration request failed');}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await main(),null,2));}
  catch(e){console.error('PKR Stripe verification stopped: '+(e instanceof Error?e.message:'Unknown verification error'));process.exitCode=1;}
}
