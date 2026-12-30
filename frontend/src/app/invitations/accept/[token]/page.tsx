'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useParams,useRouter} from 'next/navigation';
import {inviteApi,exchangeInvitationCode,invitationLogin,switchInvitationAccount,finishPhoneInvitation,InvitationError,scopeText,inviteDate,absoluteInviteDate,type InvitePreview,type InviteClaim} from '@/lib/invitation-api';
import {PkrEntryBrand} from '@/components/SavedRoleSurface';
import {remainingLabel,pendingAction} from '@/lib/invitation-lifecycle';
export default function AcceptInvitation(){
 const {token}=useParams<{token:string}>(),router=useRouter();
 const [preview,setPreview]=useState<InvitePreview|null>(null),[person,setPerson]=useState<{id:string;name:string;email:string}|null>(null),[claim,setClaim]=useState<InviteClaim|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[authError,setAuthError]=useState('');
 const lock=useRef(false);
 const [phoneName,setPhoneName]=useState(''),[phoneKey,setPhoneKey]=useState(''),[phoneStatus,setPhoneStatus]=useState('');
 const phoneStorage='pkr_invite_claim_'+token;
 useEffect(()=>{try{setPhoneKey(localStorage.getItem(phoneStorage)||'')}catch{}},[phoneStorage]);
 const refresh=useCallback(async()=>{
  if(!/^[a-f0-9]{64}$/.test(token)){setError('Invalid invitation link. Ask the host to send a new one.');setLoading(false);return;}
  try{const p=await inviteApi.preview(token);setPreview(p);
    const me=await inviteApi.me().catch(e=>{if(e instanceof InvitationError&&e.status===401)return null;throw e});setPerson(me);
    if(me){try{setClaim(await inviteApi.claim(token));setAuthError('')}catch(e){setClaim(null);setAuthError(e instanceof Error?e.message:'This account cannot accept the invitation.')}}
    else setClaim(null);
  }catch(e){setError(e instanceof Error?e.message:'Could not check invitation.')}finally{setLoading(false)}
 },[token]);
 useEffect(()=>{let active=true;(async()=>{const url=new URL(window.location.href),code=url.searchParams.get('code');if(code){try{await exchangeInvitationCode(code);url.searchParams.delete('code');window.history.replaceState({},'',url.toString())}catch(e){if(active)setAuthError('Sign-in could not be confirmed. Use the original invitation to try again.')}}if(active)await refresh()})();return()=>{active=false}},[refresh]);
 useEffect(()=>{if(claim?.status!=='pending')return;const t=setInterval(()=>{if(document.visibilityState==='visible')void refresh()},10000);const focus=()=>void refresh();window.addEventListener('focus',focus);return()=>{clearInterval(t);window.removeEventListener('focus',focus)}},[claim?.status,refresh]);
 async function accept(){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{setClaim(await inviteApi.claim(token,true));await refresh()}catch(e){setError(e instanceof Error?e.message:'Acceptance not confirmed. Check again before retrying.')}finally{lock.current=false;setBusy(false)}}
 async function phoneAction(request:boolean){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{
   let key=phoneKey;
   if(request&&!key){key=Array.from(crypto.getRandomValues(new Uint8Array(32))).map(n=>n.toString(16).padStart(2,'0')).join('');localStorage.setItem(phoneStorage,key);setPhoneKey(key)}
   if(!key)throw Error('Return to the original device or ask the host for a new invitation.');
   const result=request?await inviteApi.phoneRequest(token,key,phoneName):await inviteApi.phoneComplete(token,key);
   setPhoneStatus(result.status);
   if(result.token){await finishPhoneInvitation(result.token);try{localStorage.removeItem(phoneStorage)}catch{}setPhoneKey('');await refresh()}
  }catch(e){setError(e instanceof Error?e.message:'Phone access could not be confirmed.')}finally{lock.current=false;setBusy(false)}
 }
 useEffect(()=>{if(!phoneKey||person||['closed','declined'].includes(phoneStatus))return;const t=setInterval(()=>{if(document.visibilityState==='visible')void phoneAction(false)},12000);return()=>clearInterval(t)},[phoneKey,person,phoneStatus]);
 const go=()=>{const a=claim?.access;if(a?.destination==='game'&&a.game_id)router.replace('/invited-games/'+encodeURIComponent(a.game_id));else if(a?.destination==='club')router.replace('/dashboard?room='+encodeURIComponent(a.event_id))};
 const stage=typeof window!=='undefined'&&(window.location.hostname==='staging.mypkr.app'||window.location.hostname.includes('staging.'));
 return <main className="invitation-public-frame"><div className="pkr-invitation-v1"><div className="inv-public"><PkrEntryBrand label="YOUR PRIVATE INVITATION"/><section className="inv-panel" data-testid="invitation-acceptance">
  {loading?<p role="status">Checking secure invitation…</p>:<><span className="inv-kicker">PRIVATE PKR ACCESS</span><h1>{preview?.club||'Your invitation'}</h1>{preview&&<><p>{scopeText(preview.scope)}</p><p>{preview.state} · Expires {absoluteInviteDate(preview.expires_at)} · {remainingLabel(preview.remaining_seconds)}{preview.max_uses!==undefined?' · '+preview.accepted+'/'+preview.max_uses+' accepted':''}</p>{preview.scheduled_at&&<p>{inviteDate(preview.scheduled_at)} · Brisbane time</p>}<p className="inv-caption">{preview.scope==='game'?'Access only to this game and your own records. No club membership is granted.':preview.scope==='both'?'Join the club then respond to your game.':'Join the private club.'} Installation is optional.</p></>}
  {error&&<p className="inv-alert" role="alert">{error}</p>}{authError&&<p className="inv-alert" role="alert">{authError}</p>}
  {person&&<p className="inv-caption">Signed in as {person.name}{person.email?' · '+person.email:''}</p>}
  {claim?.status==='accepted'?<>{claim.access?.destination?<><strong>Invitation accepted</strong><button className="btn btn-primary" onClick={go}> {claim.access.destination==='game'?'Open game & RSVP':'Open my club'}</button></>:<p className="inv-alert">Your invitation was accepted earlier, but access is no longer active. Contact your host.</p>}</>:claim?.status==='pending'?<><strong>{pendingAction(preview?.state||'closed')}</strong><p>Your request is saved to your original PKR account. Check the saved status before taking any further joining action.</p><button className="btn btn-outline" onClick={()=>void refresh()}>Check approval now</button></>:claim?.status==='declined'?<p className="inv-alert">The host declined this request. Ask for a new personal invitation.</p>:preview?.state==='active'&&preview.expires_at>Date.now()/1000?person?<><button className="btn btn-primary" disabled={busy||!!authError} onClick={()=>void accept()}>{busy?'Checking…':preview.approval_required?'Request approval':'Accept invitation'}</button><p className="inv-caption">Use your original PKR account if you have played before. Do not create another profile for a lost login.</p></>:<><a className="btn btn-primary" href={invitationLogin(token)}>Continue with Google</a><p className="inv-caption">Already joined using a phone-only account? Recover that original membership first, then reopen this invitation.</p><a className="btn btn-outline" href="/mobile-login?help=recover">Recover existing access</a>{preview.phone_claim_supported&&<div className="inv-panel"><h2>Continue without Google</h2><p className="inv-caption">Your host must recognise you and confirm your original or first account. A WhatsApp link is not verified phone ownership. If you have played before, recover the original account.</p>{phoneKey?<><p>{phoneStatus||'Phone request saved on this device'}</p><button className="btn btn-primary" disabled={busy} onClick={()=>void phoneAction(false)}>Check phone approval</button><button className="btn btn-outline" disabled={busy||phoneName.trim().length<2} onClick={()=>void phoneAction(true)}>Retry original request</button><label>Name for retry<input value={phoneName} maxLength={60} onChange={e=>setPhoneName(e.target.value)}/></label></>:<><label>Name your host recognises<input value={phoneName} maxLength={60} onChange={e=>setPhoneName(e.target.value)}/></label><button className="btn btn-primary" disabled={busy||phoneName.trim().length<2} onClick={()=>{if(window.confirm('Confirm you are recovering your original PKR account or creating your first account. Your host must verify you.'))void phoneAction(true)}}>Request phone access</button></>}</div>}</>:<p className="inv-alert">This invitation is {preview?.state||'unavailable'}. Ask your host for a fresh link if you have not accepted it.</p>}
  {!person&&phoneKey&&preview?.state!=='active'&&<button className="btn btn-primary" disabled={busy} onClick={()=>void phoneAction(false)}>Check original phone approval</button>}
  {person&&<button className="btn btn-ghost" disabled={busy} onClick={()=>{if(window.confirm('Sign out of this account and sign in to the intended PKR account?'))void switchInvitationAccount(token)}}>Use a different account</button>}
  <a className="btn btn-outline" href={(stage?'pkr-test':'pkr')+'://invite/'+token}>Open installed PKR app</a><p className="inv-caption">If the native app is not installed, remain in your browser. Keep this link private.</p><button className="btn btn-ghost" onClick={()=>void refresh()}>Refresh invitation</button><a href="/dashboard">My PKR dashboard</a></>}
 </section></div></div></main>
}
