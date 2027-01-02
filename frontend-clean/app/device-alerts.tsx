'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useNotificationVisit} from './use-notification-visit';
import {api,getToken} from '@domain/api';
import {subscribePush,unsubscribePush} from '@domain/push';
import {usePushTestRetry} from './use-push-test-retry';
import {pushTestButtonLabel} from '@domain/push-test-retry';
import {useWebDelivery,recordedWebTest} from './use-web-delivery';
import {permissionLabel,registrationLabel,evidenceLabel,setupHelp} from '@domain/device-delivery';
import {verifyAccess} from './verified-actions';
import {productionWorkspace} from './review-scope';
import {ClubNotificationStatus} from './club-notification-status';
import {NotificationDeliveryPolicyPanel,NotificationDeliveryReportPanel} from './notification-delivery-panels';
import {classifyDevice,showDeviceAlert,alertCopy,type AlertState,type DeviceFacts} from './device-alert-state';

const originalRegistration=async()=>{
 if(!('serviceWorker'in navigator))return null;
 // Read only. The static workspace is intentionally not allowed to replace
 // or install a service worker. Existing /install and /account do that.
 const r=await navigator.serviceWorker.getRegistration('/dashboard');
 if(!r?.active||r.active.state!=='activated'||new URL(r.active.scriptURL).origin!==location.origin||new URL(r.active.scriptURL).pathname!=='/sw.js'||!r.pushManager)return null;
 return r;
};
const currentPermission=():DeviceFacts['permission']=>typeof Notification==='undefined'?'unsupported':Notification.permission;
const installed=()=>window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
async function readDevice(roomId:string):Promise<AlertState>{
 const facts:DeviceFacts={permission:currentPermission(),installed:installed(),ios:/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),secure:window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window,worker:false,subscription:false,registered:null};
 if(facts.ios&&!facts.installed||!facts.secure||facts.permission==='unsupported'||facts.permission==='denied')return classifyDevice(facts);
 const r=await originalRegistration();facts.worker=!!r;
 if(r&&facts.permission==='granted'){
  const sub=await r.pushManager.getSubscription();facts.subscription=!!sub;
  if(sub){const status=await api.events.pushStatus(roomId,sub.endpoint);if(typeof status.subscribed!=='boolean')throw Error('Unexpected registration response.');facts.registered=status.subscribed}
 }
 return classifyDevice(facts);
}

/** The prompt is inline and never blocks navigation or gameplay. Every app
 * open and foreground return rechecks permission and server registration.
 * No permission prompt, registration, test send or opt-in occurs on mount. */
