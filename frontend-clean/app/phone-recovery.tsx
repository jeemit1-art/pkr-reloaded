'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {api,fmtDate,getToken,hasApprovedDeviceCredential,saveToken,clearToken,rememberApprovedDevice} from '@domain/api';
import {EntryFrame} from './private-entry';
type Preview=Awaited<ReturnType<typeof api.phoneInvites.preview>>;
const tokenOk=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const idOk=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
function checked(p:Preview){if(!p||typeof p.event_name!=='string'||!p.event_name.trim()||p.event_name.length>300||typeof p.masked_phone!=='string'||p.masked_phone.length>32||!['member','cohost'].includes(p.role)||!Number.isSafeInteger(p.expires_at)||p.expires_at<=Date.now()/1000||p.approval_required!==true||p.delivery!=='manual_whatsapp')throw Error('Private invitation details could not be verified. Ask the host for a fresh link.');return p}
function noExisting(){if(getToken()||hasApprovedDeviceCredential())throw Error('An account or device credential is already saved. Use that original account first; this request will not replace it.')}
export function PhoneRecovery({token}:{token:string}){
 const key='pkr:join-claim:'+token;
 const [preview,setPreview]=useState<Preview|null>(null),[claim,setClaim]=useState(''),[uncertain,setUncertain]=useState(false),[name,setName]=useState(''),[confirm,setConfirm]=useState(false),[remember,setRemember]=useState(false),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState(''),[restored,setRestored]=useState<{name:string;roomId:string}|null>(null),[blocked,setBlocked]=useState(false);
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{let live=true;setLoading(true);setError('');setPreview(null);setClaim('');setUncertain(false);setBlocked(false);void(async()=>{if(!tokenOk(token))throw Error('Invalid private invitation link.');const old=localStorage.getItem(key);if(live){setClaim(tokenOk(old)?old:'');setUncertain(!!old&&!tokenOk(old));setBlocked(!!getToken()||hasApprovedDeviceCredential())}const p=checked(await api.phoneInvites.preview(token));if(live)setPreview(p)})().catch(e=>{if(live)setError(e instanceof Error?e.message:'Invitation unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[token,key,retry]);
 async function ask(e:FormEvent){
  e.preventDefault();if(!preview||!confirm||busy||claim||uncertain||lock.current)return;
  const display=name.trim();if(display.length<2||display.length>60||/[<>\x00-\x1f\x7f]/.test(display)){setError('Enter a name your host recognises.');return}
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{noExisting();const current=checked(await api.phoneInvites.preview(token));if(JSON.stringify(current)!==JSON.stringify(preview))throw Error('Invitation details changed. Refresh before requesting access.');if(!alive.current)return;noExisting();
   if(localStorage.getItem(key))throw Error('This browser already has a saved request. Refresh rather than submitting another.');
   // Save a marker before sending. A lost response must not cause another request.
   localStorage.setItem(key,'request-in-progress');setUncertain(true);
   const result=await api.phoneInvites.requestApproval(token,display);
   if(result.status!=='pending'||!tokenOk(result.claim))throw Error('The private request was not confirmed. Ask the host to review the original request.');
   localStorage.setItem(key,result.claim);
   if(alive.current){setClaim(result.claim);setUncertain(false);setConfirm(false);setNotice('Private request saved. Your host must approve it before access is granted.')}
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Request unavailable. Do not submit another request until the host has checked.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function complete(){
  if(!tokenOk(claim)||lock.current||busy||restored)return;
  lock.current=true;setBusy(true);setError('');setNotice('');let credential='';
  try{
   noExisting();if(localStorage.getItem(key)!==claim)throw Error('The saved private request changed. Refresh first.');
   const result=await api.phoneInvites.completeApproval(claim,token);
   if(result.status==='pending'&&!result.ok){if(alive.current)setNotice('Still waiting for explicit host approval. No membership or account has been restored yet.');return}
   if(result.ok!==true||typeof result.token!=='string'||!result.token||result.token.length>16384||!idOk(result.event_id)||!idOk(result.account_id))throw Error('Approved access response could not be verified.');
   if(!alive.current)return;noExisting();credential=result.token;saveToken(credential);
   const [person,rooms]=await Promise.all([api.auth.me(),api.events.list()]);
   if(!idOk(person.id)||person.id!==result.account_id||!person.name||getToken()!==credential||!Array.isArray(rooms)||!rooms.some(r=>r.id===result.event_id&&['host','cohost','member'].includes(r.role??'')))throw Error('The restored account and approved club membership could not be verified.');
   localStorage.removeItem(key);
   if(remember&&getToken()===credential){const saved=await rememberApprovedDevice();if(!saved&&alive.current)setNotice('Account restored, but device approval could not be confirmed. Review security settings later.')}
   if(alive.current)setRestored({name:person.name,roomId:result.event_id});
  }catch(e){if(credential&&getToken()===credential)clearToken();if(alive.current){setError(e instanceof Error?e.message:'Approval could not be verified.');if(credential||/declin|expired|revoked|replaced|redeemed|no longer valid/i.test(e instanceof Error?e.message:'')){setClaim('');setUncertain(true);try{localStorage.setItem(key,'request-closed')}catch{}}}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <EntryFrame><div className="eyebrow">Private PKR access</div><h1>{preview?.event_name||'Private phone access'}</h1><p>Use the personal link from your host. Existing players should use a recovery invitation linked to their original account, not a new player invitation. A link alone does not verify a phone or grant access.</p>{restored?<section className="panel"><h2>Approved account restored</h2><p>Signed in as {restored.name}. Check that this is your original account before continuing.</p><a className="btn primary" href={'/?room='+encodeURIComponent(restored.roomId)}>Open approved club</a></section>:loading?<p role="status">Checking your private invitation…</p>:<>{preview&&<div className="kv"><div><span>Intended contact</span><b>{preview.masked_phone}</b></div><div><span>Requested access</span><b>{preview.role==='cohost'?'Co-host':'Member'}</b></div><div><span>Link expires</span><b>{fmtDate(preview.expires_at)}</b></div></div>}{blocked?<><p className="notice">A saved account or device credential is present. Do not replace the original account with another invitation.</p><a className="btn primary" href="/mobile-login?help=recover">Review existing account</a></>:claim?<section className="panel"><h2>Awaiting host approval</h2><p>Return on this same browser. Checking approval completes the existing server-approved request; it does not create a second request.</p><label className="row"><span className="copy">Remember the verified account on this private device</span><input className="workspace-checkbox" type="checkbox" aria-label="Remember restored device" checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/></label><button className="btn primary" disabled={busy} onClick={()=>void complete()}>{busy?'Verifying…':'Check approval now'}</button></section>:uncertain?<p className="notice">A prior request may be pending or closed. Ask your host to review it and issue a fresh recovery link if needed. Do not submit a duplicate request.</p>:preview?<form className="form" onSubmit={ask}><label className="field"><span>Name your host recognises</span><input aria-label="Recovery display name" autoComplete="name" maxLength={60} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label><label className="row"><span className="copy">This private invitation is intended for me. My host will verify the original contact and account.</span><input className="workspace-checkbox" type="checkbox" aria-label="Confirm intended recovery" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/></label><button className="btn primary" type="submit" disabled={busy||!confirm||name.trim().length<2}>Request host approval</button></form>:null}<button className="btn" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Refresh private invitation</button></>}{notice&&<p className="notice" role="status">{notice}</p>}{error&&<p className="notice" role="alert">{error}</p>}<a className="btn link" href="/mobile-login?help=recover">Original-account recovery guide</a></EntryFrame>
}
