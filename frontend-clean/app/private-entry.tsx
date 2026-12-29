'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api,fmt} from '@domain/api';
import {inviteApi,inviteDate,scopeText,InvitationError,type InvitePreview,type InviteClaim,type GuestGameData} from '@domain/invitation-api';
import {Attendance} from './attendance';
import {inviteQr} from '@domain/invitation-qr';
import {workspaceOrigin} from './review-scope';
const staging=workspaceOrigin;
const validToken=(v:string)=>/^[a-f0-9]{64}$/.test(v);
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&/^[a-zA-Z0-9_-]+$/.test(v);
type Person={id:string;name:string;email?:string};
export function EntryFrame({children}:{children:ReactNode}){return <main className="access private-entry"><section className="panel"><a href="/" className="brand" aria-label="PKR workspace"><img src="/brand.svg" alt="PKR"/></a>{children}</section></main>}
export function PrivateQR({url}:{url:string}){
 let matrix:boolean[][];try{matrix=inviteQr(url)}catch{return <p role="status">QR unavailable. Copy the private link instead.</p>}
 const d=matrix.flatMap((row,y)=>row.map((on,x)=>on?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
 return <div className="private-qr"><svg role="img" aria-label="Scan private invitation link" viewBox="0 0 57 57" width="228" height="228" shapeRendering="crispEdges"><rect width="57" height="57" fill="#fff"/><path d={d} fill="#000"/></svg><small>Share only with the intended recipient. Scanning does not grant access.</small></div>
}
function checkPreview(p:InvitePreview){if(!p||typeof p.club!=='string'||!['club','game','both'].includes(p.scope)||typeof p.approval_required!=='boolean'||!Number.isSafeInteger(p.expires_at))throw Error('Invitation details could not be verified.');return p}
function checkClaim(c:InviteClaim,p:InvitePreview){if(!c||!['accepted','pending','declined','not_requested'].includes(c.status)||!c.invitation||c.invitation.club!==p.club||c.invitation.scope!==p.scope||!validId(c.invitation.event_id))throw Error('Saved invitation status could not be verified.');const a=c.access;if(a&&(a.event_id!==c.invitation.event_id||a.game_id!==c.invitation.game_id||a.destination==='game'&&(!a.game_access||!validId(a.game_id))||a.destination==='club'&&!a.club_access||p.scope==='game'&&a.destination==='club'))throw Error('Invitation access scope could not be verified.');return c}
export function AcceptInvitation({token}:{token:string}){
 const [preview,setPreview]=useState<InvitePreview|null>(null),[person,setPerson]=useState<Person|null>(null),[claim,setClaim]=useState<InviteClaim|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[confirmed,setConfirmed]=useState(false);
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function read(){
  if(!validToken(token))throw Error('Invalid private invitation link.');
  const p=checkPreview(await inviteApi.preview(token));
  const me=await inviteApi.me().catch(e=>{if(e instanceof InvitationError&&e.status===401)return null;throw e});
  if(me&&!validId(me.id))throw Error('Account identity could not be verified.');
  if(active.current){setPreview(p);setPerson(me);setClaim(null)}
  const c=me?checkClaim(await inviteApi.claim(token),p):null;
  return {p,me,c};
 }
 useEffect(()=>{let live=true;setLoading(true);setError('');setConfirmed(false);void read().then(v=>{if(live){setPreview(v.p);setPerson(v.me);setClaim(v.c)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Invitation unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[token,retry]);
 async function accept(){
  if(!person||!preview||!confirmed||busy||lock.current||claim?.status!=='not_requested')return;
  lock.current=true;setBusy(true);setError('');
  try{const before=await read();if(before.me?.id!==person.id||before.p.state!=='active'||before.p.expires_at<=Date.now()/1000||before.p.scope!==preview.scope||before.c?.status!=='not_requested')throw Error('Invitation or account changed. Refresh before accepting.');
   if(!active.current)return;const result=await inviteApi.claim(token,true);if(!['pending','accepted'].includes(result.status))throw Error('The request was not acknowledged.');
   const saved=await read();if(saved.me?.id!==person.id||!saved.c||saved.c.status!==result.status)throw Error('Saved invitation status could not be verified.');
   if(active.current){setClaim(saved.c);setConfirmed(false)}
  }catch(e){if(active.current){setError((e instanceof Error?e.message:'Acceptance could not be verified.')+' Refresh before trying again.');setConfirmed(false)}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const a=claim?.status==='accepted'?claim.access:null;
 return <EntryFrame><div className="eyebrow">Private PKR access</div><h1>{preview?.club||'Your invitation'}</h1>{loading?<p role="status">Checking secure invitation…</p>:<>{preview&&<><p>{scopeText(preview.scope)}{preview.scheduled_at?' · '+inviteDate(preview.scheduled_at):''}</p><p className="muted">{preview.scope==='game'?'Access to this game and your own records only. No club membership is granted.':preview.scope==='both'?'Join the club and respond to the selected game.':'Join the private club.'}</p></>}{person&&<p>Signed in as <strong>{person.name}</strong>{person.email?' · '+person.email:''}</p>}
 {claim?.status==='accepted'?a?.destination==='game'&&validId(a.game_id)?<><strong>Invitation accepted</strong><a className="btn primary" href={'/invited-games/'+encodeURIComponent(a.game_id)}>Open game &amp; RSVP</a></>:a?.destination==='club'&&validId(a.event_id)?<><strong>Invitation accepted</strong><a className="btn primary" href={'/?room='+encodeURIComponent(a.event_id)}>Open my club</a></>:<p className="notice">Previously accepted, but current access is unavailable. Contact your host.</p>:claim?.status==='pending'?<><strong>Awaiting host approval</strong><p>Your request is saved to your account. Return here or check your invitation inbox.</p></>:claim?.status==='declined'?<p className="notice">The host declined this request. Ask for a new personal invitation.</p>:preview?.state==='active'&&preview.expires_at>Date.now()/1000&&!person?<><p>Restore your original account using a private transfer code, or use the approved phone recovery flow.</p><a className="btn primary" href={'/mobile-login?help=transfer&returnTo='+encodeURIComponent('/invitations/accept/'+token)}>Continue with approved sign-in</a>{preview.phone_claim_supported&&<a className="btn" href={staging+'/invitations/accept/'+encodeURIComponent(token)}>Recover original phone access</a>}</>:preview?.state==='active'&&claim?.status==='not_requested'&&person?<><label className="row"><span className="copy">I am using my intended original PKR account and understand the requested access.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm intended account" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label><button className="btn primary" disabled={busy||!confirmed||!!error} onClick={()=>void accept()}>{busy?'Verifying…':preview.approval_required?'Request approval':'Accept invitation'}</button></>:<p className="notice">This invitation is unavailable or closed. Ask the host for a fresh private link.</p>}
 {person&&validToken(token)&&<a className="btn" href={staging+'/invitations/accept/'+encodeURIComponent(token)}>Use the approved account-switch flow</a>}{error&&<p role="alert" className="notice">{error}</p>}<button className="btn" disabled={busy} onClick={()=>setRetry(n=>n+1)}>{claim?.status==='pending'?'Check approval now':'Refresh invitation'}</button></>}<a className="btn link" href="/">My PKR dashboard</a></EntryFrame>
}
export function GuestGame({id}:{id:string}){
 const [data,setData]=useState<GuestGameData|null>(null),[member,setMember]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;setLoading(true);setData(null);setMember('');setError('');void(async()=>{if(!validId(id))throw Error('Invalid game link.');const me=await inviteApi.me();if(!validId(me.id))throw Error('Account could not be verified.');const game=await inviteApi.game(id);if(game.game.id!==id||!validId(game.game.event_id)||!Array.isArray(game.transfers)||!Array.isArray(game.choices)||typeof game.club_access!=='boolean')throw Error('Game access could not be verified.');if(live){setMember(me.id);setData(game)}})().catch(e=>{if(live)setError(e instanceof Error?e.message:'Game access unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[id,retry]);
 const money=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)?fmt(n):'Not recorded';
 return <EntryFrame><div className="eyebrow">{data?.club_access?'Club game':'Private invited game'}</div><h1>{data?.game.club||'Your invited game'}</h1>{loading?<p role="status">Checking your game access…</p>:data?<><p>{inviteDate(data.game.scheduled_at)} · {data.game.status}</p>{data.game.location&&<p>{data.game.location}</p>}{data.game.notes&&<p className="muted">{data.game.notes}</p>}<p className="muted">Your own saved records only. Guest access does not create club membership.</p>{['scheduled','lobby'].includes(data.game.status)&&<Attendance key={id+':'+member+':'+retry} gameId={id} roomId={data.game.event_id} memberId={member} guestOnly={!data.club_access} existing={staging+'/invited-games/'+encodeURIComponent(id)} onSaved={()=>{}}/>}{data.game.status==='settled'&&data.result&&<section className="panel"><h2>My game record</h2><div className="kv"><div><span>Buy-ins</span><b>{money(data.result.buy_in_total)}</b></div><div><span>Cashout</span><b>{money(data.result.cashout)}</b></div><div><span>Net result</span><b>{money(data.result.net)}</b></div></div><p className="muted">Saved amounts are not proof of payment.</p>{data.transfers.filter(t=>['pay','receive'].includes(t.direction)&&Number.isSafeInteger(t.amount)&&t.amount>0).map(t=><div className="row" key={t.id}><span className="copy"><strong>{t.direction==='pay'?'Pay':'Receive'} {money(t.amount)}</strong><small>{t.status}</small></span></div>)}</section>}{data.club_access&&<a className="btn" href={'/?room='+encodeURIComponent(data.game.event_id)+'#Games'}>Open club games</a>}</>:<><p className="notice" role="alert">{error}</p><a className="btn primary" href={'/mobile-login?help=transfer&returnTo='+encodeURIComponent('/invited-games/'+id)}>Use approved sign-in</a></>}<button className="btn" onClick={()=>setRetry(n=>n+1)}>Refresh game</button><a className="btn link" href="/">My PKR dashboard</a></EntryFrame>
}