export function DeviceAlerts({roomId,memberId,account,host=false,canManage=false,home=false,openSettings}:{roomId:string;memberId:string;account:boolean;host?:boolean;canManage?:boolean;home?:boolean;openSettings?:()=>void}){
 const retrySeconds=usePushTestRetry(roomId);
 const delivery=useWebDelivery(roomId,memberId,account&&productionWorkspace);
 const [status,setStatus]=useState<AlertState>('checking'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[testResult,setTestResult]=useState<{ok:boolean;message:string}|null>(null);
 const {dismissed,dismiss}=useNotificationVisit(memberId,roomId,status==='enabled');
 const active=useRef(false),sequence=useRef(0),lock=useRef(false),lastVisible=useRef(true);
 const settings='/account?room='+encodeURIComponent(roomId)+'#settings-notifications';
 const setup='/install?group='+encodeURIComponent(roomId);
 const refresh=useCallback(async()=>{
  if(lock.current)return;
  const seq=++sequence.current,token=getToken();
  if(!token){setStatus('unknown');return}
  try{
   const next=await readDevice(roomId);
   if(active.current&&sequence.current===seq&&getToken()===token)setStatus(next);
  }catch{if(active.current&&sequence.current===seq)setStatus('unknown')}
 },[roomId,memberId]);
 useEffect(()=>{
  active.current=true;lastVisible.current=document.visibilityState==='visible';if(!productionWorkspace)return()=>{active.current=false;++sequence.current};void refresh();
  const resume=()=>{if(document.visibilityState==='visible'){if(!lastVisible.current){lastVisible.current=true;void refresh()}}else lastVisible.current=false};
  const pageShow=(e:PageTransitionEvent)=>{if(e.persisted)void refresh()},focus=()=>void refresh(),changed=()=>void refresh();
  document.addEventListener('visibilitychange',resume);window.addEventListener('pageshow',pageShow);window.addEventListener('focus',focus);window.addEventListener('pkr:push-changed',changed);
  return()=>{active.current=false;++sequence.current;document.removeEventListener('visibilitychange',resume);window.removeEventListener('pageshow',pageShow);window.removeEventListener('focus',focus);window.removeEventListener('pkr:push-changed',changed)};
 },[refresh]);
 async function action(kind:'enable'|'disable'|'test'){
  if(lock.current||!productionWorkspace)return;
  if(kind==='test'&&retrySeconds>0)return;
  const token=getToken();if(!token)return;
  lock.current=true;++sequence.current;setBusy(true);setNotice('');setTestResult(null);
  const unchanged=()=>{if(!active.current||getToken()!==token)throw Error('Your account or selected club changed. Reopen notification settings.')};
  try{
   // Browser/OS permission must be requested directly in a user's click.
   if(kind==='enable'&&currentPermission()==='default'){
    const permission=await Notification.requestPermission();
    if(permission!=='granted'){setStatus(permission==='denied'?'blocked':'off');setNotice('Notifications were not allowed. You can enable them in device settings.');return}
   }
   unchanged();await verifyAccess(roomId,memberId);unchanged();
   const r=await originalRegistration();if(!r){setStatus('install');setNotice('Open the existing installation guide to prepare this device.');return}
   if(kind==='enable'){
    if(currentPermission()!=='granted')throw Error('Allow notification permission first.');
    if(!await subscribePush(roomId,memberId))throw Error('Registration could not be completed. Recheck the device before retrying.');
    unchanged();const after=await readDevice(roomId);unchanged();setStatus(after);
    if(after!=='enabled')throw Error('The server did not verify this device registration.');
    setNotice('Notifications registered for this club. Send a test to confirm actual delivery.');
   }else{
    const sub=await r.pushManager.getSubscription();unchanged();
    if(!sub||!(await api.events.pushStatus(roomId,sub.endpoint)).subscribed)throw Error('This device registration is no longer confirmed.');
    unchanged();
    if(kind==='disable'){
     if(!await unsubscribePush(roomId))throw Error('Opt-out was not confirmed.');
     unchanged();const after=await readDevice(roomId);unchanged();setStatus(after);
     if(after==='enabled'||after==='unknown')throw Error('Opt-out could not be verified.');
     setNotice('Notifications disabled for this club on this device. Your saved inbox remains available.');
    }else{
     const ack=await recordedWebTest(roomId,memberId);unchanged();
     setTestResult({ok:ack.accepted===true,message:ack.accepted===true?'Push provider accepted the test. Check your device notification centre; receipt is not confirmed.':'The push service rejected the test. Check registration and retry.'});
    }
   }
  }catch(e){if(active.current){const message=e instanceof Error?e.message:'Notification action not verified.';if(kind==='test')setTestResult({ok:false,message:'Test not sent or not confirmed: '+message});else{setNotice(message);setStatus('unknown')}}}
  finally{lock.current=false;if(active.current){setBusy(false);void refresh();void delivery.recheck()}}
 }
 // Staging never enrols or sends real pushes. The isolated review workspace
 // retains its own existing test enrollment controls.
 if(!productionWorkspace)return null;
 if(home&&!account&&status==='enabled')return <div className="home-notification-indicator" data-notification-state="enabled"><button type="button" className="btn link" onClick={openSettings} aria-label="Notifications enabled — manage notifications">Notifications enabled · Manage</button></div>;
 if(!showDeviceAlert(status,account,dismissed))return null;
 if(!account){if(!home)return null;return <div className="home-notification-indicator" data-testid="home-notification-reminder" data-notification-state={status}><span>{alertCopy[status].title}</span><button type="button" className="btn link" onClick={openSettings}>Manage notifications</button><button type="button" className="btn link" onClick={dismiss}>Not now</button></div>}
 const copy=alertCopy[status];
 return <section className="panel" aria-label="Device notification status" data-notification-state={status}>
  <header className="section-head"><div><h2>{copy.title}</h2><p>{copy.detail}</p></div><span className={'pill'+(status==='enabled'?' green':'')}>{status==='enabled'?'On':status==='checking'?'Checking':status==='unknown'?'Unverified':'Action needed'}</span></header>
  {status!=='checking'&&<div className="actions">
   {status==='off'&&<button className="btn primary" disabled={busy} onClick={()=>void action('enable')}>Enable notifications</button>}
   {status==='install'&&<a className="btn primary" href={setup}>Set up notifications</a>}
   {status==='blocked'&&<a className="btn primary" href={settings}>Open notification controls</a>}
   {status==='enabled'&&account&&<><button className="btn primary" disabled={busy||retrySeconds>0} onClick={()=>void action('test')}>{pushTestButtonLabel(retrySeconds,'Send a real test notification',busy)}</button><button className="btn" disabled={busy} onClick={()=>void action('disable')}>Disable for this club</button></>}
   <button className="btn" disabled={busy||delivery.checking} onClick={()=>{void refresh();void delivery.recheck()}}>Check again</button>
   {!account&&status!=='enabled'&&<button className="btn link" disabled={busy} onClick={dismiss}>Not now</button>}
   {account&&<a className="btn link" href={settings}>Existing device controls</a>}
  </div>}
  {notice&&<p role="status" className="notice">{notice}</p>}
  {account&&testResult&&<p role={testResult.ok?'status':'alert'} className="notice">{testResult.message}</p>}
  {account&&<details className="v2-delivery-details"><summary>Delivery details</summary><p>Device permission: {permissionLabel(delivery.facts.permission)}</p><p>Club registration: {delivery.checking?'Checking…':registrationLabel(delivery.facts.registered)}</p><p>{evidenceLabel(delivery.facts.evidence)}</p>{delivery.facts.evidence?.outcome==='accepted'&&!delivery.facts.evidence.receivedAt&&<button className="btn" disabled={busy||delivery.checking||delivery.facts.registered!==true} onClick={()=>void delivery.confirm().then(()=>setNotice('Receipt confirmed on this device.')).catch(e=>setNotice(e instanceof Error?e.message:'Receipt could not be saved.'))}>I received the test</button>}<p className="muted">{setupHelp(delivery.facts.platform,delivery.facts.installed,delivery.facts.permission)}</p><p className="muted">Status is for this device and selected club only. Saved alerts are separate from device delivery.</p></details>}
  {account&&<details className="v2-delivery-details"><summary>Club notification diagnostics</summary><ClubNotificationStatus key={memberId+':'+roomId} memberId={memberId} registration={originalRegistration} disabled={busy}/><NotificationDeliveryPolicyPanel roomId={roomId} memberId={memberId} canManage={canManage}/>{host&&<NotificationDeliveryReportPanel roomId={roomId} memberId={memberId} host/>}</details>}
 </section>
}
