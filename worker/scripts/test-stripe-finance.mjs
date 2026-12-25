import assert from 'node:assert/strict';
import {config,report,main} from './reconcile-stripe-finance.mjs';
const env={PKR_STRIPE_VERIFY_MODE:'test',PKR_STRIPE_ACCOUNT_ID:'acct_synthetic',STRIPE_SECRET_KEY:'rk_test_synthetic',
 PKR_REPORT_START_EPOCH:'1700000000',PKR_REPORT_END_EPOCH:'1700000100'};
const c=config(env),created=1700000001;
const list=(data,has_more=false)=>({object:'list',data,has_more});
const tx=(id,category,amount,fee)=>({id,created,currency:'aud',reporting_category:category,amount,fee,net:amount-fee,source:'synthetic',status:'available'});
function response(path){
 if(path==='/account')return {id:c.account,country:'AU'};
 const url=new URL('https://example.invalid'+path);
 assert.equal(url.searchParams.get('created[gte]'),String(c.start));assert.equal(url.searchParams.get('created[lt]'),String(c.end));
 if(url.pathname==='/balance_transactions'){
  if(!url.searchParams.has('starting_after'))return list([tx('txn_a','charge',999,45)],true);
  assert.equal(url.searchParams.get('starting_after'),'txn_a');
  return list([tx('txn_b','refund',-200,0),tx('txn_c','dispute',-300,250),tx('txn_d','payout',-100,0)]);
 }
 if(url.pathname==='/invoices')return list([{id:'in_a',created,livemode:false,currency:'aud',status:'paid',total:999,amount_paid:999,amount_remaining:0,total_taxes:[{amount:91}]}]);
 if(url.pathname==='/refunds')return list([{id:'re_a',created,livemode:false,currency:'aud',amount:200,status:'succeeded',charge:'ch_a'}]);
 if(url.pathname==='/disputes')return list([{id:'dp_a',created,livemode:false,currency:'aud',amount:300,status:'needs_response',charge:'ch_b'}]);
 throw Error('Unexpected request');
}
const r=await report(c,async p=>response(p));
assert.deepEqual(r.balance_movement_totals,{amount_cents:399,fee_cents:295,net_cents:104});
assert.equal(r.invoices_created_in_period[0].tax_cents,91);
assert.equal(r.refunds_created_in_period.length,1);assert.equal(r.disputes_created_in_period.length,1);
assert.equal(r.review.length,2);assert.equal(r.categories.find(x=>x.category==='payout').amount_cents,-100);
for(const patch of [{PKR_STRIPE_VERIFY_MODE:'live'},{PKR_REPORT_END_EPOCH:'1700000000'},{PKR_REPORT_START_EPOCH:'0'}])assert.throws(()=>config({...env,...patch}));
await assert.rejects(report(c,async p=>p==='/account'?{id:'acct_other',country:'AU'}:response(p)),/Wrong/);
await assert.rejects(report(c,async p=>p.startsWith('/balance_transactions?')?list([tx('txn_a','charge',999,45)],true):response(p)),/Duplicate/);
await assert.rejects(report(c,async p=>p.startsWith('/balance_transactions?')?list([{...tx('txn_a','charge',999,45),currency:'usd'}]):response(p)),/Non-AUD/);
let calls=0;
await main(env,async(url,options)=>{calls++;assert.equal(options.method,'GET');assert.equal(options.redirect,'error');return new Response(JSON.stringify(response(url.slice('https://api.stripe.com/v1'.length))));});
assert.equal(calls,6);console.log('PASS read-only financial report, pagination, signed balance movement totals, invoice tax evidence, refund/dispute review and account isolation');
