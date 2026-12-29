'use client';
import {useEffect,useState} from 'react';
import {api,type User} from '@/lib/api';
import {billingAccessLabel,refreshSavedAccess,type BillingReturn} from '@/lib/billing-journey';
import './commercial-journey.css';
export default function BillingReturnNotice({kind,user,onUpdate,onDismiss}:{
 kind:BillingReturn;user:User;onUpdate:(user:User)=>void;onDismiss:()=>void
}){
 const [attempt,setAttempt]=useState(0);
 const [state,setState]=useState<'checking'|'active'|'pending'|'unavailable'>('checking');
 const [saved,setSaved]=useState(user);
 useEffect(()=>{
  const controller=new AbortController();
  setState('checking');
  void refreshSavedAccess(user.id,()=>api.auth.me(),controller.signal,kind==='returned'?4:1,1500,value=>{
    setSaved(value);onUpdate(value);
  }).then(result=>{if(!controller.signal.aborted&&result!=='cancelled')setState(result)});
  return()=>controller.abort();
 },[user.id,kind,attempt,onUpdate]);
 const heading=state==='checking'?'Checking your saved host access':state==='active'?'Your saved host access is active':
   state==='unavailable'?'Unable to check your subscription':kind==='cancelled'?'Checkout was closed':kind==='ambiguous'?'Check your saved billing status':'Subscription confirmation pending';
 const description=state==='active'?billingAccessLabel(saved)+'. This confirms the access saved to this PKR account, not a receipt for a particular charge.':
   state==='checking'?'PKR is reading your account. Do not start another checkout while this is being checked.':
   state==='unavailable'?'We could not read your saved account. Your records have not been changed. Retry when connected.':
   kind==='cancelled'?'Returning from checkout does not confirm whether a payment was made. Check billing before retrying.':
   'A return from Stripe does not establish payment or unlock features. If you have paid, allow the provider confirmation to arrive; do not pay a second time.';
 return <section className="pkr-commercial-journey" data-testid="billing-return" aria-label="Subscription confirmation">
  <div aria-live="polite" role="status"><span className="pkr-eyebrow">SUBSCRIPTION</span><h2>{heading}</h2><p>{description}</p></div>
  <div className="pkr-commercial-actions">
   {state!=='checking'&&<button type="button" className="btn btn-primary" onClick={()=>setAttempt(n=>n+1)}>Check saved status</button>}
   <a className="btn btn-ghost" href="/account#settings-profile">Billing &amp; invoices</a>
   <a className="btn btn-ghost" href="/support">Get help</a>
   <button type="button" className="btn btn-ghost" onClick={onDismiss}>Dismiss</button>
  </div>
 </section>;
}
