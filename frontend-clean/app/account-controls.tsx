'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api,clearToken,getToken,hasAuthSession,hasApprovedDeviceCredential,rememberApprovedDevice,fmtDate,type User,type EventDetail} from '@domain/api';
import {checkedIdentityEvidence,type IdentityEvidence} from '@domain/batch4-identity';
import {readOwnEntitlement,membershipView,entitlementEvidence,type Membership} from '@domain/membership-access';
import {MemberProfile} from './player-admin';
import {assertAccountExitSafe} from '@domain/batch6-account-safety';
import {SupportSummary} from './support-summary';
import {releaseReviewPushBeforeLogout} from './push-connection';
import {sameOriginReview,productionWorkspace,workspaceOrigin} from './review-scope';

const staging=workspaceOrigin;
const codePattern=/^[A-HJ-NP-Z2-9]{16}$/;
const whole=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
export async function ownAccount(id:string){const me=await api.auth.me();if(!id||me.id!==id)throw Error('The signed-in account changed. Reopen account settings.');return me}
function Panel({title,sub,children}:{title:string;sub?:string;children:ReactNode}){return <section className="panel"><header className="section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div></header>{children}</section>}
function useActive(){const active=useRef(false);useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);return active}
// Use the original shared authentication API on the same origin; the
// review mount does not own the original installation's service worker.
async function signOutCurrentAccount(memberId:string,retainedWork:()=>boolean=()=>false,switchAccount=false){
 const verifyWork=()=>assertAccountExitSafe(window.localStorage,()=>((window as Window&{pkrHasPendingActions?:()=>boolean}).pkrHasPendingActions?.()===true),retainedWork);
 verifyWork();
 const token=getToken();
 if(!token)throw Error('The original session could not be verified. Reopen account settings.');
 await ownAccount(memberId);
 if(getToken()!==token)throw Error('The signed-in session changed. Reopen account settings.');
 verifyWork();
 if(!sameOriginReview)await releaseReviewPushBeforeLogout(memberId);
 verifyWork();
 if(getToken()!==token)throw Error('The signed-in session changed. Reopen account settings.');
 const ack=await api.auth.logout() as {ok?:boolean};
 if(ack?.ok!==true)throw Error('Server sign-out could not be confirmed.');
 if(getToken()!==token)throw Error('The signed-in session changed. Reopen account settings.');
 // The shared helper removes both local credentials and requests renewal
 // credential revocation. No assertion of remote/all-device or push logout.
 clearToken();
 // Drop the prior room selection rather than suggesting it to another account.
 try{localStorage.removeItem('pkr-clean-room')}catch{}
 window.location.replace(switchAccount?'/mobile-login?help=recover':'/mobile-login');
}
export function SessionSignOut({memberId,disabled=false,retainedWork=()=>false,switchOnly=false}:{memberId:string;disabled?:boolean;retainedWork?:()=>boolean;switchOnly?:boolean}){
 const [open,setOpen]=useState(false),[switching,setSwitching]=useState(false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),active=useActive();
 useEffect(()=>{if(!open)return;const d=dialog.current;d?.showModal();return()=>{if(d?.open)d.close()}},[open]);
 function close(){if(!lock.current)setOpen(false)}
 async function submit(){
  if(!confirmed||lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{await signOutCurrentAccount(memberId,retainedWork,switching)}
  catch(e){if(active.current)setError(e instanceof Error?e.message:'Sign-out could not be verified.')}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const begin=(next:boolean)=>{setSwitching(next);setConfirmed(false);setError('');setOpen(true)};
 return <>{!switchOnly&&<button type="button" className="btn session-signout" disabled={disabled} onClick={()=>begin(false)}>Sign out</button>}<button type="button" className="btn" disabled={disabled} onClick={()=>begin(true)}>Switch account</button>{open&&<dialog ref={dialog} className="dialog session-signout-dialog" aria-labelledby="session-signout-title" onCancel={e=>{e.preventDefault();close()}}><header className="dialog-head"><h2 id="session-signout-title">{switching?'Confirm account switch':'Confirm sign-out'}</h2><button type="button" className="icon-btn" aria-label="Close sign-out" disabled={busy} onClick={close}>×</button></header><div className="dialog-body"><p>{switching?'Sign out of this account first, then sign in to the other existing account. Recover your original account separately if needed; do not create a duplicate membership.':'Sign out of this installation. Other devices are not signed out.'} Finish any active game work and synchronise pending changes first.</p><label className="row"><span className="copy">{switching?'My game changes are synchronised and I want to switch accounts.':'My game changes are synchronised and I want to sign out.'}</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm synchronised changes" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label>{error&&<p className="notice" role="alert">{error}</p>}<div className="actions"><button type="button" className="btn primary" disabled={!confirmed||busy} onClick={()=>void submit()}>{busy?'Signing out…':switching?'Confirm account switch':'Confirm sign-out'}</button><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button></div></div></dialog>}</>
}
function AccountIdentityEvidence({memberId}:{memberId:string}){
 const [saved,setSaved]=useState<IdentityEvidence|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');const active=useActive();
 async function load(){if(busy)return;setBusy(true);setError('');setSaved(null);try{await ownAccount(memberId);const value=checkedIdentityEvidence(await api.auth.identityEvidence(),memberId);await ownAccount(memberId);if(active.current)setSaved(value)}catch(e){if(active.current)setError(e instanceof Error?e.message:'Account evidence unavailable.')}finally{if(active.current)setBusy(false)}}
 return <Panel title="Account identity and recovery" sub="Your own saved account only"><button className="btn" disabled={busy} onClick={()=>void load()}>{busy?'Checking…':saved?'Refresh identity evidence':'Review identity evidence'}</button>{error&&<p role="alert">{error}</p>}{saved&&<><div className="kv"><div><span>Sign-in identity</span><b>{saved.provider==='google'?'Google linked':saved.provider==='host_approved'?'Host-approved account':'Provider not established'}</b></div><div><span>Phone ownership</span><b>{saved.phone_ownership==='verified'?'Verified record '+fmtDate(saved.phone_verified_at!):saved.phone_ownership==='not_recorded'?'No verified ownership record':'Evidence unavailable'}</b></div><div><span>Unified recovery request</span><b>{saved.unified_recovery==='pending'?'Awaiting approval':saved.unified_recovery==='approved'?'Approved, completion pending':saved.unified_recovery==='none_recorded'?'No current unified request':'Evidence unavailable'}</b></div><div><span>Google linking</span><b>{saved.google_link_eligible?'Eligible in native account settings':'Not established as eligible'}</b></div><div><span>This installation</span><b>{hasApprovedDeviceCredential()?'Renewal credential stored':'No saved renewal credential'}</b></div></div><p className="muted">Host approval alone is not verification of phone ownership. Legacy recovery requests and other-device approvals are not included. Use the existing recovery or Google linking controls; do not create a duplicate account.</p></>}</Panel>
}
export function AccountProfile({user,room,manager}:{user:User;room:EventDetail;manager:boolean}){
 const [edit,setEdit]=useState(false),[alias,setAlias]=useState<string|null>(null);
 const player=room.members?.find(m=>m.id===user.id);
 return <><Panel title="Personal details" sub="Your original sign-in identity is preserved."><div className="form account-identity"><label className="field"><span>Display name</span><input className="input" value={user.name} readOnly aria-label="Original display name"/></label><label className="field"><span>Linked email</span><input className="input" value={user.email||'Approved account'} readOnly aria-label="Original linked email"/></label>{alias&&<label className="field"><span>Club screen name</span><input className="input" value={alias} readOnly aria-label="Saved club screen name"/></label>}</div><p className="muted">Changing a club screen name does not change your original account, result ownership or membership. Contact support to review a linked email or account identity.</p>{player&&<button className="btn primary" aria-expanded={edit} onClick={()=>setEdit(v=>!v)}>{edit?'Close player editor':'Edit my club profile'}</button>}</Panel><AccountIdentityEvidence key={user.id} memberId={user.id}/>{edit&&player&&<MemberProfile key={room.id+':'+user.id} roomId={room.id} memberId={user.id} player={player} manager={manager} host={false} onSaved={p=>setAlias(p.screen_name)} onRoster={()=>{}}/>}</>
}
export function DeviceSecurity({memberId,retainedWork=()=>false,sessionControls=true}:{memberId:string;retainedWork?:()=>boolean;sessionControls?:boolean}){
 const active=useActive(),lock=useRef(false);
 const [ready,setReady]=useState(false),[approved,setApproved]=useState(false),[installed,setInstalled]=useState(false),[busy,setBusy]=useState(false),[pending,setPending]=useState<'remember'|'transfer'|'logout'|null>(null),[confirm,setConfirm]=useState(false),[code,setCode]=useState<{value:string;until:number}|null>(null),[remaining,setRemaining]=useState(0),[notice,setNotice]=useState(''),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;setReady(false);setError('');void ownAccount(memberId).then(()=>{if(live){setReady(true);setApproved(hasApprovedDeviceCredential());setInstalled(window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Current account unavailable.')});return()=>{live=false}},[memberId,retry]);
 useEffect(()=>{if(!code)return;const tick=()=>{const left=Math.max(0,Math.ceil((code.until-Date.now())/1000));setRemaining(left);if(!left)setCode(null)};tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer)},[code]);
 function choose(next:typeof pending){setPending(next);setConfirm(false);setCode(null);setError('');setNotice('')}
 async function apply(){
  if(!ready||!pending||!confirm||lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   await ownAccount(memberId);if(!active.current)return;
   if(pending==='remember'){
    if(hasApprovedDeviceCredential())throw Error('This device already has a saved approval. Recheck its status.');
    if(!await rememberApprovedDevice()||!hasApprovedDeviceCredential())throw Error('Device approval could not be confirmed.');
    await ownAccount(memberId);if(active.current){setApproved(true);setNotice('A device renewal credential is saved for this installation.')}
   }else if(pending==='transfer'){
    const started=Date.now(),r=await api.auth.transferStart();
    if(!codePattern.test(r.code)||!whole(r.expires_in)||r.expires_in<1||r.expires_in>300)throw Error('The transfer code could not be verified.');
    await ownAccount(memberId);if(active.current){setCode({value:r.code,until:started+r.expires_in*1000});setRemaining(Math.max(0,Math.ceil((started+r.expires_in*1000-Date.now())/1000)))}
   }else{
    await signOutCurrentAccount(memberId,retainedWork);return;
   }
   if(active.current){setPending(null);setConfirm(false)}
  }catch(e){if(active.current){setPending(null);setConfirm(false);setError((e instanceof Error?e.message:'Account action could not be verified.')+' Recheck the saved account before retrying.');setReady(false)}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <><Panel title="Approved devices" sub="Current installation only; PKR does not expose an all-device inventory.">{ready?<div className="kv"><div><span>Current session</span><b>Account verified</b></div><div><span>Installation</span><b>{installed?'Standalone app':'Browser'}</b></div><div><span>Saved device renewal</span><b>{approved?'This device can renew its saved sign-in':'No saved renewal on this device'}</b></div><div><span>Biometric unlock</span><b>Not enabled on web</b></div></div>:!error?<p role="status">Checking your current session…</p>:null}<p className="muted">Use device approval only on your own private device. A stored renewal credential is not proof that every other device is authorised.</p><div className="actions"><button className="btn" disabled={busy} onClick={()=>{choose(null);setRetry(n=>n+1)}}>Recheck device</button>{ready&&!approved&&<button className="btn primary" disabled={busy||!!pending} onClick={()=>choose('remember')}>Approve this device</button>}</div><a className="btn link" href="/install">Installation and reconnect guide</a></Panel><Panel title="Restore your account on another device" sub="Use a short-lived private code from this signed-in account."><p>On your new device, open PKR and choose restore using a transfer code. Do not share a code with another person, and do not create a duplicate account.</p><button className="btn" disabled={!ready||busy||!!pending||!!code} onClick={()=>choose('transfer')}>Generate transfer code</button>{code&&remaining>0&&<div className="notice"><label className="field"><span>Private transfer code</span><input className="transfer-code" aria-label="Private transfer code" autoComplete="off" readOnly value={code.value.match(/.{4}/g)?.join('-')||code.value}/></label><p>Expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}. Keep this code private.</p><button className="btn" onClick={()=>setCode(null)}>Hide transfer code</button><small>Hiding the code does not revoke it on the server. It will expire automatically.</small></div>}<a className="btn link" href="/mobile-login?help=recover">Original-account recovery guide</a></Panel>{sessionControls&&<Panel title="Account security" sub="Sign out of this installation."><p>Synchronise saved changes and finish any active game work first. This does not claim to sign you out of other devices or revoke every token.</p>{sameOriginReview?<SessionSignOut memberId={memberId} retainedWork={retainedWork} disabled={!ready||busy||!!pending}/>:<><button className="btn" disabled={!ready||busy||!!pending} onClick={()=>choose('logout')}>Sign out</button><SessionSignOut switchOnly memberId={memberId} retainedWork={retainedWork} disabled={!ready||busy||!!pending}/></>}</Panel>}{pending&&<Panel title={pending==='remember'?'Confirm device approval':pending==='transfer'?'Confirm transfer code':'Confirm sign-out'}><label className="row"><span className="copy">{pending==='remember'?'This is my private device and I want PKR to retain a renewal credential.':pending==='transfer'?'I will use this code only to restore my own account.':'My game changes are synchronised and I want to sign out of this installation.'}</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm account security action" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!confirm||busy} onClick={()=>void apply()}>Confirm {pending==='remember'?'device approval':pending==='transfer'?'transfer code':'sign-out'}</button><button className="btn" disabled={busy} onClick={()=>choose(null)}>Cancel</button></div></Panel>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</>
}
type Deletion=Awaited<ReturnType<typeof api.auth.deletionRequest>>['request'];
function checkedRequest(r:Deletion){if(r!==null&&(!r||typeof r.id!=='string'||!r.id||typeof r.status!=='string'||!r.status||!whole(r.requested_at)||!whole(r.updated_at)||r.requested_at<0||r.updated_at<r.requested_at))throw Error('Saved deletion request unavailable.');return r}
export function PrivacyControls({memberId}:{memberId:string}){
 const active=useActive(),lock=useRef(false);
 const [request,setRequest]=useState<Deletion>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[confirm,setConfirm]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 async function read(){await ownAccount(memberId);return checkedRequest((await api.auth.deletionRequest()).request)}
 useEffect(()=>{let live=true;setReady(false);setConfirm(false);setError('');void read().then(r=>{if(live){setRequest(r);setReady(true)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Privacy service unavailable.')});return()=>{live=false}},[memberId,retry]);
 async function submit(){
  if(!ready||!confirm||request&&request.status!=='cancelled'||lock.current)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{const before=await read();if(JSON.stringify(before)!==JSON.stringify(request))throw Error('Deletion request status changed. Refresh before proceeding.');if(!active.current)return;
   const ack=checkedRequest((await api.auth.requestDeletion()).request);if(!ack||!['requested','processing'].includes(ack.status))throw Error('Request acknowledgement unavailable.');
   const saved=await read();if(!saved||saved.id!==ack.id||!['requested','processing'].includes(saved.status))throw Error('Saved deletion request could not be verified.');
   if(active.current){setRequest(saved);setConfirm(false);setNotice('Account deletion requested and verified in the saved request register. Deletion is not yet confirmed complete.')}
  }catch(e){if(active.current){setReady(false);setConfirm(false);setError((e instanceof Error?e.message:'Request unavailable.')+' Refresh the saved request before retrying. The server may already have received it.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <><Panel title="Privacy and account data" sub="Your records and account rights."><div className="rows">{[['Privacy policy','/privacy'],['Terms of service','/terms'],['Responsible use','/responsible-use'],['Help and account recovery','/support']].map(([label,path])=><a className="row" key={path} href={staging+path}><span className="copy"><strong>{label}</strong><small>Published PKR information</small></span><span className="pill">View</span></a>)}</div><p>For access to personal data or corrections to your original account, contact PKR support. Shared game, settlement and audit records may be retained where legally required.</p></Panel><SupportSummary/><Panel title="Account deletion" sub="A request for verified processing, separate from subscription cancellation."><p>Synchronise your records and manage any existing subscription before requesting deletion. A request does not confirm cancellation or immediate erasure.</p>{ready?<><p>{request?'Current request: '+request.status:'No deletion request is currently recorded.'}</p>{request&&<p className="muted">Requested {fmtDate(request.requested_at)} · updated {fmtDate(request.updated_at)}</p>}{sameOriginReview?<p className="muted">Account deletion requests remain in the <a className="btn link" href="/account/deletion">{productionWorkspace?'existing account controls':'existing staging account controls'}</a>.</p>:(!request||request.status==='cancelled')&&<><label className="row"><span className="copy">I am requesting deletion of my own PKR account and personal data.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm own account deletion" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/></label><button className="btn" disabled={!confirm||busy} onClick={()=>void submit()}>Request account deletion</button></>}</>:!error?<p role="status">Checking deletion request status…</p>:null}<button className="btn" disabled={busy} onClick={()=>{setNotice('');setRetry(n=>n+1)}}>Refresh deletion status</button>{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</Panel></>
}
export function SubscriptionControls({memberId}:{memberId:string}){
 const active=useActive(),lock=useRef(false),[saved,setSaved]=useState<Membership|null>(null),[retry,setRetry]=useState(0),[busy,setBusy]=useState(false),[checking,setChecking]=useState(true),[error,setError]=useState(''),[portal,setPortal]=useState(''),[now,setNow]=useState(Date.now);
 const generation=useRef(0);
 useEffect(()=>{
  const interval=window.setInterval(()=>setNow(Date.now()),1000);
  const refresh=()=>{if(document.visibilityState==='visible'){setRetry(n=>n+1)}};
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{window.clearInterval(interval);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)};
 },[]);
 useEffect(()=>{
  const request=++generation.current,session=getToken();
  let live=true;const valid=()=>live&&active.current&&request===generation.current&&getToken()===session;
  setSaved(null);setPortal('');setError('');setChecking(true);setNow(Date.now());
  void readOwnEntitlement(memberId,()=>ownAccount(memberId),()=>api.billing.plan(),valid).then(v=>{if(valid()){setSaved(v);setNow(Date.now())}}).catch(()=>{if(valid())setError('Saved entitlement could not be verified. Refresh your original account or contact support.')}).finally(()=>{if(valid())setChecking(false)});
  return()=>{live=false};
 },[memberId,retry]);
 const view=membershipView(saved,memberId,!checking,now),evidence=entitlementEvidence(saved,memberId,!checking,now);
 async function manage(){
  if(sameOriginReview||!evidence?.manageExisting||lock.current)return;
  const request=++generation.current,session=getToken(),valid=()=>active.current&&generation.current===request&&getToken()===session;
  lock.current=true;setBusy(true);setError('');setPortal('');
  try{
   const fresh=await readOwnEntitlement(memberId,()=>ownAccount(memberId),()=>api.billing.plan(),valid);
   const checked=entitlementEvidence(fresh,memberId,true);if(!checked?.manageExisting)throw Error('No existing billing portal is recorded.');
   if(!valid())return;
   const r=await api.billing.portal(),url=new URL(r.url);
   if(url.protocol!=='https:'||url.hostname!=='billing.stripe.com'||url.username||url.password||url.port)throw Error('The original billing provider URL could not be verified.');
   await ownAccount(memberId);if(valid()){setSaved(fresh);setNow(Date.now());setPortal(url.href)}
  }catch{if(valid())setError('Existing subscription management could not be verified. Refresh your original account.')}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <Panel title="Subscription and entitlement" sub="Saved access and original billing provider.">{checking?<p role="status">Checking saved entitlement…</p>:<><h3>{view.label}</h3><p className="muted">{view.state==='lifetime'?'Your hosting access has no expiry. No recurring payment is required.':view.detail}</p></>}{evidence&&<><div className="kv"><div><span>Billing source</span><b>{evidence.source}</b></div><div><span>Access status</span><b>{evidence.status}</b></div>{evidence.dateLabel&&<div><span>{evidence.dateLabel}</span><b>{evidence.date}</b></div>}<div><span>Last verified</span><b>{evidence.checked}</b></div>{view.limits&&<div><span>Saved plan limits</span><b>{view.limits}</b></div>}</div><p className="muted">Existing entitlement is not changed by this screen. Do not buy another subscription to recover access.</p>{sameOriginReview?(productionWorkspace?(evidence.manageExisting&&<a className="btn" href="/account">Manage existing membership and billing</a>):<p className="muted">Billing is not enabled from this review page.</p>):evidence.manageExisting&&<button className="btn" disabled={busy} onClick={()=>void manage()}>Prepare existing billing portal</button>}</>}{portal&&evidence?.manageExisting&&<><p>The original provider link is ready. Returning to PKR rechecks the saved entitlement; it does not confirm a change or payment.</p><a className="btn primary" href={portal} target="_blank" rel="noopener noreferrer">Open existing billing portal</a></>}<button className="btn link" disabled={busy||checking} onClick={()=>setRetry(n=>n+1)}>Refresh saved entitlement</button><a className="btn link" href={staging+'/support'}>Subscription help and original-account recovery</a>{error&&<p role="alert" className="notice">{error}</p>}</Panel>
}
