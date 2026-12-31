'use client';
import {useEffect,useRef,useState} from 'react';
import {inviteApi,absoluteInviteDate,type InvitationItem} from '@domain/invitation-api';
import {timelineLabel,remainingLabel,type InvitationHistory} from '@domain/invitation-lifecycle';
export default function InviteHistoryPanel({clubId,item}:{clubId:string;item:InvitationItem}){
 const [history,setHistory]=useState<InvitationHistory|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[open,setOpen]=useState(false);
 const epoch=useRef(0);useEffect(()=>()=>{epoch.current++},[clubId,item.id]);
 async function load(){const run=++epoch.current;setBusy(true);setError('');setHistory(null);setOpen(true);
  try{const h=await inviteApi.history(clubId,item.id);if(h.event_id!==clubId||h.invitation_id!==item.id||!Array.isArray(h.events)||!Array.isArray(h.actions)||!Array.isArray(h.warnings))throw Error('Invitation history could not be verified.');if(epoch.current===run)setHistory(h)}
  catch(e){if(epoch.current===run)setError(e instanceof Error?e.message:'Invitation history unavailable.')}
  finally{if(epoch.current===run)setBusy(false)}
 }
 return <div><button type="button" className="btn small" disabled={busy} aria-expanded={open} onClick={()=>{if(open){epoch.current++;setOpen(false);setBusy(false);setHistory(null)}else void load()}}>Invitation history</button>{open&&<section aria-label="Saved invitation timeline"><p>Recorded events only. Share actions do not establish delivery.</p>{busy&&<p role="status">Checking original records…</p>}{error&&<p role="alert">{error}</p>}{history&&<><p>{history.state} · {history.accepted}/{history.max_uses} accepted · {remainingLabel(history.remaining_seconds)} · checked {absoluteInviteDate(history.checked_at)}</p><ol>{history.events.map(e=><li key={e.id}>{absoluteInviteDate(e.at)} · {timelineLabel(e.kind)} · {e.actor_name||(e.actor_id?'Account '+e.actor_id:'Actor unknown')}{e.subject?' · '+e.subject:''}</li>)}</ol>{history.actions.map(a=><p key={a.identity}><strong>{a.name}</strong> — {a.detail}</p>)}{history.warnings.map(w=><p key={w}>{w}</p>)}</>}<button type="button" className="btn small" disabled={busy} onClick={()=>void load()}>Refresh history</button></section>}</div>
}
