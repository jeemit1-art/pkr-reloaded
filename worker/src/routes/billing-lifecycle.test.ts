import {afterEach,describe,expect,it,vi} from 'vitest';
// Node 22 test-only SQLite. No runtime Worker dependency or external D1.
const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
import billing from './billing';
import {reconcileBillingEvent} from '../billing-lifecycle';
import {getPlanStatus} from '../middleware';
import {effectiveHostAccess} from '../billing-entitlement';

const now=()=>Math.floor(Date.now()/1000);
const secret='whsec_synthetic_local_test_only';
const prices={starter:'price_synthetic_starter',pro:'price_synthetic_pro'};
const baseSQL="CREATE TABLE users(id TEXT PRIMARY KEY,plan TEXT NOT NULL,stripe_customer_id TEXT,stripe_subscription_id TEXT,plan_expires_at INTEGER,trial_started_at INTEGER);";
const migration=readFileSync(new URL('../../migrations/20261225_billing_lifecycle.sql',(import.meta as ImportMeta & {url:string}).url),'utf8');
const closers:(()=>void)[]=[];
async function signature(payload:string){
  const timestamp=now();
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(timestamp+'.'+payload));
  return 't='+timestamp+',v1='+Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,'0')).join('');
}
function fixture(live=true){
  const sql=new DatabaseSync(':memory:');closers.push(()=>sql.close());
  sql.exec('PRAGMA foreign_keys=ON;'+baseSQL+migration);
  sql.prepare("INSERT INTO users(id,plan,stripe_customer_id) VALUES(?,?,?)").run('synthetic-host','trial','cus_synthetic');
  let failBatch=false,calls=0,eventSeq=0,time=now();
  let onFetch:(()=>Promise<void>)|null=null;
  const sub:any={id:'sub_synthetic',created:time-60,livemode:live,status:'active',
    customer:'cus_synthetic',metadata:{pkr_user_id:'synthetic-host',plan:'starter'},
    items:{data:[{id:'si_synthetic',current_period_start:time-60,current_period_end:time+86400,quantity:1,
      price:{id:prices.starter,currency:'aud',unit_amount:999,type:'recurring',billing_scheme:'per_unit',
        recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}}]},
    latest_invoice:{id:'in_synthetic',livemode:live,customer:'cus_synthetic',subscription:'sub_synthetic',currency:'aud',status:'paid',amount_paid:999,total:999,amount_remaining:0,post_payment_credit_notes_amount:0,pre_payment_credit_notes_amount:0,status_transitions:{paid_at:time-30},charge:'ch_synthetic',lines:{has_more:false,data:[{livemode:live,currency:'aud',quantity:1,amount:999,price:prices.starter,subscription:'sub_synthetic',subscription_item:'si_synthetic',proration:false,period:{start:time-60,end:time+86400}}]}}};
  const charge:any={id:'ch_synthetic',livemode:live,customer:'cus_synthetic',currency:'aud',status:'succeeded',paid:true,captured:true,amount_captured:999,amount_refunded:0,disputed:false};
  const extra:any[]=[];
  function bound(query:string,args:any[]){
    const statement=sql.prepare(query);
    const execute=()=>{const result=statement.run(...args);return {success:true,meta:{changes:Number(result.changes)}};};
    return {execute,async first(){return statement.get(...args)??null;},
      async all(){return {success:true,results:statement.all(...args)};},
      async run(){return execute();}};
  }
  const DB={prepare(query:string){return {bind(...args:any[]){return bound(query,args);}};},
    async batch(statements:any[]){
      sql.exec('BEGIN IMMEDIATE');
      try{
        const results=statements.map((s,i)=>{if(i===1&&failBatch){failBatch=false;throw Error('Synthetic batch failure');}return s.execute();});
        sql.exec('COMMIT');return results;
      }catch(e){sql.exec('ROLLBACK');throw e;}
    }} as unknown as D1Database;
  const stripe=vi.fn(async(path:string)=>{
    calls++;
    if(path==='/charges/ch_synthetic')return {...charge};
    if(path.startsWith('/invoice_payments?'))return {object:'list',has_more:false,data:[{livemode:live,invoice:sub.latest_invoice.id,currency:'aud',status:'paid',amount_paid:charge.amount_captured,payment:{type:'payment_intent',payment_intent:'pi_synthetic'}}]};
    if(path==='/payment_intents/pi_synthetic')return {id:'pi_synthetic',livemode:live,customer:'cus_synthetic',currency:'aud',status:'succeeded',amount_received:charge.amount_captured,latest_charge:charge.id};
    if(path.startsWith('/subscriptions?'))return {object:'list',data:[sub,...extra].map(x=>({...x})),has_more:false};
    if(path.startsWith('/subscriptions/')){
      const id=decodeURIComponent(path.split('/').pop()!.split('?')[0]);
      const value=[sub,...extra].find(x=>x.id===id);
      if(!value)throw Error('Unexpected synthetic subscription');
      const snapshot=JSON.parse(JSON.stringify(value));
      if(onFetch){const fn=onFetch;onFetch=null;await fn();}
      return snapshot;
    }
    throw Error('Unexpected provider request');
  });
  const env:any={DB,PKR_ENV:'production',FRONTEND_URL:'https://mypkr.app',STRIPE_WEBHOOK_SECRET:secret,
    STRIPE_SECRET_KEY:'sk_live_synthetic_test_only',STRIPE_PRICE_STARTER:prices.starter,STRIPE_PRICE_PRO:prices.pro};
  vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
    const path=String(input).replace('https://api.stripe.com/v1','');
    return new Response(JSON.stringify(await stripe(path)),{status:200,headers:{'Content-Type':'application/json'}});
  }));
  const event=(type:string,object:any,id='evt_synthetic_'+(++eventSeq))=>({id,livemode:live,type,
    data:{object:{livemode:live,customer:'cus_synthetic',...object}}});
  async function send(e:any,override?:string){
    const payload=JSON.stringify(e);
    return billing.request('https://isolated.invalid/webhook',{method:'POST',
      headers:{'Content-Type':'application/json','stripe-signature':override??await signature(payload)},body:payload},env);
  }
  const process=(e:any)=>reconcileBillingEvent(DB,stripe,prices,e,live,()=>time);
  return {env,sql,DB,sub,charge,extra,event,send,process,stripe,get calls(){return calls;},get user(){return sql.prepare('SELECT * FROM users WHERE id=?').get('synthetic-host') as any;},
    get receipts(){return Number(sql.prepare('SELECT COUNT(*) AS n FROM pkr_billing_event_receipts').get()!.n);},
    setUser(plan:string,id:string|null='sub_synthetic',expires:number|null=time+3600){sql.prepare('UPDATE users SET plan=?,stripe_subscription_id=?,plan_expires_at=? WHERE id=?').run(plan,id,expires,'synthetic-host');},
    failNextBatch(){failBatch=true;},onNextFetch(fn:()=>Promise<void>){onFetch=fn;},advance(seconds:number){time+=seconds;}};
}
afterEach(()=>{vi.unstubAllGlobals();while(closers.length)closers.pop()!();});
const checkout={mode:'subscription',payment_status:'paid',subscription:'sub_synthetic',metadata:{pkr_user_id:'synthetic-host'}};
const update={id:'sub_synthetic',metadata:{pkr_user_id:'synthetic-host'}};
const invoice={subscription:'sub_synthetic'};

