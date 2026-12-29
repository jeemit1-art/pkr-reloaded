'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '@/lib/api';
type Request={id:string;status:string;requested_at:number;updated_at:number};
export default function DeletionPage(){
 const [ready,setReady]=useState(false),[signedIn,setSignedIn]=useState(false),[request,setRequest]=useState<Request|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[confirmed,setConfirmed]=useState(false);
 const lock=useRef(false),alive=useRef(true);
 async function load(submit=false){
  if(lock.current)return;lock.current=true;setBusy(true);setNotice('');
  try{const r=submit?await api.auth.requestDeletion():await api.auth.deletionRequest();if(alive.current){setRequest(r.request);setNotice(submit?'Deletion requested. This is not confirmation of completed deletion.':'');}}
  catch(e){if(alive.current)setNotice(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;const auth=!!getToken();setSignedIn(auth);setReady(true);if(auth)void load();return()=>{alive.current=false}},[]);
 return <main style={{maxWidth:720,margin:'0 auto',padding:'32px 20px',lineHeight:1.65}}>
  <h1>Account deletion</h1><p>Initiate deletion of your own PKR account and personal data. Requests require verified processing. Shared game, settlement and audit history will be assessed for lawful retention.</p>
  <p>Before requesting deletion, synchronise any offline records and use <a href="/account#settings-profile">billing management</a> for existing subscriptions. A deletion request is not a cancellation confirmation. If you cannot sign in, use <a href="/support">account recovery and support</a>; do not create a duplicate account.</p>
  {!ready?<p>Checking sign-in…</p>:!signedIn?<p><a href="/mobile-login">Sign in to manage your deletion request</a>, then return to this page.</p>:<>
   <p>{request?'Current request: '+request.status:'No deletion request is currently recorded.'}</p>
   <button disabled={busy} onClick={()=>void load()}>Refresh status</button>
   {(!request||request.status==='cancelled')&&<div style={{display:'grid',gap:12,marginTop:24}}><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I am requesting deletion of my own account and personal data.</label><button disabled={busy||!confirmed} onClick={()=>{setConfirmed(false);void load(true)}}>Request account deletion</button></div>}
  </>}
  {!!notice&&<p role="status">{notice}</p>}<p><a href="/privacy">Privacy information</a> · <a href="/account">Account settings</a></p>
 </main>
}
