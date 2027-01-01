'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useParams} from 'next/navigation';
import {inviteApi,inviteDate,displayMoney,type GuestGameData} from '@/lib/invitation-api';
import {PkrEntryBrand} from '@/components/SavedRoleSurface';
import {getToken,subscribeAuthSession} from '@/lib/api';
import {verifyInvitedGame,saveInvitedAction,type InvitedGameAction} from '@/lib/invited-game-readback';
export default function InvitedGame(){const {id}=useParams<{id:string}>();return <InvitedGameScreen key={id} id={id}/>}
function InvitedGameScreen({id}:{id:string}){
 const [data,setData]=useState<GuestGameData|null>(null),[choice,setChoice]=useState(''),[seat,setSeat]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const dirty=useRef(false),lock=useRef(false),alive=useRef(false),sequence=useRef(0),session=useRef<string|null>(null);
 const adopt=useCallback((v:GuestGameData)=>{setData(v);if(!dirty.current){setChoice(v.mine?.arrival_option||'');setSeat(v.mine?.seat_number??null)}else setSeat(n=>n!==null&&v.occupied.includes(n)?null:n)},[]);
 const refresh=useCallback(async()=>{
  if(lock.current)return;const seq=++sequence.current,token=getToken();
  try{const v=verifyInvitedGame(await inviteApi.game(id),id);if(!alive.current||seq!==sequence.current||getToken()!==token)return;adopt(v)}
  catch(e){if(alive.current&&seq===sequence.current){setData(null);setNotice('');setError(e instanceof Error?e.message:'Game access unavailable.')}}
 },[id,adopt]);
 useEffect(()=>{
  alive.current=true;session.current=getToken();dirty.current=false;setError('');void refresh();
  const auth=subscribeAuthSession(()=>{const current=getToken();if(current===session.current)return;session.current=current;sequence.current++;dirty.current=false;setData(null);setChoice('');setSeat(null);setNotice('');setError('');if(!lock.current)void refresh()},false);
  const t=setInterval(()=>{if(document.visibilityState==='visible'&&!lock.current)void refresh()},12000);
  return()=>{alive.current=false;sequence.current++;auth();clearInterval(t)}
 },[refresh]);
 async function act(action:InvitedGameAction,message:string){
  if(lock.current||!data)return;const token=getToken(),room=data.game.event_id;
  const active=()=>alive.current&&getToken()===token;
  lock.current=true;sequence.current++;setBusy(true);setError('');setNotice('');
  try{
   const saved=await saveInvitedAction(async()=>verifyInvitedGame(await inviteApi.game(id),id,room),request=>request.kind==='rsvp'?inviteApi.respond(id,request.choice,request.seat):inviteApi.waitlist(id,request.action),action,active,()=>Date.now()/1000);
   if(active()){dirty.current=false;adopt(saved);setNotice(message)}
  }catch(e){if(active()){
   setError(e instanceof Error?e.message:'Update not confirmed.');
   try{const latest=verifyInvitedGame(await inviteApi.game(id),id,room);if(active())adopt(latest)}catch{if(active())setData(null)}
  }}finally{lock.current=false;if(alive.current){setBusy(false);if(!active())void refresh()}}
 }
 const deadlineClosed=!!data?.planning?.deadline_closed||!!data?.planning?.deadline_at&&data.planning.deadline_at<=Date.now()/1000;
 const open=data&&['scheduled','lobby'].includes(data.game.status)&&!deadlineClosed;
 return <main className="invitation-public-frame"><div className="pkr-invitation-v1"><div className="inv-public"><PkrEntryBrand label="YOUR INVITED GAME"/><section className="inv-panel pkr-invited-game-workspace" data-testid="invited-game" aria-busy={busy}>
 {!data?<><h1>Game invitation</h1><p role={error?'alert':'status'}>{error||'Checking game access…'}</p><button className="btn btn-outline" disabled={busy} onClick={()=>{setError('');void refresh()}}>Retry</button><a href="/dashboard">Sign in or return to my dashboard</a></>:<>
 <span className="inv-kicker">{data.club_access?'Club game':'Private one-game access'}</span><h1>{data.game.club}</h1><p>{inviteDate(data.game.scheduled_at)}</p>{data.game.location&&<p>{data.game.location}</p>}{data.game.notes&&<p className="inv-caption">{data.game.notes}</p>}<p className="inv-caption">{data.game.status} · {data.available} places currently available · Your own records only.</p>
 {data.planning?.deadline_at&&<p>RSVP deadline: {inviteDate(data.planning.deadline_at)} (Brisbane)</p>}{deadlineClosed&&['scheduled','lobby'].includes(data.game.status)&&<p role="status">The RSVP deadline has passed. Contact the host.</p>}{deadlineClosed&&['waiting','offered'].includes(data.waitlist?.status||'')&&<button className="btn btn-ghost" disabled={busy} onClick={()=>void act({kind:'waitlist',action:'withdraw'},'Waiting-list entry withdrawn.')}>Leave waitlist</button>}
 {open&&<><h2>Your RSVP</h2><div className="inv-grid two">{data.choices.map(c=><button className="inv-choice" key={c.value} aria-pressed={choice===c.value} disabled={busy} onClick={()=>{dirty.current=true;setChoice(c.value);if(c.status!=='yes')setSeat(null)}}>{c.label}</button>)}</div>{data.choices.find(c=>c.value===choice)?.status==='yes'&&<><h3>Choose seat (optional)</h3><div className="inv-seats">{Array.from({length:data.game.seats||0},(_,i)=>i+1).map(n=><button className="inv-choice" key={n} aria-pressed={seat===n} disabled={busy||data.occupied.includes(n)} onClick={()=>{dirty.current=true;setSeat(n)}}>{n}</button>)}</div><button className="btn btn-ghost" disabled={busy} onClick={()=>{dirty.current=true;setSeat(null)}}>No seat preference</button></>}<button className="btn btn-primary" disabled={busy||!choice} onClick={()=>void act({kind:'rsvp',choice,seat},'Your RSVP is saved to your PKR account.')}>Save RSVP</button>{(data.available===0||data.waitlist)&&<div className="inv-panel"><h3>Waitlist</h3><p>{data.waitlist?.status||'Game is full'}{data.waitlist?.expires_at?' · offer expires '+inviteDate(data.waitlist.expires_at):''}</p><p className="inv-caption">Availability offers are not held seats. Confirm your RSVP promptly.</p><button className="btn btn-outline" disabled={busy} onClick={()=>void act({kind:'waitlist',action:['waiting','offered'].includes(data.waitlist?.status||'')?'withdraw':'join'},'Waitlist updated.')}>{['waiting','offered'].includes(data.waitlist?.status||'')?'Leave waitlist':'Join waitlist'}</button></div>}</>}
 {data.mine&&<p className="inv-caption">Saved response: {data.mine.arrival_option} {data.mine.seat_number?'· seat '+data.mine.seat_number:''}</p>}
 {data.result&&<div className="inv-panel"><h2>My game record</h2><p>Buy-ins: {displayMoney(data.result.buy_in_total)}</p><p>Cashout: {displayMoney(data.result.cashout)}</p><p>Net: {displayMoney(data.result.net)}</p>{data.transfers.map(t=><p key={t.id}>{t.direction==='pay'?'Pay':'Receive'} {displayMoney(t.amount)} · {t.status}</p>)}<p className="inv-caption">Recorded amounts are not proof of payment. Contact your host about settlement.</p></div>}
 {busy&&<p role="status">Checking your saved game response…</p>}{error&&<p role="alert" className="inv-alert">{error}</p>}{notice&&<p role="status">{notice}</p>}<button className="btn btn-outline" disabled={busy} onClick={()=>{setError('');setNotice('');void refresh()}}>Refresh game</button>{data.club_access&&<a className="btn btn-outline" href={'/games/'+encodeURIComponent(id)}>Open full club game</a>}<a href="/dashboard">My PKR dashboard</a></>}
 </section></div></div></main>
}