describe('signed live-route and isolated test-mode subscription lifecycle',()=>{
  it('activates a verified payment, deduplicates the event persistently and keeps its paid-through date',async()=>{
    const f=fixture();const event=f.event('checkout.session.completed',checkout);
    expect((await f.send(event)).status).toBe(200);expect(f.user.plan).toBe('starter');
    expect(f.user.plan_expires_at).toBe(f.sub.items.data[0].current_period_end);expect(f.receipts).toBe(1);
    const calls=f.calls;expect((await f.send(event)).status).toBe(200);expect(f.calls).toBe(calls);expect(f.receipts).toBe(1);
  });
  it('handles an invoice before Checkout in isolated test mode without a live route or provider connection',async()=>{
    const f=fixture(false);
    expect(await f.process(f.event('invoice.paid',invoice))).toBe('processed');
    expect(f.user.plan).toBe('starter');
    expect(await f.process(f.event('checkout.session.completed',checkout))).toBe('processed');
    expect(f.receipts).toBe(2);
    expect((await f.send(f.event('invoice.paid',invoice))).status).toBe(400);
  });
  it('does not unlock an unpaid subscription; later verified invoice can recover access',async()=>{
    const f=fixture();f.sub.latest_invoice.status='open';
    expect((await f.send(f.event('checkout.session.completed',checkout))).status).toBe(200);
    expect(f.user.plan).toBe('trial');expect(f.user.stripe_subscription_id).toBeNull();
    f.sub.latest_invoice.status='paid';
    expect((await f.send(f.event('invoice.paid',invoice))).status).toBe(200);expect(f.user.plan).toBe('starter');
  });
  it('renews and changes plan from current provider state, including failed renewal and later recovery',async()=>{
    const f=fixture();await f.process(f.event('invoice.paid',invoice));
    f.sub.items.data[0].price={...f.sub.items.data[0].price,id:prices.pro,unit_amount:1999};
    f.sub.latest_invoice.amount_paid=1999;f.sub.latest_invoice.total=1999;f.charge.amount_captured=1999;
    f.sub.items.data[0].current_period_end+=86400;
    Object.assign(f.sub.latest_invoice.lines.data[0],{price:prices.pro,amount:1999,period:{start:f.sub.items.data[0].current_period_start,end:f.sub.items.data[0].current_period_end}});
    await f.process(f.event('customer.subscription.updated',update));
    expect(f.user.plan).toBe('pro');
    expect((await getPlanStatus(f.DB,'synthetic-host')).max_seats).toBe(15);
    f.sub.status='past_due';await f.process(f.event('invoice.payment_failed',invoice));
    expect(f.user.plan).toBe('trial');expect(f.user.stripe_subscription_id).toBe('sub_synthetic');
    f.sub.status='active';await f.process(f.event('invoice.paid',invoice));
    expect(f.user.plan).toBe('pro');
  });
  it('retains paid access at scheduled cancellation and revokes only after authoritative terminal status',async()=>{
    const f=fixture();await f.process(f.event('invoice.paid',invoice));
    f.sub.cancel_at_period_end=true;
    await f.process(f.event('customer.subscription.updated',update));expect(f.user.plan).toBe('starter');
    // An old deleted delivery cannot revoke an active current subscription.
    await f.process(f.event('customer.subscription.deleted',update));expect(f.user.plan).toBe('starter');
    f.sub.status='canceled';await f.process(f.event('customer.subscription.deleted',update));
    expect(f.user.plan).toBe('trial');expect(f.user.stripe_subscription_id).toBeNull();
    await f.process(f.event('checkout.session.completed',checkout));expect(f.user.plan).toBe('trial');
  });
  it('A13: expiry boundary, delayed duplicate, failed renewal and verified recovery use the original paid-through evidence',async()=>{
    const f=fixture(false),initial=f.event('invoice.paid',invoice);
    expect(await f.process(initial)).toBe('processed');
    const expires=f.user.plan_expires_at,original=JSON.stringify(f.user);
    f.sub.cancel_at_period_end=true;
    expect(await f.process(f.event('customer.subscription.updated',update))).toBe('processed');
    expect(f.user.plan_expires_at).toBe(expires);
    expect(effectiveHostAccess(f.user,expires-1).is_active).toBe(true);
    expect(effectiveHostAccess(f.user,expires).is_active).toBe(false);
    expect(effectiveHostAccess(f.user,expires+1).is_active).toBe(false);
    expect(JSON.stringify(f.user)).toBe(original);
    const calls=f.calls,receipts=f.receipts;
    f.advance(86401);
    expect(await f.process(initial)).toBe('duplicate');
    expect(f.calls).toBe(calls);expect(f.receipts).toBe(receipts);
    // A delayed, newly identified event with only the expired invoice cannot
    // renew the account. The unauthoritative GET never changes saved access.
    await expect(f.process(f.event('invoice.paid',invoice))).rejects.toThrow(/requires review/);
    expect(f.user.plan_expires_at).toBe(expires);
    f.sub.status='past_due';f.sub.latest_invoice.status='open';
    expect(await f.process(f.event('invoice.payment_failed',invoice))).toBe('processed');
    expect(f.user.plan).toBe('trial');expect(f.user.stripe_subscription_id).toBe('sub_synthetic');
    const start=expires,periodEnd=start+86400;
    f.sub.status='active';f.sub.cancel_at_period_end=false;
    Object.assign(f.sub.items.data[0],{current_period_start:start,current_period_end:periodEnd});
    Object.assign(f.sub.latest_invoice,{id:'in_recovered',status:'paid',status_transitions:{paid_at:start}});
    f.sub.latest_invoice.lines.data[0].period={start,end:periodEnd};
    const recovered=f.event('invoice.paid',invoice);
    expect(await f.process(recovered)).toBe('processed');
    expect(f.user.plan).toBe('starter');expect(f.user.plan_expires_at).toBe(periodEnd);
    expect(effectiveHostAccess(f.user,start+1).is_active).toBe(true);
    const count=f.receipts;expect(await f.process(recovered)).toBe('duplicate');expect(f.receipts).toBe(count);
    // A delayed failed event must consult the current verified provider state,
    // rather than revoking a successfully recovered paid entitlement.
    expect(await f.process(f.event('invoice.payment_failed',invoice))).toBe('processed');
    expect(f.user.plan).toBe('starter');expect(f.user.plan_expires_at).toBe(periodEnd);
  });
  it('A13: a complimentary grant made during a provider read fences the old write',async()=>{
    const f=fixture(false);await f.process(f.event('invoice.paid',invoice));
    const event=f.event('customer.subscription.updated',update),before=f.receipts;
    f.onNextFetch(async()=>{f.setUser('lifetime',null,null)});
    await expect(f.process(event)).rejects.toThrow(/state or reconciliation lease changed/);
    expect(f.receipts).toBe(before);expect(f.user.plan).toBe('lifetime');
    expect(f.user.stripe_subscription_id).toBeNull();expect(f.user.plan_expires_at).toBeNull();
    const calls=f.calls;expect(await f.process(event)).toBe('processed');
    expect(f.calls).toBe(calls);expect(await f.process(event)).toBe('duplicate');
    expect(effectiveHostAccess(f.user,now()+365*86400).plan).toBe('lifetime');
  });
  it('keeps lifetime accounts untouched and rejects cross-customer or inconsistent identity',async()=>{
    const f=fixture();f.setUser('lifetime');
    await f.process(f.event('customer.subscription.deleted',update));expect(f.user.plan).toBe('lifetime');
    const g=fixture();g.sub.customer='cus_other';
    await expect(g.process(g.event('invoice.paid',invoice))).rejects.toThrow();
    expect(g.user.plan).toBe('trial');expect(g.receipts).toBe(0);
  });
  it('retries overlapping deliveries, then reads fresh provider state instead of stale webhook data',async()=>{
    const f=fixture();let release!:()=>void,entered!:()=>void;
    const pause=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>entered=r);
    f.onNextFetch(async()=>{entered();await pause;});
    const first=f.process(f.event('invoice.paid',invoice));await ready;
    f.sub.status='past_due';const second=f.event('invoice.payment_failed',invoice);
    await expect(f.process(second)).rejects.toThrow(/already running/);
    release();await first;await f.process(second);
    expect(f.user.plan).toBe('trial');expect(f.receipts).toBe(2);
  });
  it('fences an expired lease so a stale provider response cannot overwrite newer state',async()=>{
    const f=fixture();f.setUser('starter');let release!:()=>void,entered!:()=>void;
    const pause=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>entered=r);
    f.onNextFetch(async()=>{entered();await pause;});
    const first=f.process(f.event('invoice.paid',invoice));await ready;
    f.advance(121);f.sub.status='past_due';await f.process(f.event('invoice.payment_failed',invoice));
    release();await expect(first).rejects.toThrow(/lease changed/);
    expect(f.user.plan).toBe('trial');expect(f.receipts).toBe(1);
  });
  it('rolls back receipt and entitlement together on a failed batch and safely retries',async()=>{
    const f=fixture();const e=f.event('invoice.paid',invoice);
    f.failNextBatch();await expect(f.process(e)).rejects.toThrow(/batch failure/);
    expect(f.receipts).toBe(0);expect(f.user.plan).toBe('trial');
    await f.process(e);expect(f.receipts).toBe(1);expect(f.user.plan).toBe('starter');
  });
  it('does not extend access from a historical paid invoice, credit note or disputed/refunded capture',async()=>{
    const f=fixture();await f.process(f.event('invoice.paid',invoice));
    const before=f.user.plan_expires_at;
    f.sub.items.data[0].current_period_end+=86400;
    await expect(f.process(f.event('invoice.paid',invoice))).rejects.toThrow(/does not prove/);
    expect(f.user.plan_expires_at).toBe(before);
    f.sub.items.data[0].current_period_end=before;
    for(const change of [{amount_refunded:999},{amount_refunded:100},{disputed:true}]){
      Object.assign(f.charge,{amount_refunded:0,disputed:false},change);
      await expect(f.process(f.event('invoice.paid',invoice))).rejects.toThrow(/require review/);
      expect(f.user.plan_expires_at).toBe(before);
    }
    expect(f.receipts).toBe(1);
  });
  it('supports modern invoice-payment allocation and capture, not only the legacy invoice charge',async()=>{
    const f=fixture(false);delete f.sub.latest_invoice.charge;
    expect(await f.process(f.event('invoice.paid',invoice))).toBe('processed');
    expect(f.user.plan).toBe('starter');
  });
  it('refuses a second nonterminal subscription and invalid or test-mode live webhook deliveries',async()=>{
    const f=fixture();f.extra.push({...f.sub,id:'sub_other'});
    const event=f.event('invoice.paid',invoice);
    expect((await f.send(event)).status).toBe(503);expect(f.receipts).toBe(0);
    expect((await f.send(event,'t=1,v1='+'0'.repeat(64))).status).toBe(400);
    expect((await f.send({...event,livemode:false})).status).toBe(400);
    f.env.PKR_ENV='staging';expect((await f.send(event)).status).toBe(503);
    expect(f.user.plan).toBe('trial');
  });
});
