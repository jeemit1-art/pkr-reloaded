import {describe,it,expect} from 'vitest';
import {verifyPaidPeriod,classifyCapturedCharge} from './billing-financial';
const now=1800000000,end=now+86400,start=now-86400;
const fixture=()=>({id:'sub_test',customer:'cus_test',items:{data:[{id:'si_test',price:{id:'price_test'},current_period_start:start}]},
 latest_invoice:{id:'in_test',livemode:false,status:'paid',currency:'aud',customer:'cus_test',subscription:'sub_test',
 amount_paid:999,total:999,amount_remaining:0,paid_out_of_band:false,post_payment_credit_notes_amount:0,pre_payment_credit_notes_amount:0,
 status_transitions:{paid_at:now-1},lines:{has_more:false,data:[{livemode:false,currency:'aud',quantity:1,amount:999,price:'price_test',
 subscription:'sub_test',subscription_item:'si_test',proration:false,period:{start,end}}]}}});
describe('financial period evidence',()=>{
 it('matches ordinary monthly invoice line, exact price, host and service dates',()=>{
  expect(verifyPaidPeriod(fixture(),'starter',end,false,now)).toEqual({invoiceId:'in_test',grossCents:999,periodStart:start,periodEnd:end});
 });
 it('accepts current API parent and pricing representations',()=>{
  const f:any=fixture(),l=f.latest_invoice.lines.data[0];
  delete f.latest_invoice.subscription;f.latest_invoice.parent={subscription_details:{subscription:'sub_test'}};
  delete l.subscription;delete l.subscription_item;delete l.price;delete l.proration;
  l.parent={type:'subscription_item_details',subscription_item_details:{subscription:'sub_test',subscription_item:'si_test',proration:false}};
  l.pricing={price_details:{price:'price_test'}};
  expect(verifyPaidPeriod(f,'starter',end,false,now)?.grossCents).toBe(999);
 });
 it('rejects wrong invoice ownership, amount, credits, currency, mode and manual paid markers',()=>{
  for(const patch of [{customer:'cus_other'},{subscription:'sub_other'},{amount_paid:100},{total:1099},{amount_remaining:1},{currency:'usd'},
   {livemode:true},{paid_out_of_band:true},{post_payment_credit_notes_amount:1},{pre_payment_credit_notes_amount:1}]){
   const f=fixture();Object.assign(f.latest_invoice,patch);
   expect(verifyPaidPeriod(f,'starter',end,false,now)).toBeNull();
  }
 });
 it('rejects stale period, proration, another subscription item, mixed or incomplete invoice lines',()=>{
  for(const patch of [{period:{start:start-86400,end:end-86400}},{proration:true},{price:'price_other'},{subscription_item:'si_other'}]){
   const f=fixture();Object.assign(f.latest_invoice.lines.data[0],patch);
   expect(verifyPaidPeriod(f,'starter',end,false,now)).toBeNull();
  }
  const f=fixture();f.latest_invoice.lines.has_more=true;expect(verifyPaidPeriod(f,'starter',end,false,now)).toBeNull();
 });
 it('distinguishes captured, partial refund, full refund, dispute and invalid charge',()=>{
  const c={id:'ch_test',livemode:false,customer:'cus_test',currency:'aud',status:'succeeded',paid:true,captured:true,amount_captured:999,amount_refunded:0,disputed:false};
  const run=(p:object)=>classifyCapturedCharge({...c,...p},'cus_test',false,999);
  expect(run({})).toBe('captured');expect(run({amount_refunded:1})).toBe('partial_refund_review');
  expect(run({amount_refunded:999})).toBe('full_refund_review');expect(run({disputed:true})).toBe('dispute_review');
  expect(run({captured:false})).toBe('unverified');expect(run({customer:'cus_other'})).toBe('unverified');
 });
});
