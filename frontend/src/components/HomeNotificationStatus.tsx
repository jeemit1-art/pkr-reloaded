'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {useWebDelivery} from '@/lib/use-web-delivery';
// Read-only, account/club-scoped status. Permission requests, registration
// changes and delivery tests remain explicit actions in Account settings.
export default function HomeNotificationStatus({roomId,memberId}:{roomId:string;memberId:string}){
 const delivery=useWebDelivery(roomId,memberId,true),[dismissed,setDismissed]=useState(false);
 useEffect(()=>{let visible=document.visibilityState==='visible';const change=()=>{const next=document.visibilityState==='visible';if(next&&!visible)setDismissed(false);visible=next};const show=(e:PageTransitionEvent)=>{if(e.persisted)setDismissed(false)};document.addEventListener('visibilitychange',change);window.addEventListener('pageshow',show);return()=>{document.removeEventListener('visibilitychange',change);window.removeEventListener('pageshow',show)}},[]);
 if(delivery.checking)return null;
 const {permission,registered}=delivery.facts;
 const enabled=permission==='granted'&&registered===true;
 if(!enabled&&dismissed)return null;
 const label=enabled?'Notifications enabled · Manage':permission==='denied'?'Notifications blocked · Check settings':permission==='unsupported'?'Device notifications unavailable · Setup help':registered===null?'Notification registration not verified · Check status':'Notifications not enabled · Setup help';
 return <div data-testid="home-notification-status" data-notification-state={enabled?'enabled':'needs-review'} style={{display:'flex',justifyContent:'flex-end',margin:'0 0 8px',padding:'0 4px'}}><Link href="/account#settings-notifications" aria-label={enabled?'Notifications enabled — manage notifications':label} style={{fontSize:12,color:'var(--muted)',padding:'6px 8px',textDecoration:'underline',textUnderlineOffset:3}}>{label}</Link>{!enabled&&<button type="button" className="btn btn-ghost" onClick={()=>setDismissed(true)}>Not now</button>}</div>;
}
