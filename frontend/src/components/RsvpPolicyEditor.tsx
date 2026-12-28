'use client';
import {useState} from 'react';
import {api,type RsvpPlanning,type RsvpPlanningPolicy} from '@/lib/api';
export default function RsvpPolicyEditor({gameId,planning,scheduledAt,onSaved}:{gameId:string;planning:RsvpPlanning;scheduledAt:number;onSaved:()=>Promise<void>}){
 const [draft,setDraft]=useState<RsvpPlanningPolicy|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const value=draft||planning;
 function change(next:Partial<RsvpPlanningPolicy>){setDraft({...value,...next});setNotice('')}
 async function save(){
  if(busy||!draft)return;
  const hours=draft.rsvp_deadline_hours;
  if(!Number.isInteger(hours)||hours<0||hours>168||hours>0&&scheduledAt-hours*3600<=Date.now()/1000){setNotice('Choose a future cutoff of 1–168 hours, or 0 to reopen.');return}
  setBusy(true);setNotice('');
  try{const result=await api.games.setRsvpPolicy(gameId,{rsvp_deadline_hours:hours,reminder_day:draft.reminder_day,reminder_soon:draft.reminder_soon,reminder_deadline:hours>0&&draft.reminder_deadline});if(!result.ok||result.planning.rsvp_deadline_hours!==hours)throw Error('Save not confirmed');await onSaved();setDraft(null);setNotice('RSVP planning policy saved.');}
  catch(e){setNotice((e instanceof Error?e.message:'Save could not be verified')+'. Refresh before retrying.');}
  finally{setBusy(false)}
 }
 return <section className="pkr-smart-section" aria-label="RSVP deadline and reminders"><h3>Deadline &amp; automatic reminders</h3><p>0 means attendance stays open until the game starts. A changed game date moves the cutoff with it.</p>
  <label>Hours before game<input className="inp" type="number" min={0} max={168} value={Number.isFinite(value.rsvp_deadline_hours)?value.rsvp_deadline_hours:''} onChange={e=>change({rsvp_deadline_hours:e.target.value===''?NaN:Number(e.target.value)})} disabled={busy}/></label>
  <label><input type="checkbox" checked={value.reminder_day} onChange={e=>change({reminder_day:e.target.checked})} disabled={busy}/> One-day reminder</label><br/>
  <label><input type="checkbox" checked={value.reminder_soon} onChange={e=>change({reminder_soon:e.target.checked})} disabled={busy}/> Two-hour reminder</label><br/>
  <label><input type="checkbox" checked={value.rsvp_deadline_hours>0&&value.reminder_deadline} disabled={busy||!(value.rsvp_deadline_hours>0)} onChange={e=>change({reminder_deadline:e.target.checked})}/> Reminder about one hour before RSVP closes</label>
  <p>Member notification preferences apply. WhatsApp sharing remains manual.</p>
  <button type="button" className="pkr-guest-button" disabled={busy||!draft} onClick={()=>void save()}>{busy?'Saving…':'Save deadline and reminders'}</button>
  {draft&&<button type="button" className="pkr-guest-outline" disabled={busy} onClick={()=>setDraft(null)}>Discard changes</button>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
