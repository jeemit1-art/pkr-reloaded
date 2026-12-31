'use client';
import {useEffect,useId,useState} from 'react';
import {inviteApi,invitationToken,inviteDate,absoluteInviteDate,scopeText,type GuestGameUpdate,type Inbox} from '@/lib/invitation-api';
import {pendingAction} from '@/lib/invitation-lifecycle';
import {guestUpdateLabel} from '@/lib/invitation-identity';
import {subscribeClubRefresh} from '@/lib/club-refresh';
export default function InvitationInbox({accountId,compact=false}:{accountId:string;compact?:boolean}){
 const [enabled,setEnabled]=useState(false),[games,setGames]=useState<GuestGameUpdate[]>([]),[items,setItems]=useState<Inbox['items']>([]),[input,setInput]=useState(''),[error,setError]=useState(''),[expanded,setExpanded]=useState(false);
 const bodyId=useId();
 useEffect(()=>{let active=true,sequence=0;setEnabled(false);setGames([]);setItems([]);setExpanded(false);setInput('');setError('');const refresh=async()=>{const ticket=++sequence,valid=()=>active&&ticket===sequence;try{const capability=await inviteApi.capabilities();if(capability.enabled!==true)throw Error('Invitations unavailable');const [g,i]=await Promise.all([inviteApi.myGames(),inviteApi.inbox()]);if(g.viewer_id!==accountId||i.viewer_id!==undefined&&i.viewer_id!==accountId)throw Error('Invitation account changed.');if(valid()){setEnabled(true);setGames(g.games);setItems(i.items)}}catch{if(valid()){setEnabled(false);setGames([]);setItems([])}}};void refresh();const off=subscribeClubRefresh(()=>void refresh(),15000);return()=>{active=false;sequence++;off()}},[accountId]);
 useEffect(()=>{if(!enabled)return;const reveal=()=>{if(window.location.hash==='#my-invitations'){setExpanded(true);requestAnimationFrame(()=>document.getElementById('my-invitations')?.scrollIntoView({block:'start'}))}};reveal();window.addEventListener('hashchange',reveal);return()=>window.removeEventListener('hashchange',reveal)},[enabled]);
 if(!enabled)return null;
 const received=items.filter(i=>i.status==='not_requested'&&i.link_state==='active'&&!i.revoked_at&&i.expires_at>Date.now()/1000);
 const pending=items.filter(i=>i.status==='pending'&&(i.link_state?i.link_state==='active':!i.revoked_at&&i.expires_at>Date.now()/1000));
 const accepted=items.filter(i=>i.status==='accepted'&&i.scope!=='game');
 const open=!compact||expanded;
 return <section className="pkr-invitation-v1" data-pkr-inbox="true" style={{margin:'14px 0'}} aria-label="My invitations and guest games"><div className="inv-panel">
 {compact?<button type="button" className="inv-inbox-toggle" data-testid="home-invitation-toggle" aria-label="My invitations" aria-expanded={open} aria-controls={bodyId} onClick={()=>setExpanded(v=>!v)}><span><strong>My invitations</strong><small>{received.length||pending.length||games.length?received.length+' received · '+pending.length+' awaiting approval · '+games.length+' guest games':'Open or manage an invitation'}</small></span><span aria-hidden="true">{open?'⌃':'⌄'}</span></button>:<h2>My invitations</h2>}
 <div className="inv-inbox-body" id={bodyId} hidden={!open}>
 <div className="inv-actions"><input aria-label="Paste invitation link" placeholder="Paste your invitation link" value={input} onChange={e=>{setInput(e.target.value);setError('')}}/><button type="button" className="btn btn-outline" onClick={()=>{const t=invitationToken(input);if(t)window.location.assign('/invitations/accept/'+t);else setError('Use a valid PKR invitation link.')}}>Open invitation</button></div>
 {error&&<p role="alert">{error}</p>}{received.map(i=><p key={i.id} className="inv-caption">{i.club} · {scopeText(i.scope)} · Invitation received — open the original private link</p>)}{items.filter(i=>i.status==='pending').map(i=><p key={i.id} className="inv-caption">{i.club} · {scopeText(i.scope)} · {pendingAction(i.link_state||(i.revoked_at||i.expires_at<=Date.now()/1000?'closed':'active'))}</p>)}
 {accepted.map(i=><a className="btn btn-outline" key={i.id} href={i.game_id?'/invited-games/'+encodeURIComponent(i.game_id):'/dashboard?room='+encodeURIComponent(i.event_id)}>{i.club} · {i.game_id?'Open invited game':'Open club'}</a>)}{games.map(g=><div className="inv-panel" key={g.id}><strong>{g.club} · {inviteDate(g.scheduled_at)}</strong><p className="inv-caption">{g.location||'Venue not recorded'} · {guestUpdateLabel(g)}</p><p className="inv-caption">{g.waitlist_status==='offered'?'Offer expires '+absoluteInviteDate(g.waitlist_expires_at)+' · ':''}Checked {absoluteInviteDate(g.checked_at)} · private game update, not push delivery.</p><a className="btn btn-outline" href={'/invited-games/'+encodeURIComponent(g.id)}>Open invited game</a></div>)}
 <p className="inv-caption">A guest game does not grant club access. Return on any signed-in device.</p></div></div></section>
}
