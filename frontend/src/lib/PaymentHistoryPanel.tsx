'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken} from './api';
import {paymentStateLabel} from './payment-state';
import {verifyPaymentHistory,historyActor,historyAction,type PaymentHistoryPage,type PaymentHistoryScope} from './payment-history-contract';

// Fetch only when opened; the token and requested account/club/transfer must
// still match when each page returns. No history is persisted on the device.
export default function PaymentHistoryPanel(scope:PaymentHistoryScope){
 const {roomId,gameId,transferId,memberId}=scope,key=JSON.stringify([roomId,gameId,transferId,memberId]);
 const current=useRef(key);current.current=key;
 const request=useRef(0),busyRef=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[data,setData]=useState<PaymentHistoryPage|null>(null),[dataKey,setDataKey]=useState('');
 useEffect(()=>{
  const reset=()=>{request.current++;busyRef.current=false;setOpen(false);setBusy(false);setData(null);setDataKey('');setError('')};
  reset();window.addEventListener('pkr:session-changed',reset);window.addEventListener('storage',reset);
  return()=>{request.current++;busyRef.current=false;window.removeEventListener('pkr:session-changed',reset);window.removeEventListener('storage',reset)};
 },[key]);
 async function read(append=false){
  if(busyRef.current||!getToken())return;
  const old=append&&dataKey===key?data:null;if(append&&!old?.next_cursor)return;
  const token=getToken(),id=++request.current;busyRef.current=true;setOpen(true);setBusy(true);setError('');
  if(!append){setData(null);setDataKey('')}
  const active=()=>current.current===key&&request.current===id&&getToken()===token;
  try{
   const page=verifyPaymentHistory(await api.games.paymentHistory(gameId,transferId,old?.next_cursor??undefined),scope);
   if(!active())return;
   if(old&&(old.current_status!==page.current_status||old.metadata_enabled!==page.metadata_enabled||page.events.some(e=>old.events.some(p=>p.id===e.id))||page.next_cursor===old.next_cursor))throw Error('Payment history changed. Reload the history.');
   setData(old?{...page,missing_details:old.missing_details||page.missing_details,events:[...old.events,...page.events]}:page);setDataKey(key);
  }catch(e){if(active()){setData(null);setDataKey('');setError(e instanceof Error?e.message:'Payment history is unavailable.')}}
  finally{if(request.current===id){busyRef.current=false;setBusy(false)}}
 }
 const visible=dataKey===key?data:null;
 if(!open)return <button type="button" className="btn" disabled={busy} onClick={()=>void read()}>View payment timeline</button>;
 return <section aria-label="Payment timeline" className="payment-notice">
  <h3>Recorded payment timeline</h3><p>Saved status changes only. These events do not verify bank receipt.</p>
  {busy&&<p role="status">Checking saved history…</p>}{error&&<p role="alert">{error}</p>}
  {visible&&<><p>Current saved status: {paymentStateLabel(visible.current_status)}</p>
  {(!visible.metadata_enabled||visible.missing_details)&&<p>Some historical actor roles or reasons were not recorded. Missing information is not inferred.</p>}
  {visible.history_may_be_incomplete&&<p>Older or unrecorded changes may be missing. An empty timeline does not prove a payment has or has not been made.</p>}
  {visible.events.length?<ol>{visible.events.map(e=><li key={e.id}><strong>{historyAction(e.action)}</strong><p>{new Date(e.created_at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})} (Brisbane) · {historyActor(e)}</p><p>{e.previous_status?paymentStateLabel(e.previous_status):'Previous status not recorded'} → {e.new_status?paymentStateLabel(e.new_status):'New status not recorded'}</p><p>Reason: {e.reason||'Not recorded'}</p></li>)}</ol>:<p>No recorded status-change events.</p>}
  {visible.next_cursor&&<button type="button" className="btn" disabled={busy} onClick={()=>void read(true)}>Load more history</button>}</>}
  <button type="button" className="btn" disabled={busy} onClick={()=>void read()}>Refresh history</button><button type="button" className="btn" disabled={busy} onClick={()=>{setOpen(false);setData(null);setDataKey('');setError('')}}>Close history</button>
 </section>;
}
