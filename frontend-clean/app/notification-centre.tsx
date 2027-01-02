'use client';
import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {api,fmtDate,getToken,type PkrNotification,type Event} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {inviteApi} from '@domain/invitation-api';
import {resolveNotification,unavailableAlert} from '@domain/notification-link';
import {filteredNotices,noticeDay,validNoticeDates} from '@domain/batch4-notices';
import {PushEnrollment} from './push-enrollment';
import {sameOriginReview,productionWorkspace,workspaceOrigin} from './review-scope';

type Area='Home'|'Games'|'Players'|'Results'|'Payments'|'Account';
export type AlertDestination={roomId:string;section:Area;tab?:string;gameId?:string;verifiedHref?:string};
type Inbox={available:boolean;unread:number;items:PkrNotification[];rooms:Event[]};
const categories={game:'Game night',rsvp:'RSVP',results:'Results',payment:'Payments',host:'Host alert'};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const stamp=(n:unknown):n is number=>count(n)&&n>0&&n<=253402300799;
const validTime=(n:unknown)=>n===null||stamp(n);
const sameItem=(a:PkrNotification,b:PkrNotification)=>a.id===b.id&&a.event_id===b.event_id&&a.category===b.category&&a.kind===b.kind&&a.target===b.target&&a.title===b.title&&a.body===b.body&&a.created_at===b.created_at;
const validText=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max;
async function readInbox(memberId:string):Promise<Inbox>{
 const token=getToken();if(!token)throw Error('Sign in to your original account.');
 const [me,rooms,raw]=await Promise.all([api.auth.me(),api.events.list(),api.notifications.list()]);
 if(me.id!==memberId||getToken()!==token||!Array.isArray(rooms)||rooms.some(r=>!id(r.id)||!validText(r.name,300)||!['host','cohost','member'].includes(r.role??''))||new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Account or approved clubs changed.');
 if(typeof raw.available!=='boolean'||!count(raw.unread)||!Array.isArray(raw.items)||raw.items.length>100||!raw.available&&(raw.items.length!==0||raw.unread!==0))throw Error('Saved notification register could not be verified.');
 const seen=new Set<string>();
 for(const n of raw.items){
  if(!n||!id(n.id)||!id(n.event_id)||!rooms.some(r=>r.id===n.event_id)||seen.has(n.id)||!Object.prototype.hasOwnProperty.call(categories,n.category)||!validText(n.kind,200)||!validText(n.title,140)||!validText(n.body,260)||!validText(n.target,2048)||!stamp(n.created_at)||!validTime(n.read_at)||!validTime(n.actioned_at)||n.actioned_at!==null&&n.read_at===null)throw Error('An unexpected saved alert requires review.');
  seen.add(n.id);
 }
 if(raw.unread<raw.items.filter(n=>n.read_at===null).length)throw Error('Saved unread count differs from the notification records.');
 return {...raw,rooms};
}
export async function resolveAlert(n:PkrNotification,rooms:Event[]):Promise<AlertDestination>{
 const v=await resolveNotification({kind:n.kind,eventId:n.event_id,target:n.target},rooms,id=>api.games.list(id),id=>inviteApi.game(id));
 if(v.gameId&&v.area!=='invited-game'){
  const saved=await api.games.get(v.gameId,{cache:'no-store'});
  if(saved.id!==v.gameId||saved.event_id!==v.roomId||saved.status!==v.status)throw Error(unavailableAlert);
 }
 const route=(section:Area,tab?:string):AlertDestination=>({roomId:v.roomId,section,tab});
 switch(v.area){
 case 'invited-game':return {...route('Games'),verifiedHref:v.path};
 case 'payments':return v.gameId?{...route('Payments'),verifiedHref:v.path}:route('Payments');
 case 'results':return v.gameId?{...route('Results'),verifiedHref:v.path}:route('Results','History');
 case 'rsvp':return {...route('Games',v.gameId?'RSVPs & sharing':undefined),gameId:v.gameId};
 case 'games':return {...route('Games','Overview'),gameId:v.gameId};
 case 'host-request':return {...route('Games','Overview'),verifiedHref:v.path};
 case 'approvals':return route('Players','Approvals');
 case 'invitations':return {...route('Players','Approvals'),verifiedHref:v.path};
 case 'players':return route('Players','Directory');
 case 'account':return route('Account','Notifications');
 default:return route('Home');
 }
}
export default function NotificationCentre({memberId,icon,onNavigate}:{memberId:string;icon:ReactNode;onNavigate:(v:AlertDestination)=>boolean}){
 const [data,setData]=useState<Inbox|null>(null),[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[filter,setFilter]=useState<'all'|'unread'|'action'|'archived'>('all'),[scope,setScope]=useState(''),[category,setCategory]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const sequence=useRef(0),lock=useRef(false),active=useRef(false),dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const refresh=useCallback(async()=>{if(lock.current)return;const seq=++sequence.current;setLoading(true);setError('');try{const result=await readInbox(memberId);if(active.current&&seq===sequence.current){setData(result);if(!result.available)setNotice('Saved notifications are not enabled for this account.')}}catch(e){if(active.current&&seq===sequence.current){setData(null);setError(e instanceof Error?e.message:'Saved notifications could not be refreshed.')}}finally{if(active.current&&seq===sequence.current)setLoading(false)}},[memberId]);
 useEffect(()=>{active.current=true;const url=new URL(window.location.href);if(url.searchParams.get('alerts')==='1'){url.searchParams.delete('alerts');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);setOpen(true)}void refresh();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},60000);return()=>{active.current=false;sequence.current++;window.clearInterval(timer)}},[refresh]);
 useEffect(()=>{if(open){dialog.current?.showModal()}else if(dialog.current?.open)dialog.current.close()},[open]);
 function close(){if(!lock.current){setOpen(false);requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}))}}
 async function action(n:PkrNotification,kind:'read'|'actioned'|'open'){
  if(lock.current||!data?.available||loading)return;
  lock.current=true;sequence.current++;setBusy(n.id);setError('');setNotice('');
  const token=getToken();
  try{
   const before=await readInbox(memberId),current=before.items.find(x=>sameItem(n,x));
   if(!before.available||!current)throw Error('This saved alert changed or is no longer available. Refresh before proceeding.');
   let target:AlertDestination|undefined;
   if(kind==='open')target=await resolveAlert(current,before.rooms);
   if(!active.current||getToken()!==token)return;
   if(kind==='actioned'&&!current.actioned_at||kind!=='actioned'&&!current.read_at){
    const ack=await api.notifications.update(n.id,kind==='actioned'?'actioned':'read');
    if(!ack.ok)throw Error('The notification update was not acknowledged.');
   }
   const after=await readInbox(memberId),saved=after.items.find(x=>sameItem(current,x));
   if(!after.available||!saved||!saved.read_at||kind==='actioned'&&!saved.actioned_at)throw Error('The saved notification status could not be verified.');
   if(!active.current||getToken()!==token)return;
   setData(after);
   if(target){if(target.verifiedHref){setOpen(false);window.location.assign(target.verifiedHref)}else{if(!onNavigate(target))throw Error('The approved club is not available in this workspace. Refresh your account before opening it.');setOpen(false)}}
   else setNotice(kind==='actioned'?'Alert archived and verified. No underlying record was changed.':'Alert marked read and verified.');
  }catch(e){if(active.current&&getToken()===token){setError((e instanceof Error?e.message:'Notification action not verified.')+' Refresh alerts before retrying.');setData(null)}}
  finally{lock.current=false;if(active.current){setBusy('');setLoading(false)}}
 }
 const items=data?.available?filteredNotices(data.items,{room:scope,category,state:filter,from,to}):[];
 const unread=data?.available?data.unread:0;
 return <><button ref={trigger} type="button" className="icon-btn notification-trigger" aria-label={'Open notification centre'+(unread?' ('+unread+' unread)':'')} aria-expanded={open} onClick={()=>{setOpen(true);setNotice('');void refresh()}}>{icon}{unread>0&&<span className="notification-count" aria-hidden="true">{unread>99?'99+':unread}</span>}</button>{open&&<dialog ref={dialog} className="dialog notification-dialog" aria-label="Notifications" onCancel={e=>{e.preventDefault();close()}}><header className="dialog-head"><div><h2>Notifications</h2><p className="muted">Saved alerts across your approved clubs. Device delivery is checked separately.</p></div><button className="icon-btn" aria-label="Close notifications" disabled={!!busy} onClick={close}>×</button></header><div className="dialog-body"><div className="actions alert-toolbar"><button className="btn link" disabled={!!busy||loading} onClick={()=>void refresh()}>Refresh alerts</button>{data?.available&&<span className="pill">{data.unread} unread across your clubs</span>}</div>{loading&&!data?<p role="status">Checking saved alerts…</p>:data?.available?<><div className="segment" role="group" aria-label="Notification filters">{([['all','All'],['unread','Unread'],['action','To action'],['archived','Archived']] as const).map(([v,t])=><button key={v} aria-pressed={filter===v} disabled={!!busy} onClick={()=>setFilter(v)}>{t}</button>)}</div><label className="field"><span>Club</span><select aria-label="Notification club" value={scope} disabled={!!busy} onChange={e=>setScope(e.target.value)}><option value="">All approved clubs</option>{data.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label className="field"><span>Category</span><select aria-label="Notification category" value={category} disabled={!!busy} onChange={e=>setCategory(e.target.value)}><option value="">All categories</option>{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><div className="filters"><label className="field"><span>From (Brisbane)</span><input type="date" aria-label="Notifications from" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="field"><span>To (inclusive)</span><input type="date" aria-label="Notifications to" value={to} onChange={e=>setTo(e.target.value)}/></label></div>{!validNoticeDates(from,to)&&<p role="alert">Choose valid notification dates in order.</p>}<button className="btn link" onClick={()=>{setScope('');setCategory('');setFilter('all');setFrom('');setTo('')}}>Clear alert filters</button><p className="muted">{items.length} of {data.items.length} loaded saved alerts</p><div className="rows">{items.map((n,index)=><div key={n.id}>{(index===0||noticeDay(items[index-1].created_at)!==noticeDay(n.created_at))&&<h3 className="muted">{noticeDay(n.created_at)} · Brisbane</h3>}<article className="row notification-record"><span className="copy"><strong>{n.title}</strong><small>{n.body}</small><small>{categories[n.category]} · {data.rooms.find(r=>r.id===n.event_id)?.name} · {fmtDate(n.created_at)}</small><span className={'pill'+(!n.read_at?' green':'')}>{n.actioned_at?'Archived':n.read_at?'Read':'Unread'}</span></span><div className="actions alert-row-actions"><button className="btn" disabled={!!busy||loading} onClick={()=>void action(n,'open')}>Open alert</button>{!n.read_at&&<button className="btn link" disabled={!!busy||loading} onClick={()=>void action(n,'read')}>Mark read</button>}{!n.actioned_at&&<button className="btn link" disabled={!!busy||loading} onClick={()=>void action(n,'actioned')}>Archive alert</button>}</div></article></div>)}</div>{!items.length&&<p className="empty">No matching saved alerts.</p>}{data.items.length===100&&<p className="muted">Showing up to the latest 100 alerts. The unread count includes older records.</p>}</>:!error?<p className="notice">Saved notifications are not available for this account.</p>:null}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}<p className="muted">Reading or archiving an alert never confirms a payment, approves a member or changes a saved result.</p><button className="btn" disabled={!!busy} onClick={()=>{if(onNavigate({roomId:scope||data?.rooms[0]?.id||'',section:'Account',tab:'Notifications'}))setOpen(false);else setError('Choose an approved club before managing notification preferences.')}}>Notification preferences</button></div></dialog>}</>
}
export function DeviceDelivery({roomId,memberId}:{roomId:string;memberId:string}){
 const [result,setResult]=useState<{permission:string;installed:boolean;worker:string;status:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');const alive=useRef(false),lock=useRef(false);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function inspect(){
  if(lock.current)return;lock.current=true;setBusy(true);setResult(null);setError('');
  try{
   await verifyAccess(roomId,memberId);
   const permission=typeof Notification==='undefined'?'Unsupported':Notification.permission;
   const installed=window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
   let worker='Not registered',status='Not verified';
   if('serviceWorker'in navigator){
    const reg=await navigator.serviceWorker.getRegistration();
    if(reg){
     const path=reg.active?new URL(reg.active.scriptURL):null;
     const clean=path?.origin===location.origin&&path.pathname==='/pkr-clean-sw.js';
     worker=clean?'Clean workspace worker active':'Existing or inactive worker — not changed';
     if(clean&&permission==='granted'&&reg.pushManager){const sub=await reg.pushManager.getSubscription();if(sub){const saved=await api.events.pushStatus(roomId,sub.endpoint);if(typeof saved.subscribed!=='boolean')throw Error('Server registration could not be verified.');status=saved.subscribed?'Server registration verified; delivery not tested':'Not registered for this club'}else status='No saved browser subscription'}
    }
   }
   if(alive.current)setResult({permission,installed,worker,status})
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Device delivery check unavailable.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 if(productionWorkspace)return <section className="panel"><header className="section-head"><div><h2>Delivery and preferences</h2><p>Current device status is shown above.</p></div></header><p className="muted">Use the status card to register, disable or send a real test for this club. Browser and phone settings control delivery and sound. Saved notifications remain available even when push is off.</p><a className="btn link" href={'/account?room='+encodeURIComponent(roomId)+'#settings-notifications'}>Advanced device settings</a></section>;
 if(sameOriginReview)return <section className="panel"><header className="section-head"><div><h2>Device delivery</h2><p>{productionWorkspace?'Existing PKR installation retained':'Existing staging installation retained'}</p></div></header><p className="notice">Saved notifications are available in this workspace. {productionWorkspace?'Use the existing installation and device controls; this workspace does not replace the service worker.':'Review push enrolment and service-worker replacement are disabled on the shared staging origin.'}</p><a className="btn" href="/install">Existing installation guide</a><a className="btn link" href="/account">Existing device notification controls</a></section>;
 return <><section className="panel"><header className="section-head"><div><h2>Device delivery</h2><p>Current installation and notification readiness</p></div></header><p className="muted">The saved inbox works independently of system push. No permission prompt, service-worker replacement, subscription or test push is initiated by this check.</p><button className="btn" disabled={busy} onClick={()=>void inspect()}>Check device notification readiness</button>{result&&<div className="kv"><div><span>Browser permission</span><b>{result.permission}</b></div><div><span>Installation</span><b>{result.installed?'Standalone':'Browser'}</b></div><div><span>Service worker</span><b>{result.worker}</b></div><div><span>Club push registration</span><b>{result.status}</b></div></div>}{error&&<p role="alert" className="notice">{error}</p>}<p className="notice">Install the isolated PWA first. Use the explicit review connection controls below. Real-device notification delivery still requires integration acceptance. Existing approved push settings remain available in the original app.</p><a className="btn" href="/install">Open installation and reconnect guide</a><a className="btn link" href={workspaceOrigin+'/account'}>Open existing device notification controls</a></section><PushEnrollment key={memberId+':'+roomId} roomId={roomId} memberId={memberId}/></>
}
