'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,type Game,type GameDetail} from '@/lib/api';
import {focusGame,hostReviewGames,recap} from '@/lib/smart-host';
import {isLiveGame,isUnfinishedGame} from '@/lib/game-status';
import PkrGlyph from '@/components/PkrGlyph';
import RecordMetric from '@/components/RecordMetric';
import HostActionCentre from '@/components/HostActionCentre';
import {useDeviceRecord} from '@/components/useDeviceRecord';
import CloudPlanningSync from '@/components/CloudPlanningSync';

const empty={shared:false,attendance:false,physical:false};
function parseChecks(v:unknown){const s=v as typeof empty;if(!s||typeof s.shared!=='boolean'||typeof s.attendance!=='boolean'||typeof s.physical!=='boolean')throw Error('Invalid checklist');return {shared:s.shared,attendance:s.attendance,physical:s.physical}}
const date=(s:number)=>new Date(s*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
export default function GameNightAssistant({roomId,userId,games,onSchedule,actionRequest=0}:{roomId:string;userId:string;games:Game[];onSchedule:()=>void;actionRequest?:number}){
 const router=useRouter(),game=focusGame(games.filter(g=>g.event_id===roomId));
 const reviewGames=hostReviewGames(games,roomId,game?.id);
 const [snapshot,setSnapshot]=useState<{id:string;data:GameDetail|null;error:string;loading:boolean}>({id:'',data:null,error:'',loading:false});
 const [revision,setRevision]=useState(0);
 const [expanded,setExpanded]=useState(false);
 const checks=useDeviceRecord(userId,roomId,'readiness:'+(game?.id||'none'),empty,parseChecks);
 useEffect(()=>{
  if(!game?.id)return;
  let active=true,sequence=0;
  const load=()=>{
   const request=++sequence;
   setSnapshot({id:game.id,data:null,error:'',loading:true});
   api.games.get(game.id).then(g=>{
    if(!active||request!==sequence)return;
    if(g.id!==game.id||g.event_id!==roomId||!Array.isArray(g.players)||!Array.isArray(g.rsvps))throw Error('Unexpected game record');
    setSnapshot({id:game.id,data:g,error:'',loading:false});
   }).catch(()=>{if(active&&request===sequence)setSnapshot({id:game.id,data:null,error:'Could not verify the saved game. Refresh before continuing.',loading:false})});
  };
  load();
  const focus=()=>{if(document.visibilityState==='visible')load()};
  window.addEventListener('focus',focus);
  return()=>{active=false;window.removeEventListener('focus',focus)};
 },[game?.id,game?.status,roomId,revision]);
 const detail=snapshot.id===game?.id?snapshot.data:null;
 const current=detail||game,live=!!current&&isLiveGame(current),unfinished=!!current&&isUnfinishedGame(current);
 const closed=current?.status==='settled',post=closed||current?.status==='completed'||unfinished;
 const pending=detail?recap(detail):null;
 const confirmed=detail?.rsvps.filter(r=>r.status==='yes').length;
 const seated=detail?.players.filter(p=>typeof p.seat_number==='number'&&Number.isInteger(p.seat_number)&&p.seat_number>0).length;
 const tentative=detail?.rsvps.filter(r=>r.status==='maybe').length;
 const gamePath=current?'/games/'+encodeURIComponent(current.id):'';
 const sharing='/events/'+encodeURIComponent(roomId)+'?tab=night'+(current?'&game='+encodeURIComponent(current.id):'');
 const count=1+Number(checks.data.shared)+Number(checks.data.attendance)+Number(checks.data.physical);
 const status=live?'Live game':post?'Review saved records':current?'Before the game':'No game scheduled';
 const button=(name:string,to:string)=><button type="button" className="pkr-smart-button" onClick={()=>router.push(to)}>{name}<PkrGlyph name="chevron-right" size={16}/></button>;
 return <section className="pkr-smart pkr-smart-assistant" data-testid="game-night-assistant" id="pkr-host-assistant" tabIndex={-1} style={{scrollMarginTop:88}} aria-label="Game Night Assistant">
  <header className="pkr-smart-heading"><div><span className="pkr-smart-kicker">SMART HOST</span><h2>Game Night Assistant</h2><p>{status}{current?' · '+date(current.scheduled_at):''}</p></div>
   {current&&<button type="button" className="pkr-smart-button" onClick={()=>setRevision(v=>v+1)} disabled={snapshot.loading}>Refresh records</button>}</header>
  <HostActionCentre key={roomId+':'+userId} roomId={roomId} games={games} openRequest={actionRequest}/>
  {!current?<><p>Start with a date and game setup. Invitations and seat planning follow when a session is saved.</p><div className="pkr-smart-actions"><button type="button" className="pkr-smart-primary" onClick={onSchedule}>Schedule a game</button>{button('Hosting tools','/events/'+encodeURIComponent(roomId)+'?tab=games#pkr-host-tools')}</div></>:
  <>{snapshot.id===current.id&&snapshot.error&&<p role="alert">{snapshot.error}</p>}
   {!live&&!post&&<>
    <div className="pkr-smart-progress"><div><strong>{count} of 4</strong><span>Preparation checks</span></div><progress aria-label="Preparation checks" max={4} value={count}/></div>
    {detail&&<div className="pkr-smart-stat-row" aria-label="Saved RSVP and seating records"><div><span>Confirmed RSVPs</span><strong>{confirmed}</strong></div><div><span>Tentative RSVPs</span><strong>{tentative}</strong></div><div><span>Assigned game seats</span><strong>{seated}</strong></div></div>}
    {detail&&!!tentative&&<p>Follow up tentative replies in RSVPs &amp; seats before starting.</p>}
    <div className="pkr-smart-actions">{button('Review invitations',sharing)}{button('RSVPs & seats',gamePath+'/rsvp')}{button('Game details',gamePath)}</div>
    <button type="button" className="pkr-smart-link" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide':'Show'} preparation checklist</button>
    {expanded&&<div className="pkr-smart-checklist">
      <div><PkrGlyph name="check"/><span><strong>Game scheduled</strong><small>{current.location||'Venue not recorded'} · {current.seats} seats</small></span></div>
      {([['shared','Invitations shared','You confirm the invitation has been sent.'],['attendance','Attendance reviewed',detail?confirmed+' confirmed RSVPs · '+seated+' assigned game seats':'Review the saved RSVP and seating records.'],['physical','Table and chips ready','Check your physical chip inventory and table before starting.']] as const).map(([key,label,sub])=><label key={key}><input type="checkbox" checked={checks.data[key]} disabled={!checks.ready} onChange={e=>checks.save({...checks.data,[key]:e.target.checked})}/><span><strong>{label}</strong><small>{sub}</small></span></label>)}
      <p className="pkr-smart-muted">Manual checks are private to this account and club. They do not mark invitations as delivered or reserve seats.</p>{checks.error&&<p role="alert">{checks.error}</p>}
    </div>}
    {expanded&&current&&<CloudPlanningSync key={roomId+':'+userId+':'+current.id} roomId={roomId} kind={'readiness:'+current.id} ready={checks.ready} data={checks.data} validate={parseChecks} saveLocal={checks.save} summary={v=>[v.shared?'Invitations shared':'Invitations not checked',v.attendance?'Attendance reviewed':'Attendance not checked',v.physical?'Table ready':'Table not checked'].join(' · ')}/>}
   </>}
   {live&&<><div className="pkr-smart-stat-row">
    <RecordMetric bare request={{kind:'players',title:'Players bought in',gameId:current.id,filter:'bought-in'}}><span>Players bought in</span><strong>{pending?.players??'—'}</strong></RecordMetric>
    <RecordMetric bare request={{kind:'players',title:'Players cashed out',gameId:current.id,filter:'cashed-out'}}><span>Cashed out</span><strong>{pending?.cashouts??'—'}</strong></RecordMetric>
   </div><div className="pkr-smart-actions">{button('Open live table',gamePath+'/play')}{button('Player requests & sharing',sharing)}{button('Game records',gamePath)}</div><p className="pkr-smart-muted">Review the live table’s bank and pending synchronisation before saving results.</p></>}
   {post&&<><p>{closed?'This session is settled. Review its saved recap and payment instructions.':'This session requires review. PKR has not assumed it is complete or settled.'}</p>
    <div className="pkr-smart-actions">{button(closed?'View recap':'Review unfinished game',gamePath)}{button('Payment records','/payments?room='+encodeURIComponent(roomId)+'&paymentsScope=club')}<button type="button" className="pkr-smart-button" onClick={onSchedule}>Schedule next game</button></div></>}
  </>}
  {reviewGames.length>0&&<div className="pkr-smart-review" aria-label="Other sessions requiring review">
   <h3>Other sessions requiring review ({reviewGames.length})</h3>
   <p>These loaded sessions are past due or completed but not settled. Review each saved record; no result or payment is changed here.</p>
   <div className="pkr-smart-records">{reviewGames.slice(0,3).map(g=><div key={g.id}><span><strong>{date(g.scheduled_at)}</strong><small>{g.location||'Venue not recorded'} · {g.status==='completed'?'Completed, not settled':g.status==='active'?'Unfinished':'Past due'}</small></span>{button('Review session','/games/'+encodeURIComponent(g.id))}</div>)}</div>
   {reviewGames.length>3&&button('Open Games history','/events/'+encodeURIComponent(roomId)+'?tab=games')}
  </div>}
 </section>
}
