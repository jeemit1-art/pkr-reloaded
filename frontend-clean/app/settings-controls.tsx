'use client';
import {useEffect,useRef,useState} from 'react';
import {api,type RoomDashboardLayout} from '@domain/api';
import {saveClubLayout,verifyAccess} from './verified-actions';
import {sharedLayoutName,sharedLayoutPreview} from '@domain/shared-layout-choice';

export function ClubLayoutControl({roomId,memberId,canChange,initial,onSaved}:{roomId:string;memberId:string;canChange:boolean;initial:RoomDashboardLayout|null;onSaved:(v:RoomDashboardLayout)=>void}){
 const [layout,setLayout]=useState<RoomDashboardLayout|null>(initial),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const [draft,setDraft]=useState<RoomDashboardLayout|null>(null);
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{let alive=true;setReady(false);setDraft(null);setError('');void api.events.dashboardLayout(roomId).then(r=>{if(r.event_id!==roomId||!['command','live'].includes(r.layout))throw Error('Invalid saved club layout');if(alive){setLayout(r.layout);setReady(true);onSaved(r.layout)}}).catch(()=>{if(alive)setError('The saved layout could not be loaded.')});return()=>{alive=false}},[roomId,reload]); // callback only synchronises the parent, not a new request
 async function choose(next:RoomDashboardLayout){
  if(!canChange||!ready||!layout||next===layout||lock.current||draft!==next)return;
  setBusy(true);setError('');setMessage('');lock.current=true;
  try{const saved=await saveClubLayout(roomId,memberId,layout,next,()=>active.current);if(active.current){setLayout(saved);setDraft(null);onSaved(saved);setMessage((saved==='command'?'Command Centre':'Live Poker')+' saved for this club.')}}
  catch(e){if(active.current){setReady(false);setError((e instanceof Error?e.message:'The saved layout could not be verified.')+' Reload the saved preference before trying again.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <><div className="two-col" role="group" aria-label="Shared dashboard layout choices">{(['command','live'] as const).map(l=><button type="button" key={l} className="setting-choice" disabled={!canChange||!ready||busy} aria-pressed={ready&&l===(draft??layout)} onClick={()=>{setDraft(l===layout?null:l);setMessage('')}}><strong>{l==='command'?'Command Centre':'Live Poker'}</strong><small>{l==='command'?'Actions and club overview':'Session and game records first'}</small></button>)}</div><p className="muted">{canChange?'Host setting · applies to all club members.':'Only the club host can change this setting.'}</p><p data-testid="v5-saved-layout">Saved layout: {ready&&layout?sharedLayoutName(layout):'Not verified'}</p>{ready&&canChange&&draft&&draft!==layout&&<section className="panel layout-preview" aria-label="Unsaved layout preview"><h3>Unsaved preview: {sharedLayoutName(draft)}</h3><ol>{sharedLayoutPreview(draft).map(label=><li key={label}>{label}</li>)}</ol><p>Only saving changes the shared club dashboard.</p><div className="actions"><button type="button" className="btn primary" disabled={busy} onClick={()=>void choose(draft)}>Save shared layout</button><button type="button" className="btn" disabled={busy} onClick={()=>setDraft(null)}>Cancel preview</button></div></section>}{busy&&<p role="status">Verifying saved layout…</p>}{message&&<p className="notice" role="status">{message}</p>}{error&&<><p role="alert" className="notice">{error}</p><button className="btn" disabled={busy} onClick={()=>setReload(v=>v+1)}>Reload saved layout</button></>}</>
}
const categoryLabels={game:'Game schedules, changes and reminders',rsvp:'RSVP and waitlist updates',results:'Results, chips and cash-outs',payment:'Payments and settlement reminders',host:'Membership approvals and host actions'} as const;
type Category=keyof typeof categoryLabels;
type Preference={category:Category;enabled:boolean};
type Quiet={enabled:boolean;start:number;end:number;zone:string};
const validZone=(zone:string)=>{try{new Intl.DateTimeFormat('en-AU',{timeZone:zone});return !!zone}catch{return false}};
const validHour=(hour:number)=>Number.isInteger(hour)&&hour>=0&&hour<24;
async function readPreferences(roomId:string){
 const [p,q]=await Promise.all([api.notifications.preferences(roomId),api.notifications.quietHours(roomId)]);
 if(!p.available||!q.available||!Array.isArray(p.preferences))throw Error('Alert preferences are not available for this club.');
 const seen=new Set<string>();
 for(const pref of p.preferences){if(!(pref.category in categoryLabels)||typeof pref.enabled!=='boolean'||seen.has(pref.category))throw Error('Unverified alert preferences');seen.add(pref.category)}
 const quiet:Quiet=q.quiet?{enabled:true,start:q.quiet.start_hour,end:q.quiet.end_hour,zone:q.quiet.timezone}:{enabled:false,start:22,end:8,zone:'Australia/Brisbane'};
 if(!validHour(quiet.start)||!validHour(quiet.end)||!validZone(quiet.zone))throw Error('Invalid saved quiet hours');
 return {preferences:p.preferences as Preference[],quiet};
}
export function NotificationPreferences({roomId,memberId,canManage}:{roomId:string;memberId:string;canManage:boolean}){
 const [rows,setRows]=useState<Preference[]>([]),[quiet,setQuiet]=useState<Quiet>({enabled:false,start:22,end:8,zone:'Australia/Brisbane'}),[savedQuiet,setSavedQuiet]=useState<Quiet|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const mounted=useRef(false),lock=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 function adopt(v:Awaited<ReturnType<typeof readPreferences>>){setRows(v.preferences);setQuiet(v.quiet);setSavedQuiet(v.quiet);setReady(true)}
 useEffect(()=>{let live=true;setReady(false);setError('');void readPreferences(roomId).then(v=>{if(live)adopt(v)}).catch(()=>{if(live)setError('Saved alert preferences are unavailable.')});return()=>{live=false}},[roomId,retry]);
 async function change(category:Category,enabled:boolean){
  if(!ready||lock.current||category==='host'&&!canManage)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{await verifyAccess(roomId,memberId,category==='host'?'manager':'member');const fresh=await readPreferences(roomId);if(fresh.preferences.find(r=>r.category===category)?.enabled!==rows.find(r=>r.category===category)?.enabled)throw Error('The saved preference changed. Reload before updating.');if(!mounted.current)return;const response=await api.notifications.setPreference(roomId,category,enabled);if(!response.ok)throw Error('Preference was not acknowledged');const saved=await readPreferences(roomId);if(saved.preferences.find(r=>r.category===category)?.enabled!==enabled)throw Error('Preference could not be verified');if(mounted.current){setRows(saved.preferences);setNotice('Alert preference saved.')}}
  catch{if(mounted.current){setReady(false);setError('Could not verify the preference update. Reload the saved settings before retrying.')}}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 async function saveQuiet(){
  if(!ready||!savedQuiet||lock.current)return;if(!validHour(quiet.start)||!validHour(quiet.end)||!validZone(quiet.zone)||quiet.enabled&&quiet.start===quiet.end){setError('Choose different start and end hours and a valid timezone.');return}
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{await verifyAccess(roomId,memberId);const fresh=await readPreferences(roomId);if(JSON.stringify(fresh.quiet)!==JSON.stringify(savedQuiet))throw Error('Quiet hours changed. Reload.');if(!mounted.current)return;const result=await api.notifications.setQuietHours(roomId,quiet.enabled,quiet.start,quiet.end,quiet.zone);if(!result.ok)throw Error('Quiet hours not acknowledged');const saved=await readPreferences(roomId);if(saved.quiet.enabled!==quiet.enabled||quiet.enabled&&(saved.quiet.start!==quiet.start||saved.quiet.end!==quiet.end||saved.quiet.zone!==quiet.zone))throw Error('Quiet hours not verified');if(mounted.current){adopt(saved);setNotice('Quiet hours saved.')}}
  catch{if(mounted.current){setReady(false);setError('Could not verify the quiet hours update. Reload saved settings before retrying.')}}
  finally{lock.current=false;if(mounted.current)setBusy(false)}
 }
 const dirty=savedQuiet&&JSON.stringify(savedQuiet)!==JSON.stringify(quiet);
 return <><section className="panel"><header className="section-head"><div><h2>Alert categories</h2><p>Choose updates from this club. Important records remain in your inbox.</p></div></header>{ready?<div className="rows">{rows.filter(r=>r.category!=='host'||canManage).map(r=><label className="row" key={r.category}><span className="copy"><strong>{categoryLabels[r.category]}</strong></span><input className="workspace-checkbox" type="checkbox" aria-label={categoryLabels[r.category]} checked={r.enabled} disabled={busy} onChange={e=>void change(r.category,e.target.checked)}/></label>)}</div>:!error?<p role="status" className="muted">Checking alert preferences…</p>:null}</section>{ready&&<section className="panel"><header className="section-head"><div><h2>Quiet hours</h2><p>Mute alerts overnight. Updates remain in your inbox; alerts are not resent after the quiet period.</p></div></header><label className="row"><span className="copy"><strong>Enable quiet hours</strong></span><input type="checkbox" className="workspace-checkbox" aria-label="Enable quiet hours" checked={quiet.enabled} disabled={busy} onChange={e=>setQuiet(v=>({...v,enabled:e.target.checked}))}/></label><div className="two-col"><label className="field"><span>From</span><select aria-label="Quiet hours start" disabled={busy||!quiet.enabled} value={quiet.start} onChange={e=>setQuiet(v=>({...v,start:Number(e.target.value)}))}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label><label className="field"><span>To</span><select aria-label="Quiet hours end" disabled={busy||!quiet.enabled} value={quiet.end} onChange={e=>setQuiet(v=>({...v,end:Number(e.target.value)}))}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label></div><label className="field"><span>Timezone</span><input aria-label="Quiet hours timezone" disabled={busy||!quiet.enabled} value={quiet.zone} onChange={e=>setQuiet(v=>({...v,zone:e.target.value}))}/></label><div className="form-actions"><button className="btn primary" disabled={busy||!dirty} onClick={()=>void saveQuiet()}>Save quiet hours</button></div></section>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<div className="notice" role="alert">{error}{!ready&&<div className="form-actions"><button className="btn" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Reload preferences</button></div>}</div>}</>
}
