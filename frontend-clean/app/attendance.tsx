'use client';
import {useEffect,useRef,useState} from 'react';
import {inviteApi,inviteDate,type GuestGameData} from '@domain/invitation-api';
import {api,type RsvpBoardData} from '@domain/api';
import {verifyAccess} from './verified-actions';
import {matchesInvitedAction,type InvitedGameAction} from '@domain/invited-game-readback';
function validate(v:GuestGameData,id:string,room:string,guestOnly:boolean){if(v.game?.id!==id||v.game.event_id!==room||v.club_access!==!guestOnly||!Array.isArray(v.choices)||!Array.isArray(v.occupied)||!Number.isSafeInteger(v.game.seats)||v.game.seats!<2||v.game.seats!>15||!Number.isSafeInteger(v.available)||v.available<0||v.choices.some(c=>!c.value||!['yes','no','maybe'].includes(c.status))||new Set(v.choices.map(c=>c.value)).size!==v.choices.length)throw Error('Attendance records could not be verified.');return v}
const open=(v:GuestGameData)=>['scheduled','lobby'].includes(v.game.status)&&!!v.planning&&!v.planning.deadline_closed&&(!v.planning.deadline_at||v.planning.deadline_at>Date.now()/1000);
const savedResponse=(v:GuestGameData)=>JSON.stringify(v.mine?{id:v.mine.id,status:v.mine.status,arrival_option:v.mine.arrival_option,seat_number:v.mine.seat_number}:null);
export function Attendance({gameId,roomId,memberId,existing,onSaved,guestOnly=false}:{gameId:string;roomId:string;memberId:string;existing:string;guestOnly?:boolean;onSaved:(b:RsvpBoardData)=>void}){
 const [data,setData]=useState<GuestGameData|null>(null),[choice,setChoice]=useState(''),[seat,setSeat]=useState<number|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[ready,setReady]=useState(false);
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function read(){if(guestOnly){if((await inviteApi.me()).id!==memberId)throw Error('Account changed.')}else await verifyAccess(roomId,memberId);if(!(await inviteApi.capabilities()).enabled)throw Error('Account RSVP is not enabled.');const value=validate(await inviteApi.game(gameId),gameId,roomId,guestOnly);if(guestOnly){if((await inviteApi.me()).id!==memberId)throw Error('Account changed.')}else await verifyAccess(roomId,memberId);return value}
 function adopt(v:GuestGameData){setData(v);setChoice(v.mine?.arrival_option||'');setSeat(v.mine?.seat_number??null);setReady(true)}
 useEffect(()=>{let live=true;setLoading(true);setReady(false);setData(null);setError('');void read().then(v=>{if(live)adopt(v)}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Saved attendance unavailable.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[gameId,roomId,memberId,retry]);
 const response=data?.choices.find(c=>c.value===choice),canRespond=!!data&&open(data),waiting=['waiting','offered'].includes(data?.waitlist?.status||'');
 async function submit(action:'rsvp'|'join'|'withdraw'){
  if(!data||!ready||lock.current||action==='rsvp'&&(!canRespond||!response)||action==='join'&&(!canRespond||data.available!==0)||action==='withdraw'&&!waiting)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{const before=await read();
   if(savedResponse(before)!==savedResponse(data)||before.game.scheduled_at!==data.game.scheduled_at||before.game.status!==data.game.status)throw Error('Saved attendance changed. Refresh before editing.');
   if(action!=='withdraw'&&!open(before))throw Error('The RSVP deadline has passed.');
   const selected=before.choices.find(c=>c.value===choice),requestedSeat=selected?.status==='yes'?seat:null;
   if(action==='rsvp'&&(!selected||selected.status!==response?.status||requestedSeat!==null&&(!Number.isInteger(requestedSeat)||requestedSeat<1||requestedSeat>before.game.seats!||before.occupied.includes(requestedSeat))))throw Error('The response or seat is no longer available.');
   if(action==='join'&&before.available!==0||action==='withdraw'&&!['waiting','offered'].includes(before.waitlist?.status||''))throw Error('Waitlist availability changed.');
   if(!active.current)return;
   const requested:InvitedGameAction=action==='rsvp'?{kind:'rsvp',choice,seat:requestedSeat}:{kind:'waitlist',action};
   if(!matchesInvitedAction(before,requested)){try{if(action==='rsvp')await inviteApi.respond(gameId,choice,requestedSeat);else await inviteApi.waitlist(gameId,action)}catch{/* An interrupted response is not proof that the write failed. */}}
   if(!active.current)return;
   const after=await read();
   if(!matchesInvitedAction(after,requested))throw Error('Saved attendance could not be verified.');
   if(active.current){adopt(after);setNotice(action==='rsvp'?'RSVP saved and verified on your account.':action==='join'?'Waitlist entry verified. A seat is not reserved.':'Waitlist withdrawal verified.');if(!guestOnly)void api.games.rsvpBoard(gameId).then(b=>{if(active.current&&b.game.id===gameId&&b.event.id===roomId&&Array.isArray(b.guests)&&Array.isArray(b.players))onSaved(b)}).catch(()=>{})}
  }catch(e){if(active.current){setReady(false);setError((e instanceof Error?e.message:'Attendance update not verified.')+' Refresh saved attendance before retrying.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <section className="panel"><header className="section-head"><div><h2>Your RSVP</h2><p>Respond using your signed-in PKR account.</p></div><button className="btn link" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Refresh attendance</button></header>{loading?<p role="status">Checking saved attendance…</p>:data?<>{data.mine&&<p className="muted">Saved response: {data.mine.arrival_option}{data.mine.seat_number?' · seat '+data.mine.seat_number:''}</p>}{data.planning?.deadline_at&&<p className="muted">RSVP deadline: {inviteDate(data.planning.deadline_at)}</p>}{canRespond?<><div className="two-col" role="group" aria-label="RSVP choices">{data.choices.map(c=><button className="setting-choice" key={c.value} aria-pressed={choice===c.value} disabled={busy||!ready} onClick={()=>{setChoice(c.value);if(c.status!=='yes')setSeat(null);setNotice('')}}>{c.label}</button>)}</div>{response?.status==='yes'&&<><h3>Choose seat (optional)</h3><div className="actions" role="group" aria-label="Available seats">{Array.from({length:data.game.seats!},(_,i)=>i+1).map(n=><button key={n} className={'btn'+(seat===n?' primary':'')} aria-label={'Seat '+n} aria-pressed={seat===n} disabled={!ready||busy||data.occupied.includes(n)} onClick={()=>setSeat(n)}>{n}</button>)}</div><button className="btn link" disabled={busy||!ready} onClick={()=>setSeat(null)}>No seat preference</button></>}<div className="form-actions"><button className="btn primary" disabled={!ready||busy||!choice} onClick={()=>void submit('rsvp')}>Save RSVP</button></div></>:<p className="notice">Attendance is closed or the saved deadline is unavailable.</p>}{(waiting||canRespond&&data.available===0)&&<div className="panel"><h3>Waitlist</h3><p>{data.waitlist?.status||'Game is full'}</p><small>Availability offers are not held seats.</small><div className="actions"><button className="btn" disabled={!ready||busy} onClick={()=>void submit(waiting?'withdraw':'join')}>{waiting?'Leave waitlist':'Join waitlist'}</button></div></div>}</>:<a className="btn" href={existing}>Open existing RSVP board</a>}{notice&&<p className="notice" role="status">{notice}</p>}{error&&<p className="notice" role="alert">{error}</p>}</section>
}
