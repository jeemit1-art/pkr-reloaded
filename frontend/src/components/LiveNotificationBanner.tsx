'use client';
import {useEffect,useState} from 'react';
import './live-notification-banner.css';
import {invitedGameAlertPath} from '@/lib/invited-game-alert';

type Banner={title:string;body:string;kind:string;target:string;stamp:number};
function approvedTarget(v:unknown,kind:unknown,gameId:unknown){
 if(typeof gameId==='string'){const invited=invitedGameAlertPath(v,kind,gameId);if(invited)return invited}
 if(typeof v!=='string')return '/dashboard';
 try{
  const url=new URL(v,window.location.origin);
  return url.origin===window.location.origin&&/^\/(dashboard|events|games|schedule|insights|install|payments|results|account)(\/|$)/.test(url.pathname)?
    url.pathname+url.search:'/dashboard';
 }catch{return '/dashboard'}
}
export default function LiveNotificationBanner({inGame}:{inGame:boolean}){
 const [banner,setBanner]=useState<Banner|null>(null);
 useEffect(()=>{
  if(!('serviceWorker' in navigator))return;
  const receive=(event:MessageEvent)=>{
   if(inGame||document.visibilityState!=='visible')return;
   const d=event.data;
   if(d?.type!=='pkr:incoming-notification'||typeof d.title!=='string')return;
   setBanner({title:d.title.slice(0,140),body:typeof d.body==='string'?d.body.slice(0,260):'',
     kind:typeof d.category==='string'?d.category:'general',target:approvedTarget(d.data?.url,d.category,d.data?.gameId),stamp:Date.now()});
  };
  navigator.serviceWorker.addEventListener('message',receive);
  return()=>navigator.serviceWorker.removeEventListener('message',receive);
 },[inGame]);
 useEffect(()=>{
  if(!banner)return;
  const t=window.setTimeout(()=>setBanner(null),8500);
  return()=>window.clearTimeout(t);
 },[banner]);
 if(!banner||inGame)return null;
 const highlight=/payment|settlement/.test(banner.kind)?'#FF5A4D':
   /rsvp|waitlist|approval/.test(banner.kind)?'#C7FF3A':'#2675FF';
 return <div className="pkr-live-banner-wrap" data-testid="pkr-live-notification">
   <div className="pkr-live-banner" role="status" style={{borderTopColor:highlight}}>
     <img src="/brand/pkr-powerplay-icon-v3-192.png" alt="" width={44} height={44}/>
     <div><span>PKR · THE NIGHT IS ON</span>
       <strong>{banner.title}</strong><p>{banner.body}</p>
       <button type="button" onClick={()=>{setBanner(null);window.location.assign(banner.target)}}>View update ↗</button>
     </div>
     <button type="button" className="pkr-live-banner-close" aria-label="Dismiss notification"
       onClick={()=>setBanner(null)}>×</button>
   </div>
 </div>;
}
