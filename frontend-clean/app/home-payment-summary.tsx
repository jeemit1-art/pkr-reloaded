'use client';
import {useEffect,useState} from 'react';
import {type Game} from '@domain/api';
import {loadRoomTransfers} from '@domain/room-payment-schedule';
import {homePaymentMetrics,type HomePaymentAmounts,type HomePaymentTarget} from '@domain/payment-state';
import {verifiedHomePaymentAmounts} from '@domain/home-payment-amounts';
import {assertLedger} from './verified-actions';
export default function HomePaymentSummary({roomId,memberId,games,revision,open}:{roomId:string;memberId:string;games:Game[];revision:number;open:(target:HomePaymentTarget)=>void}){
 const [state,setState]=useState<{revision:number;amounts:HomePaymentAmounts|null}|null>(null);
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setState(null);
  void loadRoomTransfers(roomId,games,controller.signal).then(load=>assertLedger(load,roomId)).then(load=>{
   if(active)setState({revision,amounts:verifiedHomePaymentAmounts(load,roomId,memberId)});
  }).catch(()=>{if(active)setState({revision,amounts:null})});
  return()=>{active=false;controller.abort()};
 },[roomId,memberId,games,revision]);
 const current=state?.revision===revision?state:null,amounts=current?.amounts??null;
 return <section className="panel" data-testid="home-payment-summary" aria-label="My payment summary" aria-busy={!current}>
  <header className="section-head"><div><h2>My payment summary</h2><p>Personal recorded transfers · selected club</p></div></header>
  <div className="payment-summary">{homePaymentMetrics(amounts).map(m=><button type="button" key={m.target} className="metric" data-payment-tone={m.cents===null?'neutral':m.target==='pay'?'loss':m.target==='receive'?'gain':'warn'} data-testid={'home-payment-'+m.target} onClick={()=>open(m.target)}><span className="metric-label">{m.label}</span><span className="value">{m.cents===null?'—':(m.cents/100).toLocaleString('en-AU',{style:'currency',currency:'AUD',minimumFractionDigits:2,maximumFractionDigits:2})}</span><small>{m.detail}</small></button>)}</div>
  {!amounts&&<p className="notice" role="status">{current?'Some saved payment evidence is incomplete or unavailable. Totals are withheld; review Payments.':'Checking verified payment records…'}</p>}
 </section>;
}
