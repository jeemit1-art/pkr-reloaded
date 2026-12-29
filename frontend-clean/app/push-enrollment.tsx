'use client';
import {useEffect,useRef,useState} from 'react';
import {inspectConnection,connectReviewPush,disconnectReviewPush} from './push-connection';
type Result=Awaited<ReturnType<typeof inspectConnection>>;
export function PushEnrollment({roomId,memberId}:{roomId:string;memberId:string}){
 const [data,setData]=useState<Result|null>(null),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function run(action:'check'|'connect'|'disconnect'|'permission'){
  if(lock.current||action!=='check'&&!consent)return;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{
   // Permission must originate from an explicit browser gesture, before any
   // asynchronous API call. It never attaches a subscription by itself.
   if(action==='permission'){
    if(data?.state!=='unbound'||data.permission!=='default'||typeof Notification==='undefined')throw Error('Recheck permission first.');
    await Notification.requestPermission();
   }else if(action==='connect'){
    if(data?.state!=='unbound'||data.permission!=='granted')throw Error('Check permission and the existing subscription first.');
    await connectReviewPush(memberId,roomId);
    if(active.current)setNotice('Account-bound browser and server registration saved and verified. Delivery has not been tested.');
   }else if(action==='disconnect'){
    if(data?.state!=='pending'&&data?.state!=='registered')throw Error('No verified original connection can be disconnected here.');
    const removed=await disconnectReviewPush(memberId,roomId);
    if(active.current)setNotice(removed?'Club registration and browser subscription disconnected and verified.':'Browser subscription disconnected; the previous server registration could not be fully verified.');
   }
   const next=await inspectConnection(memberId,roomId);if(active.current)setData(next);
  }catch(e){if(active.current){setData(null);setError((e instanceof Error?e.message:'Review connection unavailable.')+' Recheck the connection before retrying.')}}
  finally{lock.current=false;if(active.current){setBusy(false);setConsent(false)}}
 }
 return <section className="panel"><header className="section-head"><div><h2>Connect this review device</h2><p>Explicit enrolment for one account and one club</p></div></header><p className="muted">Use only your private installation. Browser permission, server registration and actual push delivery are separate checks. Real delivery is disabled by the staging server.</p><button className="btn" disabled={busy} onClick={()=>void run('check')}>Check review push connection</button>{data&&<><div className="kv"><div><span>Browser permission</span><b>{data.permission}</b></div><div><span>Connection status</span><b>{data.state}</b></div></div><p className="notice">{data.message}</p>{['unbound','registered','pending'].includes(data.state)&&<><label className="row"><span className="copy">I confirm this private device and current club connection.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm private device connection" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/></label>{data.state==='unbound'&&data.permission==='default'&&<button className="btn" disabled={!consent||busy} onClick={()=>void run('permission')}>Request browser notification permission</button>}{data.state==='unbound'&&data.permission==='granted'&&<button className="btn primary" disabled={!consent||busy} onClick={()=>void run('connect')}>Connect verified club notifications</button>}{['registered','pending'].includes(data.state)&&<button className="btn" disabled={!consent||busy} onClick={()=>void run('disconnect')}>Disconnect review notifications</button>}</>}</>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}<a className="btn link" href="/install">Prepare review installation</a></section>
}
