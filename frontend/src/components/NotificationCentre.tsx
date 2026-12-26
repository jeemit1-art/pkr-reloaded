'use client';
import {useCallback,useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,getToken,type PkrNotification} from '@/lib/api';
import './notification-centre.css';
import PkrGlyph from '@/components/PkrGlyph';

const labels:Record<string,string>={game:'Game night',rsvp:'RSVP',results:'Results',payment:'Payments',host:'Host alert'};
function safePath(value:string){
 try{
  const url=new URL(value,window.location.origin);
  return url.origin===window.location.origin&&/^\/(dashboard|events|games|schedule|insights|install|payments|results|account)(\/|$)/.test(url.pathname)?
    url.pathname+url.search:'/dashboard';
 }catch{return '/dashboard'}
}
export default function NotificationCentre({placement='floating'}:{placement?:'floating'|'inline'}={}){
 const router=useRouter();
 const [open,setOpen]=useState(false);
 const [items,setItems]=useState<PkrNotification[]>([]);
 const [unread,setUnread]=useState(0);
 const [available,setAvailable]=useState(false);
 const [error,setError]=useState('');
 const [filter,setFilter]=useState<'all'|'unread'|'action'>('all');
 const [busy,setBusy]=useState('');
 const refresh=useCallback(async()=>{
   if(!getToken())return;
   try{
    const data=await api.notifications.list();
    setItems(data.items);setUnread(data.unread);setAvailable(data.available);setError('');
    if(data.available&&'setAppBadge' in navigator){
      const badge=navigator as Navigator&{setAppBadge?:(n:number)=>Promise<void>;clearAppBadge?:()=>Promise<void>};
      void (data.unread?badge.setAppBadge?.(data.unread):badge.clearAppBadge?.())?.catch(()=>{});
    }
   }catch{setError('Notifications could not be refreshed. Check your connection.')}
 },[]);
 useEffect(()=>{
  if(!getToken())return;
  void refresh();
  // Poll only when the app is visible, so missed alerts remain accessible.
  const poll=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},60000);
  const visible=()=>{if(document.visibilityState==='visible')void refresh()};
  window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  return()=>{window.clearInterval(poll);window.removeEventListener('focus',visible);document.removeEventListener('visibilitychange',visible)};
 },[refresh]);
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
  setOpen(false);router.push(safePath(item.target));
 }
 // The Worker may not have the additive schema deployed yet. Hide the centre until
 // the server explicitly reports that the feature is available.
 if(!available)return null;
 const shown=items.filter(x=>filter==='all'||(filter==='unread'?!x.read_at:!x.actioned_at));
 return <div className={"pkr-alert-centre"+(placement==="inline"?" pkr-alert-centre--inline":"")} data-testid="pkr-notification-centre">
   <button type="button" className="pkr-alert-bell" aria-label={'Notifications'+(unread?' ('+unread+' unread)':'')}
     aria-expanded={open} onClick={()=>{setOpen(x=>!x);void refresh();}}>
    <PkrGlyph name="bell" size={20}/><span className="pkr-alert-bell-word">Alerts</span>
    {unread>0&&<b className="pkr-alert-count">{unread>99?'99+':unread}</b>}
   </button>
   {open&&<div className="pkr-alert-overlay">
    <section className="pkr-alert-panel" aria-label="Your PKR notifications">
     <header><span className="pkr-alert-kicker">PKR · THE NIGHT IS ON</span>
      <button type="button" aria-label="Close notifications" onClick={()=>setOpen(false)}>×</button>
      <h2>Notifications</h2><p>Game nights, RSVPs, payments and host actions. Archiving an alert does not complete a payment or approve a request.</p>
     </header>
     <nav aria-label="Notification filters">
      {(['all','unread','action'] as const).map(v=><button key={v} type="button" onClick={()=>setFilter(v)}
        aria-pressed={filter===v}>{v==='all'?'All':v==='unread'?'Unread':'To action'}</button>)}
     </nav>
     <div className="pkr-alert-items">
       {!shown.length&&<p className="pkr-alert-empty">You're all caught up.</p>}
       {shown.map(item=><article key={item.id} className={item.read_at?'pkr-alert-item':'pkr-alert-item unread'}>
        <button type="button" className="pkr-alert-item-main" onClick={()=>openItem(item)}>
         <span className="pkr-alert-category">{labels[item.category]||'PKR'} · {new Date(item.created_at*1000).toLocaleDateString('en-AU')}</span>
         <strong>{item.title}</strong><span>{item.body}</span>
        </button>
        <div className="pkr-alert-item-actions">
         {!item.read_at&&<button type="button" disabled={!!busy} onClick={()=>void change(item,'read')}>Mark read</button>}
         {!item.actioned_at&&<button type="button" disabled={!!busy} onClick={()=>void change(item,'actioned')}>Archive alert</button>}
        </div>
       </article>)}
     </div>
     {error&&<p role="status" className="pkr-alert-error">{error}</p>}
     <footer><button type="button" onClick={()=>void refresh()}>Refresh alerts</button>
      <button type="button" onClick={()=>{setOpen(false);router.push('/account')}}>Notification settings ↗</button></footer>
    </section>
   </div>}
 </div>;
}
