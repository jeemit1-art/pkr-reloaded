'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {takeGoogleArrival,redeemGoogle,safeGoogleTarget} from './google-session';
type View={kind:'checking'}|{kind:'normal'}|{kind:'error';message:string;target:string}|{kind:'verified';name:string;email:string;target:string};
export function GoogleReturnGate({children}:{children:ReactNode}){
 const [view,setView]=useState<View>({kind:'checking'});
 const live=useRef(false),started=useRef(false);
 useEffect(()=>{
  live.current=true;
  if(!started.current){
   started.current=true;
   try{
    const arrival=takeGoogleArrival();
    if(arrival.kind==='normal')setView({kind:'normal'});
    else if(arrival.kind==='error')setView(arrival);
    else void redeemGoogle(arrival,()=>live.current).then(a=>{if(live.current)setView({kind:'verified',name:a.name,email:a.email,target:arrival.intent.target})}).catch(()=>{if(live.current)setView({kind:'error',message:'Google sign-in could not be verified. The private code may have expired or been used. Start a fresh sign-in; do not copy or reuse the old code.',target:arrival.intent.target})});
   }catch{if(live.current)setView({kind:'error',message:'The private sign-in return could not be checked. Start sign-in again.',target:'/'})}
  }
  return()=>{live.current=false}
 },[]);
 if(view.kind==='normal')return <>{children}</>;
 const target='target'in view?safeGoogleTarget(view.target):'/';
 return <main className="access private-entry"><section className="panel"><a className="brand" href="/" aria-label="PKR workspace"><img src="/brand.svg" alt="PKR"/></a><div className="eyebrow">Private PKR sign-in</div>{view.kind==='checking'?<><h1>Opening PKR</h1><p role="status">Checking secure sign-in return…</p></>:view.kind==='verified'?<><h1>Google account verified</h1><p>Signed in as <strong>{view.name}</strong></p><p>{view.email}</p><p className="muted">Check that this is your original intended account. Continuing does not automatically accept an invitation or change your club records.</p><a className="btn primary" href={target}>Continue to PKR</a><a className="btn link" href={'/mobile-login?returnTo='+encodeURIComponent(target)}>Review or change account</a></>:<><h1>Google sign-in unavailable</h1><p className="notice" role="alert">{view.message}</p><a className="btn primary" href={'/mobile-login?returnTo='+encodeURIComponent(target)}>Return to sign-in</a><a className="btn link" href="/">Open saved account</a></>}</section></main>
}
