'use client';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
const labels:Record<string,string>={
 game:'Game schedules, changes and reminders',rsvp:'RSVP and waitlist updates',
 results:'Results, chips and cash-outs',payment:'Payments and settlement reminders',
 host:'Membership approvals and host actions'
};
export default function NotificationCategorySettings({eventId,canManage=true}:{eventId:string;canManage?:boolean}){
 const [rows,setRows]=useState<Array<{category:string;enabled:boolean}>>([]);
 const [available,setAvailable]=useState(false),[loaded,setLoaded]=useState(false);
 const [status,setStatus]=useState('');
 const [busy,setBusy]=useState('');
 const [quietEnabled,setQuietEnabled]=useState(false);
 const [start,setStart]=useState(22);
 const [end,setEnd]=useState(8);
 const [zone,setZone]=useState('Australia/Brisbane');
 useEffect(()=>{
  if(!eventId)return;
  let active=true;setStatus('');setRows([]);setAvailable(false);setLoaded(false);
  Promise.all([api.notifications.preferences(eventId),api.notifications.quietHours(eventId)]).then(([r,q])=>{
    if(!active)return;
    setRows(r.preferences);setAvailable(r.available&&q.available);
    if(q.quiet){setQuietEnabled(true);setStart(q.quiet.start_hour);setEnd(q.quiet.end_hour);setZone(q.quiet.timezone)}
    else{setQuietEnabled(false);setZone(Intl.DateTimeFormat().resolvedOptions().timeZone||'Australia/Brisbane')}
  }).catch(()=>{if(active)setStatus('Preferences are temporarily unavailable.')}).finally(()=>{if(active)setLoaded(true)});
  return()=>{active=false};
 },[eventId]);
 async function toggle(category:string,enabled:boolean){
  setBusy(category);setStatus('');
  try{await api.notifications.setPreference(eventId,category,enabled);
   setRows(old=>old.map(x=>x.category===category?{...x,enabled}:x));
  }catch{setStatus('Could not save preference. Please retry.')}
  finally{setBusy('')}
 }
 async function saveQuiet(enabled:boolean){
   setBusy('quiet');setStatus('');
   try{await api.notifications.setQuietHours(eventId,enabled,start,end,zone);setQuietEnabled(enabled)}
   catch{setStatus('Could not update quiet hours. Choose different start and end hours.')}
   finally{setBusy('')}
 }
 if(!eventId)return null;
 if(!loaded||!available)return <p role="status">{!loaded?'Checking alert preferences…':status||'Alert preferences are not available for this club.'}</p>;
 return <section className="pkr-primary-panel pkr-notification-preferences">
  <h2>Choose your alerts</h2>
  <p>Set which updates you want from this poker club. Important updates remain available in the PKR notification centre.</p>
  {rows.filter(r=>r.category!=='host'||canManage).map(r=><label key={r.category} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:15,padding:'10px 0',borderBottom:'1px solid #52617C'}}>
    <span>{labels[r.category]||r.category}</span>
    <input type="checkbox" checked={r.enabled} disabled={!!busy}
      onChange={e=>void toggle(r.category,e.target.checked)} aria-label={labels[r.category]||r.category}/>
  </label>)}
  <div style={{display:'grid',gap:10,marginTop:18}}>
    <strong>Quiet hours</strong>
    <p>Mute device alerts overnight. Updates remain in your PKR inbox, but time-sensitive alerts are not resent after the quiet period.</p>
    <label><input type="checkbox" checked={quietEnabled} disabled={!!busy}
      onChange={e=>void saveQuiet(e.target.checked)}/> Enable quiet hours</label>
    <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
      <label>From <select aria-label="Quiet hours start" value={start} onChange={e=>setStart(Number(e.target.value))}>
        {Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}
      </select></label>
      <label>To <select aria-label="Quiet hours end" value={end} onChange={e=>setEnd(Number(e.target.value))}>
        {Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}
      </select></label>
    </div>
    <label>Timezone <input type="text" value={zone} onChange={e=>setZone(e.target.value)} aria-label="Quiet hours timezone"/></label>
    {quietEnabled&&<button type="button" className="pkr-primary-outline" disabled={!!busy}
      onClick={()=>void saveQuiet(true)}>Save quiet hours</button>}
  </div>
  {status&&<p role="status">{status}</p>}
 </section>;
}
