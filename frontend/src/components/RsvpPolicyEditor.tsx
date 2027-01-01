'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken,type RsvpPlanning,type RsvpPlanningPolicy} from '@/lib/api';
import {normaliseRsvpPolicy,reviewRsvpPolicy,saveVerifiedRsvpPolicy} from '@/lib/rsvp-policy-readback';
export default function RsvpPolicyEditor({gameId,eventId,planning,scheduledAt,onSaved}:{gameId:string;eventId?:string;planning:RsvpPlanning;scheduledAt:number;onSaved:()=>Promise<unknown>}){
 const [draft,setDraft]=useState<RsvpPlanningPolicy|null>(null),[saved,setSaved]=useState<RsvpPlanningPolicy|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const lock=useRef(false),alive=useRef(false),scope=useRef(gameId+':'+scheduledAt),base=useRef<RsvpPlanningPolicy|null>(null);
 scope.current=gameId+':'+scheduledAt;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{setSaved(null)},[planning.rsvp_deadline_hours,planning.reminder_day,planning.reminder_soon,planning.reminder_deadline]);
 const value=draft||saved||planning;
 function change(next:Partial<RsvpPlanningPolicy>){if(lock.current)return;if(!draft)base.current=normaliseRsvpPolicy(saved||planning);setDraft({...value,...next});setNotice('');setError('')}
 function discard(){base.current=null;setDraft(null);setNotice('');setError('')}
 async function save(){
  if(lock.current||!draft||!base.current)return;
  const key=scope.current,token=getToken(),active=()=>alive.current&&scope.current===key&&getToken()===token;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{
   const desired=reviewRsvpPolicy(draft,scheduledAt,Date.now()/1000);
   const verified=await saveVerifiedRsvpPolicy(()=>api.games.rsvpBoard(gameId),policy=>api.games.setRsvpPolicy(gameId,policy),{gameId,eventId,scheduledAt},base.current,desired,active,()=>Date.now()/1000);
   if(!active())return;
   setSaved(verified);setDraft(null);base.current=null;setNotice('RSVP planning policy saved and verified.');
   try{await onSaved()}catch{if(active())setNotice('RSVP planning policy saved and verified. Refresh the attendance board.')}
  }catch(e){if(active())setError(e instanceof Error?e.message:'Save could not be verified. Review and retry.')}
  finally{lock.current=false;if(alive.current&&scope.current===key)setBusy(false)}
 }
 return <section className="pkr-smart-section pkr-rsvp-policy-form" aria-label="RSVP deadline and reminders" aria-busy={busy}><h3>Deadline &amp; automatic reminders</h3><p>0 means attendance stays open until the game starts. A changed game date moves the cutoff with it.</p>
  <label>Hours before game<input className="inp" type="number" min={0} max={168} value={Number.isFinite(value.rsvp_deadline_hours)?value.rsvp_deadline_hours:''} onChange={e=>change({rsvp_deadline_hours:e.target.value===''?NaN:Number(e.target.value)})} disabled={busy}/></label>
  <label className="pkr-rsvp-policy-choice"><input type="checkbox" checked={value.reminder_day} onChange={e=>change({reminder_day:e.target.checked})} disabled={busy}/> One-day reminder</label>
  <label className="pkr-rsvp-policy-choice"><input type="checkbox" checked={value.reminder_soon} onChange={e=>change({reminder_soon:e.target.checked})} disabled={busy}/> Two-hour reminder</label>
  <label className="pkr-rsvp-policy-choice"><input type="checkbox" checked={value.rsvp_deadline_hours>0&&value.reminder_deadline} disabled={busy||!(value.rsvp_deadline_hours>0)} onChange={e=>change({reminder_deadline:e.target.checked})}/> Reminder about one hour before RSVP closes</label>
  <p>Member notification preferences apply. WhatsApp sharing remains manual.</p>
  <div className="pkr-guest-host-actions"><button type="button" className="pkr-guest-button" disabled={busy||!draft} onClick={()=>void save()}>{busy?'Checking saved settings…':'Save deadline and reminders'}</button>
  {draft&&<button type="button" className="pkr-guest-outline" disabled={busy} onClick={discard}>Discard changes</button>}</div>
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
