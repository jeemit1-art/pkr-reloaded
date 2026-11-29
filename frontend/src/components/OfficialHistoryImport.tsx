'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmt,fmtSign,type EventMember,type HistoricalInput,type HistoricalPreview} from '@/lib/api';
import type {ImportedSession} from '@/lib/smart-host';

export default function OfficialHistoryImport({roomId,session}:{roomId:string;session:ImportedSession}){
 const router=useRouter(),[open,setOpen]=useState(false),[members,setMembers]=useState<EventMember[]|null>(null);
 const [mapping,setMapping]=useState<Record<string,string>>({}),[counts,setCounts]=useState<Record<string,string>>({});
 const [time,setTime]=useState(''),[preview,setPreview]=useState<HistoricalPreview|null>(null),[reviewed,setReviewed]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!open)return;
  let active=true;setMembers(null);setError('');
  api.events.get(roomId).then(r=>{if(!active)return;if(r.id!==roomId||!Array.isArray(r.members))throw Error('Unexpected club records');setMembers(r.members.filter(m=>m.id&&m.name))})
   .catch(()=>{if(active)setError('Could not verify approved club members. Retry before importing.')});
  return()=>{active=false};
 },[open,roomId,refresh]);
 function reset(){setPreview(null);setReviewed(false);setError('')}
 const ids=session.players.map((_,i)=>mapping[String(i)]||'');
 const valid=!!members&&!!time&&session.players.every((p,i)=>p.buyIn>0&&members.some(m=>m.id===ids[i])&&/^\d+$/.test(counts[String(i)]||'')&&Number(counts[String(i)])>=1&&Number(counts[String(i)])<=1000)&&new Set(ids).size===ids.length;
 function input():HistoricalInput{return {source_id:session.id,date:session.date,time,venue:session.venue,rows:session.players.map((p,i)=>({source_name:p.player,member_id:ids[i],buy_ins:Number(counts[String(i)]),buy_in_total:p.buyIn,cashout:p.cashOut}))}}
 async function check(){
  if(!valid||busy)return;setBusy(true);reset();
  try{
   const result=await api.hostPlanning.previewHistorical(roomId,input());
   if(!result||!Array.isArray(result.conflicts)||result.review?.event_id!==roomId||typeof result.preview_hash!=='string'||!(/^[a-f0-9]{64}$/).test(result.preview_hash))throw Error('The server preview could not be verified.');
   setPreview(result);
  }catch(e){setError(e instanceof Error?e.message:'Could not verify historical import.')}
  finally{setBusy(false)}
 }
 async function post(){
  if(!valid||busy||!preview?.can_import||!reviewed||saved)return;setBusy(true);setError('');
  try{
   const result=await api.hostPlanning.importHistorical(roomId,input(),preview.preview_hash);
   if(!result?.ok||!result.game_id)throw Error('Import result not confirmed. Review the official game list before retrying.');
   setSaved(result.game_id);setReviewed(false);
  }catch(e){setError(e instanceof Error?e.message:'Import could not be confirmed.');setPreview(null);setReviewed(false)}
  finally{setBusy(false)}
 }
 return <section className="pkr-smart-review" aria-label="Official historical result import">
  <header className="pkr-smart-heading"><div><h4>Import into official history</h4><p>Club owner only. Post a reviewed cash-game result, without inventing past payments.</p></div><button type="button" className="pkr-smart-button" aria-expanded={open} disabled={busy} onClick={()=>setOpen(v=>!v)}>{open?'Close official import':'Prepare official import'}</button></header>
  {open&&<>{saved?<div><p role="status" data-tone="gain">Official historical game saved. Player results are part of club history; payment records remain unverified.</p><button type="button" className="pkr-smart-primary" onClick={()=>router.push('/games/'+encodeURIComponent(saved))}>Open imported game</button></div>:<>
   <p>Only use an original source record. Enter the actual game start time in Brisbane and the recorded number of buy-ins. If either is unknown, keep this as a reference record.</p>
   <p>Do not import sessions already in PKR. Imported history is locked against routine settlement changes. No transfer instructions, payment confirmations or reminders will be created.</p>
   {!members&&!error&&<p role="status">Checking approved club members…</p>}
   {!members&&error&&<button type="button" className="pkr-smart-button" onClick={()=>setRefresh(v=>v+1)}>Retry member lookup</button>}
   {members&&<div className="pkr-smart-fields">
    <label>Original game start time (Brisbane)<input type="time" value={time} disabled={busy} onChange={e=>{setTime(e.target.value);reset()}}/></label>
    {session.players.map((p,i)=><div className="pkr-smart-section" key={i}>
     <strong>{p.player}</strong><p>{fmt(p.buyIn)} in · {fmt(p.cashOut)} out · {fmtSign(p.cashOut-p.buyIn)}</p>
     <label>Approved member for {p.player}<select aria-label={'Approved member for '+p.player} value={mapping[String(i)]||''} disabled={busy} onChange={e=>{setMapping(v=>({...v,[String(i)]:e.target.value}));reset()}}><option value="">Choose actual account</option>{members.map(m=><option value={m.id} key={m.id}>{m.name} · {m.id.slice(0,8)}</option>)}</select></label>
     <label>Recorded buy-in count for {p.player}<input aria-label={'Recorded buy-in count for '+p.player} inputMode="numeric" type="number" min={1} max={1000} value={counts[String(i)]||''} disabled={busy} onChange={e=>{setCounts(v=>({...v,[String(i)]:e.target.value}));reset()}}/></label>
    </div>)}
    <button type="button" className="pkr-smart-button" disabled={!valid||busy} onClick={()=>void check()}>{busy?'Checking…':'Preview official import'}</button>
   </div>}
   {preview&&<div className="pkr-smart-review" aria-label="Server verified historical preview">
    {preview.already_imported?<><p role="status">This exact source has already been imported. Do not create another game.</p><button type="button" className="pkr-smart-button" onClick={()=>router.push('/games/'+encodeURIComponent(preview.already_imported!))}>Open existing game</button></>:preview.conflicts.length>0?<p role="alert">A game already exists on the source date. Compare the saved game rather than importing.</p>:preview.can_import?<>
     <h4>Review the official result</h4><p>{preview.review.date} · {preview.review.time} · {preview.review.rows.length} players</p>
     <p>Balanced in and out: {fmt(preview.review.total)} each.</p>
     <div className="pkr-smart-records">{preview.review.rows.map(r=><div key={r.member_id}><span><strong>{r.source_name} → {r.member_name}</strong><small>{r.buy_ins} recorded buy-ins · {fmt(r.buy_in_total)} in · {fmt(r.cashout)} out</small></span><strong>{fmtSign(r.net)}</strong></div>)}</div>
     <label className="pkr-smart-check"><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>setReviewed(e.target.checked)}/> I checked the original record, date, time, amounts, counts and mapped accounts. I understand this creates official game results, not proof of payment, and routine editing will be locked.</label>
     <button type="button" className="pkr-smart-primary" disabled={!reviewed||busy} onClick={()=>void post()}>Confirm official historical import</button>
    </>:<p role="alert">This session is not eligible for official import.</p>}
   </div>}
   {error&&<p role="alert">{error}</p>}
  </>}</>}
 </section>;
}
