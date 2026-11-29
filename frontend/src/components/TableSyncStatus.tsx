'use client';
import {useEffect,useState} from 'react';
type SyncState={gameId:string;online:boolean;browserOnline:boolean;pending:number;flushing:boolean;conflict:boolean;error:boolean};
export default function TableSyncStatus({gameId,onReview}:{gameId:string;onReview:()=>void}){
 const [state,setState]=useState<SyncState|null>(null),[retrying,setRetrying]=useState(false);
 const [notice,setNotice]=useState('');
 const read=()=>{
  const s=(window as any).pkrGetSyncStatus?.() as SyncState|null;
  setState(s?.gameId===gameId?s:null);
 };
 useEffect(()=>{read();const timer=window.setInterval(read,500);return()=>clearInterval(timer)},[gameId]);
 async function retry(){
  if(!state||retrying||!state.browserOnline||state.flushing||state.conflict||state.pending===0)return;
  setRetrying(true);setNotice('');
  try{await (window as any).pkrRetryExistingQueue?.();read();setNotice('Recovery attempt finished. Check the journal status before saving results.');}
  catch{setNotice('Recovery could not be confirmed. Keep this game open.');}
  finally{setRetrying(false)}
 }
 return <section className="pkr-smart-sync" aria-label="Connection and recovery" data-testid="table-sync-status">
  <div><strong>Connection &amp; recovery</strong><span>{!state?'Checking table journal…':state.conflict?'Conflict — review required':state.flushing?'Synchronising':!state.online?(state.browserOnline?'Recovery needed':'Offline'):state.error?'Sync needs attention':state.pending?'Pending changes':'No queued changes'}</span></div>
  {state&&<p>{state.pending} pending operation{state.pending===1?'':'s'}. {state.browserOnline?'Browser connected.':'Keep this game open until the connection returns.'}</p>}
  {state?.pending!==0&&state&&<div className="pkr-smart-sync-actions">
   <button type="button" disabled={!state.browserOnline||state.flushing||state.conflict||retrying} onClick={()=>void retry()}>Retry existing queue</button>
   <button type="button" disabled={!state.browserOnline||state.flushing} onClick={onReview}>Review pending change</button></div>}
  {state?.error&&state.pending===0&&<p>Review the existing table warning; no changes are assumed saved.</p>}
  {notice&&<p role="status">{notice}</p>}
  <small>PKR uses its existing conflict-checked journal. No new offline payment or settlement queue is created.</small>
 </section>
}
