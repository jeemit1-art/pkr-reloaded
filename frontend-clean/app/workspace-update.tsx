'use client';
import {useEffect,useRef,useState} from 'react';
import {checkWorkspaceRelease,pendingLocalActions,refreshAppSafely,refreshOutcomeMessage,type WorkspaceProfile} from '@domain/batch5-update-safety';
import {sameOriginReview} from './review-scope';
const running=process.env.NEXT_PUBLIC_PKR_WORKSPACE_COMMIT||'';
const profile=(process.env.NEXT_PUBLIC_PKR_WORKSPACE_PROFILE||'') as WorkspaceProfile;
export function WorkspaceUpdatePanel({hasUnsavedDraft}:{hasUnsavedDraft:()=>boolean}){
 const [latest,setLatest]=useState<string|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[lastAttempt,setLastAttempt]=useState<number|null>(null),[lastVerified,setLastVerified]=useState<number|null>(null);
 const active=useRef<AbortController|null>(null);
 useEffect(()=>()=>active.current?.abort(),[]);
 async function check(){
  if(active.current)return;
  setLatest(null);setNotice('');setError('');setLastAttempt(Date.now());setLastVerified(null);
  if(!navigator.onLine){setError('Connect to the internet before checking for an update.');return}
  const controller=new AbortController();active.current=controller;setBusy(true);
  const timer=window.setTimeout(()=>controller.abort(),8000);
  try{const result=await checkWorkspaceRelease(profile,running,window.fetch.bind(window),controller.signal);
   if(!controller.signal.aborted){setLatest(result.latest);setLastVerified(Date.now());setNotice(result.available?'A newer workspace is available. Finish open work before refreshing.':'This workspace version is current.')}}
  catch{if(active.current===controller)setError('PKR could not verify the latest workspace version. Try again when connected.')}
  finally{window.clearTimeout(timer);if(active.current===controller){active.current=null;setBusy(false)}}
 }
 function refresh(){
  if(!latest||latest===running||busy)return;
  const runtime=window as Window&{pkrHasPendingActions?:()=>boolean};
  const outcome=refreshAppSafely({pathname:window.location.pathname,online:navigator.onLine,hasPendingActions:()=>runtime.pkrHasPendingActions?.()===true||pendingLocalActions(window.localStorage),hasUnsavedDraft,confirm:message=>window.confirm(message),reload:()=>window.location.reload()});
  setNotice(refreshOutcomeMessage(outcome));
 }
 if(!sameOriginReview)return null;
 return <section className="panel"><header className="section-head"><div><h2>App updates</h2><p>Keep your current session open until you finish recording changes.</p></div></header><div className="kv"><div><span>Current workspace</span><b>{/^[a-f0-9]{40}$/.test(running)?running.slice(0,8):'Not verified'}</b></div><div><span>Latest verified workspace</span><b>{latest?latest.slice(0,8):'Not verified'}</b></div><div><span>Last check attempt</span><b>{lastAttempt?new Date(lastAttempt).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' Brisbane':'Not checked'}</b></div><div><span>Last successful verification</span><b>{lastVerified?new Date(lastVerified).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})+' Brisbane':'Not verified'}</b></div></div><p className="muted">Updates do not reload PKR automatically. Complete live games, pending changes and saved or cancelled drafts before refreshing.</p><div className="actions"><button className="btn" disabled={busy} onClick={()=>void check()}>{busy?'Checking update…':'Check for workspace update'}</button>{latest&&latest!==running&&<><button className="btn primary" disabled={busy} onClick={refresh}>Refresh workspace</button><button className="btn link" onClick={()=>{setLatest(null);setNotice('Update postponed. Your current workspace is still open.')}}>Later</button></>}</div>{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</section>;
}
