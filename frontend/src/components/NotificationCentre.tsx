'use client';
import {useCallback,useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {useRouter} from 'next/navigation';
import {api,getToken,type PkrNotification} from '@/lib/api';
import PkrGlyph from '@/components/PkrGlyph';

const labels:Record<string,string>={game:'Game night',rsvp:'RSVP',results:'Results',payment:'Payments',host:'Host alert'};
function safePath(value:string){
 try{
  const url=new URL(value,window.location.origin);
  return url.origin===window.location.origin&&/^\/(dashboard|events|games|schedule|insights|install|payments|results|account)(\/|$)/.test(url.pathname)?
    url.pathname+url.search:'/dashboard';
 }catch{return '/dashboard'}
}
export default function NotificationCentre({placement='floating'}:{placement?:'floating'|'inline'|'page'}={}){
 const router=useRouter();const pathname=usePathname();
 const [loaded,setLoaded]=useState(false);const [signedIn,setSignedIn]=useState(false);
 const [items,setItems]=useState<PkrNotification[]>([]);
 const [unread,setUnread]=useState(0);
 const [available,setAvailable]=useState(false);
 const [error,setError]=useState('');
 const [filter,setFilter]=useState<'all'|'unread'|'action'>('all');
 const [busy,setBusy]=useState('');
 const refresh=useCallback(async()=>{
   if(!getToken()){setSignedIn(false);setItems([]);setUnread(0);setAvailable(false);setLoaded(true);return;}
   setSignedIn(true);
   try{
    const data=await api.notifications.list();
    setItems(data.items);setUnread(data.unread);setAvailable(data.available);setError('');
    if(data.available&&'setAppBadge' in navigator){
      const badge=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
      void (data.unread?badge.setAppBadge?.(data.unread):badge.clearAppBadge?.())?.catch(()=>{});
    }
   }catch{setError('Notifications could not be refreshed. Check your connection.')}
   finally{setLoaded(true);}
 },[]);
 useEffect(()=>{
  void refresh();
  // Poll only when the app is visible, so missed alerts remain accessible.
  const poll=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},60000);
  const visible=()=>{if(document.visibilityState==='visible')void refresh()};
  window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  return()=>{window.clearInterval(poll);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)};
 },[refresh,pathname]);
 async function change(item:PkrNotification,action:'read'|'actioned'){
  if(busy)return;
  setBusy(item.id);
  try{
   await api.notifications.update(item.id,action);
   setItems(current=>current.map(x=>x.id!==item.id?x:{...x,read_at:x.read_at||Math.floor(Date.now()/1000),
     actioned_at:action==='actioned'?(x.actioned_at||Math.floor(Date.now()/1000)):x.actioned_at}));
   if(!item.read_at)setUnread(n=>Math.max(0,n-1));
  }catch{setError('Could not update this notification. Try again.')}
  finally{setBusy('')}
 }
 function openItem(item:PkrNotification){
  // Never redirect a live game from a system notification. This control is only shown outside the table.
  if(!item.read_at)void change(item,'read');
  router.push(safePath(item.target));
 }
 // Preserve the server feature gate. The page reports unavailable states;
 // the shell does not display an enabled inbox when no verified data exists.
 const shown=items.filter(x=>filter==='all'||(filter==='unread'?!x.read_at:!x.actioned_at));
 if(placement!=='page'){
  if(!available||!signedIn)return null;
  return <button type="button" className="v5-shell-inbox" data-pkr-v5-owned="inbox-button" data-testid="pkr-notification-centre" aria-label={'Notifications'+(unread?' ('+unread+' unread)':'')} onClick={()=>router.push('/account/notifications')}>
   <PkrGlyph name="bell" size={19}/>{unread>0&&<b>{unread>99?'99+':unread}</b>}
  </button>;
 }
 return <main className="pkr-primary-page v5-notifications-frame"><div className="v5-owned-inbox" data-pkr-v5-owned="notification-inbox" data-testid="pkr-notification-centre">
  <header className="page-head"><div><h1>Notifications</h1><p>Actionable updates from your club.</p></div><button type="button" className="btn" disabled={!signedIn} onClick={()=>void refresh()}><PkrGlyph name="refresh" size={17}/> Refresh alerts</button></header>
  {!loaded?<p role="status" className="empty">Checking notification records…</p>:!signedIn?<p className="empty">Sign in to view your notifications. <a href="/mobile-login">Open sign-in</a></p>:error&&!available?<div role="alert" className="notice">{error}</div>:!available?<p role="status" className="empty">Notification records are not available for this account.</p>:<>
   <nav className="inbox-tabs" aria-label="Notification filters">
    {(['all','unread','action'] as const).map(v=><button key={v} type="button" onClick={()=>setFilter(v)} aria-pressed={filter===v}>{v==='all'?'All':v==='unread'?'Unread':'To action'}</button>)}
   </nav>
   <div className="notification-list">
    {shown.map(item=><article key={item.id} className={'notification-row'+(!item.read_at?' unread':'')}>
     <span className="queue-icon"><PkrGlyph name={item.category==='game'||item.category==='rsvp'?'schedule':item.category==='payment'?'settle':item.category==='host'?'user-add':'insights'} size={18}/></span>
     <button type="button" className="notification-content" onClick={()=>openItem(item)}><strong>{item.title}</strong><small>{item.body}</small><small>{labels[item.category]||'PKR'} · {new Date(item.created_at*1000).toLocaleDateString('en-AU',{timeZone:'Australia/Brisbane'})} · {item.read_at?'Read':'Unread'}</small></button>
     <div className="notification-actions">{!item.read_at&&<button className="btn" type="button" disabled={!!busy} onClick={()=>void change(item,'read')}>Mark read</button>}{!item.actioned_at&&<button className="btn" type="button" disabled={!!busy} onClick={()=>void change(item,'actioned')}>Archive alert</button>}</div>
    </article>)}
    {!shown.length&&<p className="empty">You're all caught up.</p>}
   </div>
   {error&&<p role="alert" className="notice">{error}</p>}
   <p className="notification-note">Archiving an alert does not complete a payment or approve a request. Notifications link to the authorised underlying record.</p>
  </>}
  <div className="head-actions"><button type="button" className="btn" onClick={()=>router.push('/account#settings-notifications')}><PkrGlyph name="settings" size={17}/> Notification preferences</button></div>
 </div></main>;
}
