// Private operator report. Only GET requests to the explicitly approved
// PKR merchant. No names, emails, card details, customer URLs or raw payloads.
import {pathToFileURL} from 'node:url';
const require=(ok,message)=>{if(!ok)throw Error(message);};
const id=(v,prefix)=>typeof v==='string'&&v.startsWith(prefix)&&/^[A-Za-z0-9_]+$/.test(v);
const int=v=>Number.isSafeInteger(v);
const MAX_PAGES=100;
export function config(env,now=Math.floor(Date.now()/1000)){
  const mode=env.PKR_STRIPE_VERIFY_MODE,key=env.STRIPE_SECRET_KEY,account=env.PKR_STRIPE_ACCOUNT_ID;
  require(mode==='live'||mode==='test','Explicit live or test mode required');
  require(id(account,'acct_')&&typeof key==='string'&&new RegExp('^(rk|sk)_'+mode+'_').test(key),'Approved PKR account and matching key required');
  const start=Number(env.PKR_REPORT_START_EPOCH),end=Number(env.PKR_REPORT_END_EPOCH);
  require(int(start)&&int(end)&&start>0&&end>start&&end<=now&&end-start<=93*86400,'Use explicit completed reporting interval, no more than 93 days');
  return {mode,key,account,start,end};
}
async function collect(c,request,path,prefix){
  const seen=new Set(),rows=[];
  let cursor;
  for(let n=0;n<MAX_PAGES;n++){
    const q=new URLSearchParams({'created[gte]':String(c.start),'created[lt]':String(c.end),limit:'100'});
    if(cursor)q.set('starting_after',cursor);
    const result=await request(path+'?'+q);
    require(result?.object==='list'&&Array.isArray(result.data)&&typeof result.has_more==='boolean','Incomplete provider list');
    for(const row of result.data){
      require(id(row?.id,prefix)&&!seen.has(row.id)&&int(row.created)&&row.created>=c.start&&row.created<c.end,'Duplicate or outside-period provider object');
      seen.add(row.id);rows.push(row);
    }
    if(!result.has_more)return rows;
    require(result.data.length>0,'Pagination did not advance');
    cursor=result.data.at(-1).id;
  }
  throw Error('Report exceeds page bound; use a shorter interval');
}
function sum(a,b){const s=a+b;require(int(s),'Money total exceeds safe integer range');return s;}
export async function report(c,request){
  const account=await request('/account');
  require(account?.id===c.account&&account.country==='AU','Wrong PKR merchant');
  const live=c.mode==='live';
  const balances=await collect(c,request,'/balance_transactions','txn_');
  const invoices=await collect(c,request,'/invoices','in_');
  const refunds=await collect(c,request,'/refunds','re_');
  const disputes=await collect(c,request,'/disputes','du_');
  const categories=new Map(),review=[];
  const totals={amount_cents:0,fee_cents:0,net_cents:0};
  const addReview=(kind,row,status)=>review.push({kind,id:row.id,status});
  const ledger=balances.map(r=>{
    require(r.currency==='aud'&&int(r.amount)&&int(r.fee)&&int(r.net)&&r.net===r.amount-r.fee,'Non-AUD or inconsistent balance movement; review separately');
    require(typeof r.reporting_category==='string'&&r.reporting_category.length>0,'Missing reporting category');
    const v=categories.get(r.reporting_category)||{category:r.reporting_category,count:0,amount_cents:0,fee_cents:0,net_cents:0};
    v.count++;for(const [k,val] of [['amount_cents',r.amount],['fee_cents',r.fee],['net_cents',r.net]]){v[k]=sum(v[k],val);totals[k]=sum(totals[k],val);}
    categories.set(r.reporting_category,v);
    if(!['charge','refund','dispute','dispute_reversal','fee','payout','payout_reversal','partial_capture_reversal'].includes(r.reporting_category))addReview('balance_category',r,r.reporting_category);
    return {id:r.id,created:r.created,available_on:r.available_on,category:r.reporting_category,source:typeof r.source==='string'?r.source:null,
      amount_cents:r.amount,fee_cents:r.fee,net_cents:r.net,status:r.status};
  });
  const invoiceCohort=invoices.map(r=>{
    require(r.livemode===live&&r.currency==='aud'&&int(r.total)&&int(r.amount_paid)&&int(r.amount_remaining),'Invalid invoice mode, currency or amounts');
    const credit=r.post_payment_credit_notes_amount??0,pre=r.pre_payment_credit_notes_amount??0;
    require(int(credit)&&credit>=0&&int(pre)&&pre>=0,'Invalid invoice credit notes');
    const taxes=r.total_taxes??r.total_tax_amounts;
    let tax=null;
    if(Array.isArray(taxes)){
      tax=0;for(const t of taxes){require(int(t.amount),'Invalid tax evidence');tax=sum(tax,t.amount);}
    }else if(int(r.tax))tax=r.tax;
    if(tax===null)addReview('tax_evidence',r,'missing');
    if(r.status!=='paid'||r.paid_out_of_band===true||credit||pre||r.amount_paid!==r.total)
      addReview('invoice',r,r.status||'unknown');
    return {id:r.id,created:r.created,status:r.status,paid_at:r.status_transitions?.paid_at??null,
      total_cents:r.total,amount_paid_cents:r.amount_paid,amount_remaining_cents:r.amount_remaining,tax_cents:tax,
      post_payment_credit_cents:credit,pre_payment_credit_cents:pre};
  });
  const refundReview=refunds.map(r=>{
    require((r.livemode===undefined||r.livemode===live)&&r.currency==='aud'&&int(r.amount)&&r.amount>0,'Invalid refund mode, currency or amount');
    addReview('refund',r,r.status||'unknown');
    return {id:r.id,created:r.created,charge:typeof r.charge==='string'?r.charge:null,amount_cents:r.amount,status:r.status};
  });
  const disputeReview=disputes.map(r=>{
    require(r.livemode===live&&r.currency==='aud'&&int(r.amount)&&r.amount>0,'Invalid dispute mode, currency or amount');
    addReview('dispute',r,r.status||'unknown');
    return {id:r.id,created:r.created,charge:typeof r.charge==='string'?r.charge:null,amount_cents:r.amount,status:r.status,response_due_epoch:r.evidence_details?.due_by??null};
  });
  return {schema:1,mode:c.mode,currency:'AUD',period:{start_epoch_inclusive:c.start,end_epoch_exclusive:c.end},
    scope:'Dedicated PKR merchant account; not a BAS or accrual revenue report.',
    balance_movement_totals:totals,categories:[...categories.values()].sort((a,b)=>a.category.localeCompare(b.category)),
    balance_transactions:ledger,invoices_created_in_period:invoiceCohort,refunds_created_in_period:refundReview,disputes_created_in_period:disputeReview,
    review,limitations:['Invoice cohort is by creation date, not payment or GST attribution date.','Refund and dispute lists are for review, not amounts to deduct again from balance movements.','Payouts are transfers of cash, not sales. Reconcile payout batches to bank receipts.','Historical open disputes and invoices outside the interval require separate review.','No automatic refunds, cancellations, accounting entries or BAS treatment.']};
}
export async function main(env=process.env,fetchFn=fetch){
  const c=config(env);
  return report(c,async path=>{
    require(path.startsWith('/')&&!path.startsWith('//')&&!path.includes('://'),'Invalid provider read path');
    try{
      const r=await fetchFn('https://api.stripe.com/v1'+path,{method:'GET',headers:{Authorization:'Bearer '+c.key,Accept:'application/json'},
        redirect:'error',signal:AbortSignal.timeout(20000)});
      if(!r.ok)throw Error();return await r.json();
    }catch{throw Error('Stripe read-only financial report request failed');}
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await main(),null,2));}
  catch(e){console.error('PKR financial report stopped: '+(e instanceof Error?e.message:'Unknown report error'));process.exitCode=1;}
}
