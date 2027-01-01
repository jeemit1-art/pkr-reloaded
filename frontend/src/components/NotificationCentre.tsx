'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {usePathname} from 'next/navigation';
import {useRouter} from 'next/navigation';
import {api,getToken,type PkrNotification} from '@/lib/api';
import PkrGlyph from '@/components/PkrGlyph';
import AppDialog from '@/components/AppDialog';
import {inviteApi} from '@/lib/invitation-api';
import {resolveNotification,parseNotificationQuery,unavailableAlert,type AlertInput} from '@/lib/notification-link';

const labels:Record<string,string>={game:'Game night',rsvp:'RSVP',results:'Results',payment:'Payments',host:'Host alert'};
async function verifiedLink(input:AlertInput){
 const v=await resolveNotification(input,await api.events.list(),id=>api.games.list(id),id=>inviteApi.game(id));
 if(v.gameId&&v.area!=='invited-game'){
  const saved=await api.games.get(v.gameId,{cache:'no-store'});
  if(saved.id!==v.gameId||saved.event_id!==v.roomId||saved.status!==v.status)throw Error(unavailableAlert);
 }
 return v;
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
 const [headerTarget,setHeaderTarget]=useState<HTMLElement|null>(null);
 const [inlineOpen,setInlineOpen]=useState(false);
 const requestSequence=useRef(0);
 const identity=useRef<string|null>(null);
 const opening=useRef(false);
 const [routeError,setRouteError]=useState('');
 useEffect(()=>{
  if(placement!=='page')return;
  const query=new URLSearchParams(window.location.search);if(!query.has('open'))return;
  const input=parseNotificationQuery(Array.from(query.entries())),token=getToken();
  if(!input){setRouteError(unavailableAlert);return}
  if(!token){setRouteError('Sign in with your original PKR account, then reopen the alert.');return}
  let alive=true;
  void verifiedLink(input).then(v=>{if(alive&&getToken()===token)router.replace(v.path)}).catch(()=>{if(alive&&getToken()===token)setRouteError(unavailableAlert)});
  return()=>{alive=false};
 },[placement,pathname,router]);
 useEffect(()=>{
  if(placement!=='floating')return;
  const media=window.matchMedia('(min-width: 801px)');
  const place=()=>setHeaderTarget(document.querySelector<HTMLElement>(media.matches?'[data-pkr-inbox-slot="desktop"]':'[data-pkr-inbox-slot="mobile"]'));
  place();media.addEventListener('change',place);return()=>media.removeEventListener('change',place);
 },[placement]);
 const refresh=useCallback(async()=>{
   const token=getToken(),sequence=++requestSequence.current;
   if(identity.current!==token){identity.current=token;setItems([]);setUnread(0);setAvailable(false);setError('');setLoaded(false);setBusy('');}
   if(!token){setSignedIn(false);setLoaded(true);return;}
   setSignedIn(true);
   const current=()=>sequence===requestSequence.current&&getToken()===token;
   try{
    const data=await api.notifications.list();
    if(!current())return;
    setItems(data.available?data.items:[]);setUnread(data.available?data.unread:0);setAvailable(data.available);setError('');
    if(data.available&&'setAppBadge' in navigator){
      const badge=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
      void (data.unread?badge.setAppBadge?.(data.unread):badge.clearAppBadge?.())?.catch(()=>{});
    }
   }catch{if(current())setError('Notifications could not be refreshed. Check your connection.')}
   finally{if(current())setLoaded(true);}
 },[]);
 useEffect(()=>{
  void refresh();
  // Poll only when the app is visible, so missed alerts remain accessible.
  const poll=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},60000);
  const visible=()=>{if(document.visibilityState==='visible')void refresh()};
  window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  return()=>{requestSequence.current++;window.clearInterval(poll);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)};
 },[refresh,pathname]);
 async function change(item:PkrNotification,action:'read'|'actioned'){
  const token=getToken();if(busy||!token||identity.current!==token)return;
  setBusy(item.id);
  try{
   await api.notifications.update(item.id,action);
   if(getToken()!==token)return;
   setItems(current=>current.map(x=>x.id!==item.id?x:{...x,read_at:x.read_at||Math.floor(Date.now()/1000),
     actioned_at:action==='actioned'?(x.actioned_at||Math.floor(Date.now()/1000)):x.actioned_at}));
   if(!item.read_at)setUnread(n=>Math.max(0,n-1));
  }catch{if(getToken()===token)setError('Could not update this notification. Try again.')}
  finally{if(getToken()===token)setBusy('')}
 }
 async function openItem(item:PkrNotification){
  const token=getToken();if(!token||token!==identity.current||opening.current||busy)return;
  opening.current=true;setBusy(item.id);setError('');
  let destination:string|undefined;
  try{const v=await verifiedLink({kind:item.kind,eventId:item.event_id,target:item.target});destination=v.path}
  catch{if(getToken()===token&&identity.current===token)setError(unavailableAlert)}
  finally{opening.current=false;if(getToken()===token&&identity.current===token)setBusy('')}
  if(!destination||getToken()!==token||identity.current!==token)return;
  if(!item.read_at)void change(item,'read');
  setInlineOpen(false);router.push(destination);
 }
 // Preserve the server feature gate. The page reports unavailable states;
 // the shell does not display an enabled inbox when no verified data exists.
 const shown=items.filter(x=>filter==='all'||(filter==='unread'?!x.read_at:!x.actioned_at));
 if(placement==='inline'){
  if(!available||!signedIn)return null;
  return <><button type="button" className="v5-shell-inbox" data-pkr-v5-owned="inbox-button" data-testid="pkr-notification-centre" aria-expanded={inlineOpen} aria-label={'Notifications'+(unread?' ('+unread+' unread)':'')} onClick={()=>{setInlineOpen(true);void refresh()}}><PkrGlyph name="bell" size={19}/>{unread>0&&<b>{unread>99?'99+':unread}</b>}</button>{inlineOpen&&<AppDialog viewportSafe className="v5-owned-record-drawer pkr-notification-drawer" data-pkr-v5-owned="record-drawer" aria-label="Notifications" onDismiss={()=>setInlineOpen(false)}><header className="pkr-record-heading"><div><span>NOTIFICATIONS</span><h2>Your club alerts</h2></div><button type="button" onClick={()=>setInlineOpen(false)}>Close</button></header><div className="pkr-record-body">{items.map(item=><div className="pkr-record-row" key={item.id}><span><strong>{item.title}</strong><small>{item.body}</small></span>{!item.read_at&&<button type="button" disabled={!!busy} className="btn" onClick={()=>void change(item,'read')}>Mark read</button>}{!item.actioned_at&&<button type="button" disabled={!!busy} className="btn" onClick={()=>void change(item,'actioned')}>Archive alert</button>}<button type="button" className="btn" onClick={()=>openItem(item)}>Open</button></div>)}{!items.length&&<p>No saved alerts.</p>}{error&&<p role="alert">{error}</p>}</div><footer className="pkr-record-footer"><button type="button" onClick={()=>void refresh()}>Refresh alerts</button><button type="button" onClick={()=>setInlineOpen(false)}>Done</button></footer></AppDialog>}</>;
 }
 if(placement!=='page'){
  if(!available||!signedIn||!headerTarget)return null;
  return createPortal(<button type="button" className="v5-shell-inbox" data-pkr-v5-owned="inbox-button" data-testid="pkr-notification-centre" aria-label={'Notifications'+(unread?' ('+unread+' unread)':'')} onClick={()=>router.push('/account/notifications')}>
   <PkrGlyph name="bell" size={19}/>{unread>0&&<span className="v5-notification-dot" aria-hidden="true"/>}
  </button>,headerTarget);
 }
 return <main className="pkr-primary-page v5-notifications-frame" data-pkr-v5-owned="notifications-frame"><div className="v5-owned-inbox" data-pkr-v5-owned="notification-inbox" data-testid="pkr-notification-centre">
  <header className="page-head"><div><h1>Notifications</h1><p>Actionable updates from your club.</p></div><button type="button" className="btn" disabled={!signedIn} onClick={()=>void refresh()}><PkrGlyph name="refresh" size={17}/> Refresh alerts</button></header>
  {routeError&&<div role="alert" className="notice">{routeError}</div>}
  {!loaded?<p role="status" className="empty">Checking notification records…</p>:!signedIn?<p className="empty">Sign in to view your notifications. <a href="/mobile-login">Open sign-in</a></p>:error&&!available?<div role="alert" className="notice">{error}</div>:!available?<p role="status" className="empty">Notification records are not available for this account.</p>:<>
   <nav className="inbox-tabs" data-pkr-horizontal-scroll="true" aria-label="Notification filters">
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
