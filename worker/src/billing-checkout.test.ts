import {describe,it,expect,vi} from 'vitest';
import type {Env} from './types';
import {LEGAL_VERSION,legalMetadata} from './legal-release';
const consent={version:LEGAL_VERSION,adult:true,lawfulUse:true,recurringPayment:true};
import {createHostCheckout} from './billing-checkout';
import {newCheckoutConfigured,providerUrl,type StripeRequest} from './billing-stripe';

const NOW=1800000000;
const ids={account:'acct_synthetic_pkr',starter:'price_synthetic_starter',pro:'price_synthetic_pro',customer:'cus_synthetic',user:'host_synthetic'};
const list=(data:any[])=>({object:'list',data,has_more:false});
function fixture(){
  const host={id:ids.user,email:'fictional@invalid.test',name:'Synthetic',plan:'trial',
    stripe_customer_id:ids.customer as string|null,stripe_subscription_id:null as string|null};
  let attempt:any=null,session:any=null;
  const subscriptions:any[]=[];
  const customers=new Map<string,any>(),keys=new Map<string,any>();
  let customerCreates=0,sessionCreates=0,dropResponse=false,accountId=ids.account;
  const DB={prepare(sql:string){return {bind(...v:any[]){return {
    async first(){
      if(sql.startsWith('SELECT id,email,name,plan'))return v[0]===host.id?{...host}:null;
      if(sql.startsWith('SELECT user_id,attempt_id'))return attempt?{...attempt}:null;
      throw Error('Unexpected SQL read');
    },
    async run(){
      let changes=0;
      if(sql.startsWith('UPDATE users SET stripe_customer_id=')){
        if(host.stripe_customer_id===null&&host.plan!=='lifetime'){host.stripe_customer_id=v[0];changes=1;}
      }else if(sql.startsWith('INSERT OR IGNORE INTO pkr_billing_checkout_attempts')){
        if(!attempt){const [user_id,attempt_id,plan,price_id,customer_id,created_at]=v;attempt={user_id,attempt_id,plan,price_id,customer_id,created_at,session_id:null};changes=1;}
      }else if(sql.startsWith('UPDATE pkr_billing_checkout_attempts')){
        if(attempt?.attempt_id===v[2]&&(!attempt.session_id||attempt.session_id===v[3])){attempt.session_id=v[0];changes=1;}
      }else if(sql.startsWith('DELETE FROM pkr_billing_checkout_attempts')){
        if(attempt?.attempt_id===v[1]&&attempt.session_id===v[2]){attempt=null;changes=1;}
      }else throw Error('Unexpected SQL write');
      return {meta:{changes}};
    }
  };}};}};
  const customer={id:ids.customer,livemode:true,metadata:{pkr_user_id:ids.user}};
  const env={DB,PKR_ENV:'production',FRONTEND_URL:'https://mypkr.app',STRIPE_SECRET_KEY:'sk_live_synthetic_only',
    PKR_STRIPE_ACCOUNT_ID:ids.account,PKR_STRIPE_NEW_CHECKOUT_V1:'1',STRIPE_WEBHOOK_SECRET:'whsec_synthetic',
    PKR_RELEASE_COMMIT:'a'.repeat(40),PKR_COMMERCIAL_APPROVED_COMMIT:'a'.repeat(40),
    PKR_LEGAL_APPROVED_VERSION:LEGAL_VERSION,PKR_LEGAL_WEB_SCOPE_APPROVED:'1',PKR_PRIVACY_OPERATIONS_APPROVED:'1',
    PKR_STRIPE_FINANCIAL_POLICY_APPROVED:'1',PKR_STRIPE_TAX_MODE:'not_registered',
    STRIPE_PRICE_STARTER:ids.starter,STRIPE_PRICE_PRO:ids.pro} as unknown as Env;
  const stripe:StripeRequest=vi.fn(async(path,method='GET',body?,key?)=>{
    if(path==='/account')return {id:accountId,country:'AU',charges_enabled:true,details_submitted:true};
    if(path==='/tax_rates/txr_synthetic')return {id:'txr_synthetic',livemode:true,active:true,country:'AU',inclusive:true,percentage:10,tax_type:'gst',rate_type:'percentage'};
    if(path.startsWith('/prices/')){const id=path.split('/').pop();return {id,livemode:true,active:true,currency:'aud',
      unit_amount:id===ids.starter?999:1999,tax_behavior:'inclusive',type:'recurring',billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}};}
    if(path==='/customers'&&method==='POST'){
      if(!key)throw Error('No customer idempotency key');
      if(!customers.has(key)){customers.set(key,customer);customerCreates++;}
      return customers.get(key);
    }
    if(path==='/customers/'+ids.customer)return customer;
    if(path.startsWith('/subscriptions?'))return list(subscriptions.map(s=>({...s})));
    if(path.startsWith('/checkout/sessions?'))return list(session?.status==='open'?[{...session}]:[]);
    if(path.startsWith('/checkout/sessions/'))return {...session};
    if(path==='/checkout/sessions'&&method==='POST'){
      if(!key||!body)throw Error('No checkout idempotency key');
      if(!keys.has(key)){
        sessionCreates++;session={id:'cs_live_synthetic_'+sessionCreates,livemode:true,mode:'subscription',status:'open',
          customer:body.customer,metadata:{pkr_user_id:body['metadata[pkr_user_id]'],plan:body['metadata[plan]'],pkr_attempt_id:body['metadata[pkr_attempt_id]']},
          url:'https://checkout.stripe.com/c/pay/synthetic-'+sessionCreates,subscription:null,
          currency:'aud',amount_total:body['metadata[plan]']==='starter'?999:1999,
          total_details:{amount_tax:body['metadata[pkr_tax_mode]']==='au_gst_inclusive'?Math.round((body['metadata[plan]']==='starter'?999:1999)/11):0,amount_discount:0,amount_shipping:0}};
        for(const k of Object.keys(legalMetadata))session.metadata[k]=body['metadata['+k+']'];
        session.metadata.pkr_tax_mode=body['metadata[pkr_tax_mode]'];session.metadata.pkr_gst_rate=body['metadata[pkr_gst_rate]'];
        keys.set(key,session);
      }
      if(dropResponse){dropResponse=false;throw Error('Synthetic response lost');}
      return {...keys.get(key)};
    }
    throw Error('Unexpected synthetic Stripe request');
  });
  return {host,env,stripe,subscriptions,checkout:(plan:'starter'|'pro'='starter',now=NOW)=>createHostCheckout(env,stripe,ids.user,plan,consent,now),
    get attempt(){return attempt},get session(){return session},get customerCreates(){return customerCreates},
    get sessionCreates(){return sessionCreates},loseResponse(){dropResponse=true;},wrongMerchant(){accountId='acct_wrong';}};
}
describe('isolated PKR checkout with synthetic Stripe and D1',()=>{
  it('refuses requests without explicit live approval, account identity and environment',async()=>{
    for(const change of [{PKR_STRIPE_NEW_CHECKOUT_V1:undefined},{PKR_ENV:'staging'},{STRIPE_SECRET_KEY:'sk_test_fake'},
      {PKR_STRIPE_ACCOUNT_ID:undefined},{STRIPE_PRICE_PRO:ids.starter},{FRONTEND_URL:'https://wrong.invalid'},
      {PKR_COMMERCIAL_APPROVED_COMMIT:undefined},{PKR_COMMERCIAL_APPROVED_COMMIT:'b'.repeat(40)},
      {PKR_RELEASE_COMMIT:'main',PKR_COMMERCIAL_APPROVED_COMMIT:'main'}]){
      const f=fixture();Object.assign(f.env,change);
      expect(newCheckoutConfigured(f.env)).toBe(false);
      await expect(f.checkout()).rejects.toMatchObject({status:503});
      expect(f.stripe).not.toHaveBeenCalled();
    }
  });
  it('refuses lifetime hosts and a mismatched merchant',async()=>{
    const f=fixture();f.host.plan='lifetime';
    await expect(f.checkout()).rejects.toMatchObject({code:'LIFETIME_ACCOUNT'});
    expect(f.stripe).not.toHaveBeenCalled();
    const g=fixture();g.wrongMerchant();await expect(g.checkout()).rejects.toMatchObject({status:503});
    expect(g.sessionCreates).toBe(0);
  });
  it('reuses one checkout across concurrent requests and blocks different plans',async()=>{
    const f=fixture();f.host.stripe_customer_id=null;
    const urls=await Promise.all([f.checkout(),f.checkout()]);
    expect(urls[0]).toBe(urls[1]);expect(f.customerCreates).toBe(1);expect(f.sessionCreates).toBe(1);
    await expect(f.checkout('pro')).rejects.toMatchObject({code:'CHECKOUT_PENDING'});
    expect(f.sessionCreates).toBe(1);
  });
  it('recovers a dropped response without another payment link',async()=>{
    const f=fixture();f.loseResponse();await expect(f.checkout()).rejects.toThrow('Synthetic response lost');
    expect(f.attempt.session_id).toBeNull();expect(f.sessionCreates).toBe(1);
    expect(await f.checkout()).toBe('https://checkout.stripe.com/c/pay/synthetic-1');
    expect(f.attempt.session_id).toBe('cs_live_synthetic_1');expect(f.sessionCreates).toBe(1);
  });
  it('replaces a checkout only after confirmed expiration',async()=>{
    const f=fixture();await f.checkout();const first=f.attempt.attempt_id;
    f.session.status='expired';await f.checkout('pro');
    expect(f.attempt.attempt_id).not.toBe(first);expect(f.sessionCreates).toBe(2);
  });
  it('blocks every nonterminal subscription, including failed renewals',async()=>{
    for(const status of ['active','trialing','past_due','unpaid','incomplete','paused','unexpected']){
      const f=fixture();f.subscriptions.push({id:'sub_synthetic',customer:ids.customer,livemode:true,status});
      await expect(f.checkout()).rejects.toMatchObject({code:'ALREADY_SUBSCRIBED'});
      expect(f.sessionCreates).toBe(0);
    }
  });
  it('permits a new checkout after verified cancellation and refuses unresolved local subscription IDs',async()=>{
    const f=fixture();f.host.stripe_subscription_id='sub_synthetic';
    await expect(f.checkout()).rejects.toMatchObject({status:503});
    f.subscriptions.push({id:'sub_synthetic',customer:ids.customer,livemode:true,status:'canceled'});
    await expect(f.checkout()).resolves.toContain('checkout.stripe.com');
  });
  it('requires explicit financial approval and a verified inclusive GST configuration',async()=>{
    const f=fixture();f.env.PKR_STRIPE_FINANCIAL_POLICY_APPROVED=undefined;
    await expect(f.checkout()).rejects.toMatchObject({status:503});expect(f.stripe).not.toHaveBeenCalled();
    const g=fixture();g.env.PKR_STRIPE_TAX_MODE='au_gst_inclusive';g.env.PKR_STRIPE_GST_RATE_ID='txr_synthetic';
    await expect(g.checkout()).resolves.toContain('checkout.stripe.com');
    expect(g.session.amount_total).toBe(999);expect(g.session.total_details.amount_tax).toBe(91);
    g.session.amount_total=1099;
    await expect(g.checkout()).rejects.toMatchObject({status:503});
    expect(g.sessionCreates).toBe(1);
  });
  it('blocks new checkout without the approved legal version, privacy operations, and explicit current consent',async()=>{
    const f=fixture();f.env.PKR_LEGAL_APPROVED_VERSION='old';
    await expect(f.checkout()).rejects.toMatchObject({status:503});expect(f.stripe).not.toHaveBeenCalled();
    const g=fixture();g.env.PKR_PRIVACY_OPERATIONS_APPROVED=undefined;
    await expect(g.checkout()).rejects.toMatchObject({status:503});expect(g.stripe).not.toHaveBeenCalled();
    const h=fixture();await expect(createHostCheckout(h.env,h.stripe,ids.user,'starter',{...consent,adult:false},NOW)).rejects.toMatchObject({code:'TERMS_REQUIRED'});
    expect(h.stripe).not.toHaveBeenCalled();
    await h.checkout();expect(h.session.metadata.pkr_terms_version).toBe(LEGAL_VERSION);
    h.session.metadata.pkr_terms_version='old';await expect(h.checkout()).rejects.toMatchObject({status:503});
    expect(h.sessionCreates).toBe(1);
  });
  it('rejects lookalike and insecure payment URLs',()=>{
    for(const url of ['https://checkout.stripe.com.evil.test/a','https://user@checkout.stripe.com/a','http://checkout.stripe.com/a','https://checkout.stripe.com:444/a'])
      expect(()=>providerUrl(url,'checkout.stripe.com')).toThrow();
  });
});
