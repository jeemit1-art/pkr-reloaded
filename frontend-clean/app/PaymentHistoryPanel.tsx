'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '@domain/api';
import {paymentStateLabel} from '@domain/payment-state';
import {verifyReminderReport,reminderSummary,type ReminderReport} from '@domain/payment-reminder-contract';
import {verifyPaymentHistory,mergePaymentHistoryPages,historyActor,historyAction,type PaymentHistoryPage,type PaymentHistoryScope} from '@domain/payment-history-contract';

// Fetch only when opened; the token and requested account/club/transfer must
// still match when each page returns. No history is persisted on the device.
export default function PaymentHistoryPanel(scope:PaymentHistoryScope){return <><PaymentTimeline {...scope}/><ReminderHistoryPanel {...scope}/></>}
function PaymentTimeline(scope:PaymentHistoryScope){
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
   setData(old?mergePaymentHistoryPages(old,page):page);setDataKey(key);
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
  {visible.next_cursor&&!visible.history_revision&&<p>More historical events exist, but this server cannot verify a combined timeline. Refresh after the service is updated.</p>}
  {visible.next_cursor&&visible.history_revision&&<button type="button" className="btn" disabled={busy} onClick={()=>void read(true)}>Load more history</button>}</>}
  <button type="button" className="btn" disabled={busy} onClick={()=>void read()}>Refresh history</button><button type="button" className="btn" disabled={busy} onClick={()=>{setOpen(false);setData(null);setDataKey('');setError('')}}>Close history</button>
 </section>;
}

function ReminderHistoryPanel(scope:PaymentHistoryScope){
 const key=JSON.stringify([scope.roomId,scope.gameId,scope.transferId,scope.memberId]),current=useRef(key);current.current=key;
 const sequence=useRef(0),lock=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[data,setData]=useState<{key:string;report:ReminderReport}|null>(null);
 useEffect(()=>{
  const reset=()=>{sequence.current++;lock.current=false;setOpen(false);setBusy(false);setError('');setData(null)};
  reset();window.addEventListener('pkr:session-changed',reset);window.addEventListener('storage',reset);
  return()=>{sequence.current++;lock.current=false;window.removeEventListener('pkr:session-changed',reset);window.removeEventListener('storage',reset)};
 },[key]);
 async function read(){
  const token=getToken();if(lock.current||!token)return;lock.current=true;const id=++sequence.current;
  const active=()=>sequence.current===id&&current.current===key&&getToken()===token;
  setOpen(true);setBusy(true);setError('');setData(null);
  try{const report=verifyReminderReport(await api.games.paymentReminderHistory(scope.gameId,scope.transferId),scope);if(active())setData({key,report})}
  catch(e){if(active())setError(e instanceof Error?e.message:'Recorded reminder history unavailable.')}
  finally{if(active()){lock.current=false;setBusy(false)}}
 }
 if(!open)return <button type="button" className="btn" disabled={busy} onClick={()=>void read()}>View reminder history</button>;
 return <section aria-label="Payment reminder history" className="payment-notice"><h3>Payment reminder history</h3>{busy&&<p role="status">Checking recorded reminders…</p>}{error&&<p role="alert">{error}</p>}{data?.key===key&&reminderSummary(data.report).map((text,i)=><p key={i}>{text}</p>)}<div className="actions"><button type="button" className="btn" disabled={busy} onClick={()=>void read()}>Refresh reminder history</button><button type="button" className="btn" disabled={busy} onClick={()=>{setOpen(false);setData(null);setError('')}}>Close reminder history</button></div></section>;
}
