'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken,subscribeAuthSession} from '@/lib/api';
import {readDeletionRecord,canRequestDeletion,deletionStatusText,submitVerifiedDeletion,type DeletionRecord} from '@/lib/deletion-readback';
export default function DeletionPage(){
 const [ready,setReady]=useState(false),[signedIn,setSignedIn]=useState(false),[verified,setVerified]=useState(false);
 const [request,setRequest]=useState<DeletionRecord|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false),[epoch,setEpoch]=useState(0);
 const scope=useRef<{token:string|null}|null>(null),lock=useRef<object|null>(null);
 function current(s:{token:string|null}){return scope.current===s&&!!s.token&&getToken()===s.token}
 async function load(s:{token:string|null},submit=false,base:DeletionRecord|null=null){
  if(!current(s)||lock.current)return;lock.current=s;setBusy(true);setVerified(false);setNotice('');setError('');setConfirmed(false);
  const active=()=>current(s);
  try{
   const person=await api.auth.me();if(!active()||!person.id)throw Error('Your signed-in account could not be verified.');
   const check=async()=>{if(!active()||(await api.auth.me()).id!==person.id||!active())throw Error('Your signed-in account changed. Reopen privacy settings.')};
   const read=async()=>{await check();const saved=await api.auth.deletionRequest();await check();return saved};
   const saved=submit?await submitVerifiedDeletion(read,async()=>{await check();return api.auth.requestDeletion()},base,active):readDeletionRecord(await read());
   if(active()){setRequest(saved);setVerified(true);if(submit)setNotice('Deletion request recorded. This is not confirmation of completed deletion.')}
  }catch(e){if(active()){setRequest(null);setError(e instanceof Error?e.message:'Saved deletion status is unavailable. Refresh before submitting.')}}
  finally{if(lock.current===s)lock.current=null;if(active())setBusy(false)}
 }
 useEffect(()=>subscribeAuthSession(()=>{if(scope.current&&scope.current.token!==getToken()){scope.current=null;lock.current=null;setRequest(null);setVerified(false);setConfirmed(false);setSignedIn(false);setBusy(false);setNotice('');setError('');setEpoch(n=>n+1)}},false),[]);
 useEffect(()=>{
  const s={token:getToken()};scope.current=s;setSignedIn(!!s.token);setReady(true);setVerified(false);setRequest(null);setConfirmed(false);setBusy(false);
  if(s.token)void load(s);
  return()=>{if(scope.current===s)scope.current=null;if(lock.current===s)lock.current=null};
 },[epoch]);
 return <main className="pkr-batch3-legacy-route pkr-account-deletion" data-testid="account-deletion" aria-busy={busy}>
  <h1>Account deletion</h1><p>Initiate deletion of your own PKR account and personal data. Requests require verified processing. Shared game, settlement and audit history will be assessed for lawful retention.</p>
  <p>Before requesting deletion, synchronise any offline records and use <a href="/account#settings-profile">billing management</a> for existing subscriptions. A deletion request is not a cancellation confirmation. If you cannot sign in, use <a href="/support">account recovery and support</a>; do not create a duplicate account.</p>
  {!ready?<p role="status">Checking sign-in…</p>:!signedIn?<p><a href="/mobile-login">Sign in to manage your deletion request</a>, then return to this page.</p>:<>
   {busy?<p role="status">Checking your saved deletion status…</p>:verified?<p role="status">{deletionStatusText(request)}</p>:<p>Saved deletion status unavailable. Refresh before submitting a request.</p>}
   <button className="btn btn-outline" type="button" disabled={busy} onClick={()=>{if(scope.current)void load(scope.current)}}>Refresh status</button>
   {verified&&canRequestDeletion(request)&&<div className="pkr-deletion-confirmation"><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> <span>I am requesting deletion of my own account and personal data.</span></label><button className="btn btn-primary" type="button" disabled={busy||!confirmed} onClick={()=>{if(scope.current&&confirmed&&verified)void load(scope.current,true,request)}}>Request account deletion</button></div>}
  </>}
  {!!notice&&<p role="status">{notice}</p>}{!!error&&<p role="alert">{error}</p>}<p><a href="/privacy">Privacy information</a> · <a href="/account#settings-privacy">Back to privacy settings</a></p>
 </main>
}
