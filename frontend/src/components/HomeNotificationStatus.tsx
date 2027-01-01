'use client';
import Link from 'next/link';
import {useNotificationVisit} from '@/lib/use-notification-visit';
import {useWebDelivery} from '@/lib/use-web-delivery';
// Read-only, account/club-scoped status. Permission requests, registration
// changes and delivery tests remain explicit actions in Account settings.
export default function HomeNotificationStatus({roomId,memberId}:{roomId:string;memberId:string}){
 const delivery=useWebDelivery(roomId,memberId,true);
 const {permission,registered}=delivery.facts;
 const enabled=!delivery.checking&&permission==='granted'&&registered===true;
 const {dismissed,dismiss}=useNotificationVisit(memberId,roomId,enabled);
 if(delivery.checking)return null;
 if(!enabled&&dismissed)return null;
 const label=enabled?'Notifications enabled · Manage':permission==='denied'?'Notifications blocked · Check settings':permission==='unsupported'?'Device notifications unavailable · Setup help':registered===null?'Notification registration not verified · Check status':'Notifications not enabled · Setup help';
 return <div data-testid="home-notification-status" data-notification-state={enabled?'enabled':'needs-review'} style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'flex-end',margin:'0 0 8px',padding:'0 4px'}}><Link href={'/account?room='+encodeURIComponent(roomId)+'#settings-notifications'} aria-label={enabled?'Notifications enabled — manage notifications':label} style={{fontSize:12,color:'var(--muted)',padding:'6px 8px',textDecoration:'underline',textUnderlineOffset:3}}>{label}</Link>{!enabled&&<button type="button" className="btn btn-ghost" onClick={dismiss}>Not now</button>}</div>;
}
