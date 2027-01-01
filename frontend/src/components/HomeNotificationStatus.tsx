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
 return <div className="pkr-home-notification-status" data-testid="home-notification-status" data-notification-state={enabled?'enabled':'needs-review'}><Link href={'/account?room='+encodeURIComponent(roomId)+'#settings-notifications'} aria-label={enabled?'Notifications enabled — manage notifications':label}>{label}</Link>{!enabled&&<button type="button" className="btn btn-ghost" onClick={dismiss}>Not now</button>}</div>;
}
