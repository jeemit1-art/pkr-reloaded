'use client';
import {useEffect,useState} from 'react';
import {api,fmt,type Game,type GameDetail} from '@/lib/api';
import {type ImportedSession} from '@/lib/smart-host';
import {historyCandidates,verifyHistoricalSession} from '@/lib/historical-review';
const date=(s:number)=>new Date(s*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
export default function HistoricalReview({roomId,session}:{roomId:string;session:ImportedSession}){
 const [open,setOpen]=useState(false),[games,setGames]=useState<Game[]|null>(null),[chosen,setChosen]=useState(''),[detail,setDetail]=useState<GameDetail|null>(null),[mapping,setMapping]=useState<Record<string,string>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!open)return;
  let active=true;setBusy(true);setGames(null);setChosen('');setDetail(null);setMapping({});setError('');
  api.games.list(roomId).then(rows=>{
   if(!active)return;
   if(!Array.isArray(rows)||rows.some(g=>g.event_id!==roomId))throw Error('Unexpected club records');
   setGames(historyCandidates(session,rows,roomId));
  }).catch(()=>{if(active)setError('Could not check the club’s saved game list. No duplicate check has been completed.')}).finally(()=>{if(active)setBusy(false)});
  return()=>{active=false};
 },[open,roomId,session.id,session.date,refresh]);
 useEffect(()=>{
  if(!open||!chosen)return;
  let active=true;setDetail(null);setMapping({});setBusy(true);setError('');
  api.games.get(chosen).then(g=>{
   if(!active)return;
   if(g.id!==chosen||g.event_id!==roomId||g.status!=='settled'||!Array.isArray(g.players)||g.players.some(p=>p.game_id!==g.id))throw Error('Unexpected official record');
   setDetail(g);
  }).catch(()=>{if(active)setError('Could not verify the selected saved game. No match has been confirmed.')}).finally(()=>{if(active)setBusy(false)});
  return()=>{active=false};
 },[open,chosen,roomId]);
 let result:ReturnType<typeof verifyHistoricalSession>|null=null;
 if(detail)try{result=verifyHistoricalSession(session,detail,roomId,mapping)}catch{}
 function download(){
  if(!result)return;
  const body={schema:1,reviewedAt:new Date().toISOString(),basis:'Host-selected stored player record IDs and exact cents. Read-only comparison; not evidence of bank receipt or authorisation to post.',...result};
  const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='PKR-historical-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <section className="pkr-smart-review" aria-label="Verify imported session">
  <header className="pkr-smart-heading"><div><h4>Compare with club records</h4><p>Check for duplicate or different saved results before considering an official migration.</p></div><button className="pkr-smart-button" type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Close comparison':'Check saved games'}</button></header>
  {open&&<>
   <button type="button" className="pkr-smart-button" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>Refresh saved games</button>
   {busy&&<p role="status">Checking official club records…</p>}{error&&<p role="alert">{error}</p>}
   {games&&<>{games.length===0?<p>No saved game on this Brisbane date was returned by the club game list. This does not prove that a new official game should be created.</p>:<label>Saved session on {session.date}<select value={chosen} disabled={busy} onChange={e=>setChosen(e.target.value)}><option value="">Choose a settled session</option>{games.map(g=><option key={g.id} value={g.id} disabled={g.status!=='settled'}>{date(g.scheduled_at)} · {g.location||'Venue not recorded'} · {g.status}</option>)}</select></label>}</>}
   {detail&&result&&<>
    <p>Match each source row to the actual saved player record. Names are never matched automatically. Check the identity before making a selection.</p>
    <div className="pkr-smart-records">{result.rows.map((r,i)=><div key={i}><span><strong>{r.sourceName}</strong><small>Source: {fmt(r.sourceIn)} in · {fmt(r.sourceOut)} out</small><label>Saved player for {r.sourceName}<select aria-label={'Saved player for '+r.sourceName} value={mapping[String(i)]||''} onChange={e=>setMapping(v=>({...v,[String(i)]:e.target.value}))}><option value="">Not mapped</option>{detail.players.filter(p=>Number.isSafeInteger(p.buy_ins)&&p.buy_ins>0).map(p=><option value={p.user_id} key={p.user_id}>{p.display_name} · {p.user_id.slice(0,8)}</option>)}</select></label>{r.savedIn!==null&&r.savedOut!==null&&<small>Saved: {fmt(r.savedIn)} in · {fmt(r.savedOut)} out</small>}</span><strong data-tone={r.status==='matched'?'gain':r.status==='unmapped'?'normal':'warning'}>{r.status==='matched'?'Matches':r.status==='duplicate'?'Duplicate mapping':r.status==='different'?'Different amounts':r.status==='unavailable'?'Record incomplete':'Not mapped'}</strong></div>)}</div>
    {result.unmappedSaved.length>0&&<p>{result.unmappedSaved.length} saved player record(s) are not mapped to a source row.</p>}
    <p role="status" data-tone={result.matches?'gain':'warning'}>{result.matches?'All explicitly mapped player amounts match the saved, reconciled session. Do not import it again.':'Comparison is incomplete or differs. Do not treat this as a confirmed duplicate or migrate it automatically.'}</p>
    {!result.officialReconciled&&<p>The saved session itself is not fully reconciled.</p>}
    <button type="button" className="pkr-smart-button" onClick={download}>Download comparison report</button>
   </>}
   {detail&&!result&&<p role="alert">The saved session could not be safely compared.</p>}
   <p className="pkr-smart-muted">This is a read-only comparison. It does not create a game, alter results, change the leaderboard or confirm a payment.</p>
  </>}
 </section>
}
