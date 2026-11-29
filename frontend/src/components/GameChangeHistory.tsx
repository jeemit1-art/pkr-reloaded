'use client';
import {useEffect,useRef,useState} from 'react';
import {api,fmt,type GameChangeHistoryPage} from '@/lib/api';
type Kind='players'|'payments';
const value=(v:unknown,money=false)=>typeof v==='number'&&Number.isSafeInteger(v)?money?fmt(v):String(v):'—';
const stamp=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?new Date(v*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}):'Time unavailable';
function changes(row:Record<string,unknown>){
 const fields=[['buy_ins','Buy-ins',false],['buy_in_total','Recorded in',true],['cashout','Cash-out',true],['seat_number','Seat',false]] as const;
 return fields.filter(([key])=>row['old_'+key]!==row['new_'+key]).map(([key,label,money])=>label+': '+value(row['old_'+key],money)+' → '+value(row['new_'+key],money));
}
export default function GameChangeHistory({gameId}:{gameId:string}){
 const [open,setOpen]=useState(false),[kind,setKind]=useState<Kind>('players'),[page,setPage]=useState<GameChangeHistoryPage|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0);
 const request=useRef(0);
 useEffect(()=>{
  if(!open)return;
  const id=++request.current;
  setPage(null);setError('');setLoading(true);
  api.hostPlanning.history(gameId,kind,offset).then(r=>{
   if(id!==request.current)return;
   if(r.game_id!==gameId||r.kind!==kind||!Array.isArray(r.rows))throw Error('Unexpected audit records.');
   setPage(r);
  }).catch(()=>{if(id===request.current)setError('Recorded change history is unavailable. This does not mean no changes occurred.')})
   .finally(()=>{if(id===request.current)setLoading(false)});
  return()=>{request.current++};
 },[open,gameId,kind,offset,revision]);
 return <div className="pkr-smart-review" aria-label="Host change history">
  <header className="pkr-smart-heading"><div><h3>Change history</h3><p>Review existing player revisions and payment status events without editing them.</p></div><button type="button" className="pkr-smart-button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Hide history':'View changes'}</button></header>
  {open&&<>
   <div className="pkr-smart-actions">{(['players','payments'] as const).map(k=><button key={k} type="button" className={kind===k?'pkr-smart-primary':'pkr-smart-button'} aria-pressed={kind===k} onClick={()=>{setKind(k);setOffset(0)}}>{k==='players'?'Player revisions':'Payment events'}</button>)}</div>
   {loading?<p role="status">Loading saved audit records…</p>:error?<><p role="alert">{error}</p><button type="button" className="pkr-smart-button" onClick={()=>setRevision(v=>v+1)}>Retry</button></>:page&&<>
    <p>{page.note}</p>
    {!page.rows.length?<p>No events in this page of the recorded audit history.</p>:<div className="pkr-smart-records">{page.rows.map((r,i)=><div key={String(r.id||i)}><span><strong>{kind==='players'?(typeof r.display_name==='string'&&r.display_name?r.display_name:'Historical player '+String(r.user_id||''))+' · revision '+value(r.revision):String(r.action||'Payment update')}</strong><small>{kind==='players'?changes(r).join(' · ')||'Recorded revision':String(r.previous_status??'Unknown')+' → '+String(r.new_status??'Unknown')+' · '+(typeof r.actor_name==='string'&&r.actor_name?r.actor_name:'Recorded actor ID '+String(r.actor_id||'unavailable'))}</small><small>{kind==='payments'?'Transfer '+String(r.transfer_id||'unavailable'):''}</small></span><small>{stamp(kind==='players'?r.changed_at:r.created_at)}</small></div>)}</div>}
    <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={offset===0} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><button type="button" className="pkr-smart-button" disabled={page.next_offset===null} onClick={()=>setOffset(page.next_offset??offset)}>Next</button></div>
    <p className="pkr-smart-muted">This is only the stored audit history. Earlier events and player-revision actor identities may not have been recorded.</p>
   </>}
  </>}
 </div>
}
