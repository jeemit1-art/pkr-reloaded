'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '@domain/api';
import {checkClubRegistrations,type ClubRegistration} from '@domain/batch5-notification-rooms';
import {registrationLabel} from '@domain/device-delivery';
export function ClubNotificationStatus({memberId,registration,disabled}:{memberId:string;registration:()=>Promise<ServiceWorkerRegistration|null>;disabled:boolean}){
 const [rows,setRows]=useState<ClubRegistration[]|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const epoch=useRef(0),mounted=useRef(false),lock=useRef(false);
 useEffect(()=>{mounted.current=true;const clear=()=>{++epoch.current;setRows(null);setNotice('');setError('')};const visibility=()=>{if(document.visibilityState!=='visible')clear()};document.addEventListener('visibilitychange',visibility);window.addEventListener('pkr:push-changed',clear);return()=>{mounted.current=false;++epoch.current;document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pkr:push-changed',clear)}},[]);
 async function check(){
  if(lock.current||disabled)return;
  const token=getToken(),request=++epoch.current,active=()=>mounted.current&&epoch.current===request&&!!token&&getToken()===token&&document.visibilityState==='visible';
  lock.current=true;setBusy(true);setRows(null);setNotice('');setError('');
  try{
   const worker=await registration(),sub=await worker?.pushManager.getSubscription(),endpoint=sub?.endpoint;
   const result=await checkClubRegistrations({viewer:memberId,readAccount:()=>api.auth.me(),readClubs:()=>api.events.list(),active,readStatus:async id=>endpoint?(await api.events.pushStatus(id,endpoint)).subscribed:null});
   const current=await registration(),after=await current?.pushManager.getSubscription();
   if(after?.endpoint!==endpoint)throw Error('Device subscription changed. Recheck registrations.');
   if(active()){setRows(result);setNotice(endpoint?'Registration checked for this installation. Actual delivery is not confirmed.':'No current browser subscription could be verified. Registrations remain unverified.')}
  }catch(e){if(active())setError(e instanceof Error?e.message:'Current club registrations could not be verified.')}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 return <section className="panel" aria-label="Notifications across your clubs"><header className="section-head"><div><h2>Notifications across your clubs</h2><p>Read-only registration check for this device and account.</p></div></header><p className="muted">Checking will not request permission, enrol another club or send a test notification.</p><button type="button" className="btn" disabled={busy||disabled} onClick={()=>void check()}>Check all club registrations</button>{rows&&<div className="rows">{rows.map(r=><div className="row" key={r.id}><span className="copy"><strong>{r.name}</strong><small>{r.role==='cohost'?'Co-host':r.role==='host'?'Host':'Player'}</small></span><span>{registrationLabel(r.registered)}</span></div>)}{!rows.length&&<p>No current approved clubs.</p>}</div>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</section>
}
