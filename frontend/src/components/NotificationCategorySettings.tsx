'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken,subscribeAuthSession} from '@/lib/api';
import {confirmSavedSetting,preferenceMatches,quietMatches,type QuietSetting} from '@/lib/notification-setting-readback';
const labels:Record<string,string>={
 game:'Game schedules, changes and reminders',rsvp:'RSVP and waitlist updates',
 results:'Results, chips and cash-outs',payment:'Payments and settlement reminders',
 host:'Membership approvals and host actions'
};
type Scope={club:string;token:string};
const token=()=>{try{return getToken()}catch{return null}};
export default function NotificationCategorySettings({eventId,canManage=true}:{eventId:string;canManage?:boolean}){
 const [rows,setRows]=useState<Array<{category:string;enabled:boolean}>>([]);
 const [available,setAvailable]=useState(false),[loaded,setLoaded]=useState(false);
 const [status,setStatus]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(''),[revision,setRevision]=useState(0);
 const [quietEnabled,setQuietEnabled]=useState(false),[start,setStart]=useState(22),[end,setEnd]=useState(8),[zone,setZone]=useState('Australia/Brisbane');
 const scope=useRef<Scope|null>(null),lock=useRef<Scope|null>(null);
 const active=(s:Scope)=>scope.current===s&&token()===s.token;
 useEffect(()=>subscribeAuthSession(()=>{if(scope.current&&token()!==scope.current.token){scope.current=null;lock.current=null;setRows([]);setAvailable(false);setLoaded(false);setBusy('');setRevision(v=>v+1)}},false),[]);
 useEffect(()=>{
  if(!eventId)return;
  const t=token();setStatus('');setError('');setBusy('');setRows([]);setAvailable(false);setLoaded(false);
  if(!t){scope.current=null;setLoaded(true);setError('Sign in to view alert preferences.');return}
  const current={club:eventId,token:t};scope.current=current;
  Promise.all([api.notifications.preferences(eventId),api.notifications.quietHours(eventId)]).then(([r,q])=>{
   if(!active(current))return;if(!r.available||!q.available)return;
   if(!Array.isArray(r.preferences)||new Set(r.preferences.map(p=>p.category)).size!==r.preferences.length||r.preferences.some(p=>typeof p.enabled!=='boolean'))throw Error('Invalid alert preferences');
   quietMatches(q,q.quiet);
   setRows(r.preferences);setAvailable(true);setQuietEnabled(!!q.quiet);
   setStart(q.quiet?.start_hour??22);setEnd(q.quiet?.end_hour??8);setZone(q.quiet?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||'Australia/Brisbane');
  }).catch(()=>{if(active(current))setError('Alert preferences could not be loaded. Please retry.')}).finally(()=>{if(active(current))setLoaded(true)});
  return()=>{if(scope.current===current)scope.current=null;if(lock.current===current)lock.current=null};
 },[eventId,revision]);
 async function save<T>(label:string,read:()=>Promise<T>,write:()=>Promise<unknown>,matches:(v:T)=>boolean,apply:(v:T)=>void){
  const current=scope.current;if(!current||!active(current)||current.club!==eventId||lock.current||!available)return;
  lock.current=current;setBusy(label);setError('');setStatus('');
  try{const saved=await confirmSavedSetting(read,write,matches,()=>active(current));if(active(current)){apply(saved);setStatus('Saved and verified.')}}
  catch(e){if(active(current))setError(e instanceof Error?e.message:'Change could not be verified. Review and retry.')}
  finally{if(lock.current===current)lock.current=null;if(active(current))setBusy('')}
 }
 function toggle(category:string,enabled:boolean){if(category==='host'&&!canManage)return;void save(category,()=>api.notifications.preferences(eventId),()=>api.notifications.setPreference(eventId,category,enabled),r=>preferenceMatches(r,category,enabled),r=>setRows(r.preferences))}
 function saveQuiet(enabled:boolean){
  const timezone=zone.trim();if(enabled&&start===end){setError('Choose different start and finish hours.');return}
  if(enabled)try{new Intl.DateTimeFormat('en-AU',{timeZone:timezone})}catch{setError('Enter a valid timezone, such as Australia/Brisbane.');return}
  const desired:QuietSetting|null=enabled?{start_hour:start,end_hour:end,timezone}:null;
  void save('quiet',()=>api.notifications.quietHours(eventId),()=>api.notifications.setQuietHours(eventId,enabled,start,end,timezone),r=>quietMatches(r,desired),r=>{setQuietEnabled(!!r.quiet);if(r.quiet){setStart(r.quiet.start_hour);setEnd(r.quiet.end_hour);setZone(r.quiet.timezone)}});
 }
 if(!eventId)return null;
 if(!loaded||!available)return <div aria-busy={!loaded}><p role={error?'alert':'status'}>{!loaded?'Checking alert preferences…':error||'Alert preferences are not available for this club.'}</p>{loaded&&<button type="button" className="pkr-primary-outline" onClick={()=>setRevision(v=>v+1)}>Retry alert preferences</button>}</div>;
 return <section className="pkr-primary-panel pkr-notification-preferences" aria-busy={!!busy}>
  <h2>Choose your alerts</h2><p>Set which updates you want from this poker club. Important updates remain available in the PKR notification centre.</p>
  {rows.filter(r=>r.category!=='host'||canManage).map(r=><label key={r.category} className="pkr-alert-choice"><span>{labels[r.category]||r.category}</span><input type="checkbox" checked={r.enabled} disabled={!!busy} onChange={e=>toggle(r.category,e.target.checked)} aria-label={labels[r.category]||r.category}/></label>)}
  <div className="pkr-quiet-hours"><strong>Quiet hours</strong><p>Mute device alerts overnight. Updates remain in your PKR inbox, but time-sensitive alerts are not resent after the quiet period.</p>
    <label className="pkr-alert-choice"><span>Enable quiet hours</span><input type="checkbox" checked={quietEnabled} disabled={!!busy} onChange={e=>saveQuiet(e.target.checked)}/></label>
    <div className="pkr-quiet-times">
      <label>From <select aria-label="Quiet hours start" value={start} disabled={!!busy} onChange={e=>{setStart(Number(e.target.value));setStatus('')}}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
      <label>To <select aria-label="Quiet hours end" value={end} disabled={!!busy} onChange={e=>{setEnd(Number(e.target.value));setStatus('')}}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
    </div><label>Timezone <input type="text" value={zone} disabled={!!busy} onChange={e=>{setZone(e.target.value);setStatus('')}} aria-label="Quiet hours timezone"/></label>
    {quietEnabled&&<button type="button" className="pkr-primary-outline" disabled={!!busy} onClick={()=>saveQuiet(true)}>Save quiet hours</button>}
  </div>{busy&&<p role="status">Checking and saving your setting…</p>}{error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}
 </section>;
}
