'use client';

import {useState,type ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import GamesArchive from '@/components/GamesArchive';
import StartGameButton from '@/components/StartGameButton';
import type {Game} from '@/lib/api';
import {isLiveGame,isCurrentGame} from '@/lib/game-status';

type Props={
 navigation:ReactNode;onHostingTools?:()=>void;
 roomId:string;userId?:string;club:string;games:Game[];upcoming:Game[];unfinished:Game[];settled:Game[];
 isHost:boolean;isOwner:boolean;
 onSchedule:()=>void;onGame:(id:string)=>void;onOpenTable:(id:string)=>void;
 onWatch:(id:string)=>void;onRsvp:(id:string,choice?:'yes'|'maybe'|'no')=>void;
 onShare:(id:string)=>void;onRsvpSettings:(id:string)=>void;
 onQuickSeat:(id:string)=>void;onCancel:(id:string)=>void;onDelete:(id:string)=>void;
 onResults:()=>void;onCalendar:()=>void;onSharing:()=>void;
};

const date=(ts:number,options:Intl.DateTimeFormatOptions)=>new Date(ts*1000).toLocaleDateString('en-AU',{...options,timeZone:'Australia/Brisbane'});
const time=(ts:number)=>new Date(ts*1000).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'});
/** One composition, independent of the old casino ticket and hero classes.
 * Only presentation and existing role-checked callbacks are used. */
export default function PrivateClubGamesLobby(p:Props){
 const [view,setView]=useState<'current'|'history'>('current');
 const current=p.upcoming.filter(g=>isCurrentGame(g));
 const live=current.filter(g=>isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const scheduled=current.filter(g=>!isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const completed=p.settled.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const historyCount=new Set([...completed,...p.unfinished].map(g=>g.id)).size;
 function session(g:Game,active:boolean){
  const details=()=>p.onGame(g.id);
  const venue=g.location?.trim()||'Venue not specified';
  return <article className="pkr-ed-session" data-testid={'session-'+g.id} data-live={active?'true':'false'} key={g.id}>
    <div className="pkr-ed-date" aria-hidden="true"><strong>{date(g.scheduled_at,{day:'2-digit'})}</strong><span>{date(g.scheduled_at,{month:'short'})}</span></div>
    <div className="pkr-ed-session-info">
     <div className="pkr-ed-session-label">{active?<span className="pkr-ed-live"><i/>Live now</span>:<span>{date(g.scheduled_at,{weekday:'long'})} · {time(g.scheduled_at)}</span>}</div>
     <h3><button type="button" className="pkr-ed-text-link" onClick={details}>{venue}<PkrGlyph name="chevron-right" size={16}/></button></h3>
     <p>{active?date(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})+' · ':''}{typeof g.player_count==='number'?g.player_count+' players':'Player count unavailable'}{g.seats>0?' · '+g.seats+' seats':''}</p>
    </div>
    <div className="pkr-ed-session-actions">
     {active?<button type="button" className="pkr-ed-primary" onClick={()=>p.isHost?p.onOpenTable(g.id):g.live_token?p.onWatch(g.id):details()}>{p.isHost?'Open live table':g.live_token?'Watch live':'View live game'}<PkrGlyph name="chevron-right" size={17}/></button>:
      p.isHost?<StartGameButton key={g.id} gameId={g.id} status={g.status} canManage={p.isHost} className="pkr-ed-primary"/>:
      <button type="button" className="pkr-ed-primary" onClick={()=>p.onRsvp(g.id)}>My RSVP<PkrGlyph name="chevron-right" size={17}/></button>}
     <button type="button" className="pkr-ed-secondary" onClick={()=>p.onShare(g.id)}>{active?'Session details':p.isHost?'Manage RSVPs':'Invitations'}</button>
    </div>
    {!active&&<div className="pkr-ed-session-options">
     <div className="pkr-ed-rsvp" aria-label="Open RSVP response form">
      {(['yes','maybe','no'] as const).map((choice,i)=><button key={choice} type="button" className="pkr-ed-link" onClick={()=>p.onRsvp(g.id,choice)}>{['Going','Maybe','Out'][i]}</button>)}
     </div>
     {p.isHost&&<details className="pkr-ed-manage"><summary>Manage game <PkrGlyph name="chevron-right" size={15}/></summary>
      <div className="pkr-ed-manage-menu" aria-label="Host session controls">
       <button type="button" onClick={()=>p.onRsvpSettings(g.id)}>RSVP settings</button>
       <button type="button" onClick={()=>p.onQuickSeat(g.id)}>Quick seat</button>
       <button type="button" data-pkr-destructive="true" onClick={()=>p.onCancel(g.id)}>Cancel game</button>
       {p.isOwner&&<button type="button" data-pkr-destructive="true" onClick={()=>p.onDelete(g.id)}>Delete</button>}
      </div>
     </details>}
    </div>}
  </article>
 }
 return <section className="pkr-ed-games" data-testid="private-club-games" aria-label="PKR Games">
  <header className="pkr-ed-page-head">
   <div><p className="pkr-ed-breadcrumb">{p.club}</p><h1>Games</h1><p>{p.isHost?'Manage your sessions and attendance.':'Find your next session and respond to invitations.'}</p></div>
   <div className="pkr-ed-header-actions">
    {p.onHostingTools&&<nav aria-label="Host game shortcuts"><button type="button" className="pkr-ed-secondary" aria-controls="pkr-host-tools" onClick={p.onHostingTools}><PkrGlyph name="settings" size={18}/>Hosting tools</button></nav>}
    {p.isHost&&<button type="button" className="pkr-ed-primary" onClick={p.onSchedule}><PkrGlyph name="schedule" size={19}/>Schedule game</button>}
   </div>
  </header>
  <div className="pkr-ed-section-navigation">{p.navigation}</div>
  <div className="pkr-ed-view" role="group" aria-label="Session view">
   <button type="button" aria-pressed={view==='current'} onClick={()=>setView('current')}>Current <small>{current.length}</small></button>
   <button type="button" aria-pressed={view==='history'} onClick={()=>setView('history')}>History <small>{historyCount}</small></button>
  </div>
  {view==='current'?<>
   {live.length>0&&<section className="pkr-ed-group" aria-label="Live games"><div className="pkr-ed-group-heading"><h2>Live now</h2><span>{live.length} {live.length===1?'session':'sessions'}</span></div><div className="pkr-ed-session-list">{live.map(g=>session(g,true))}</div></section>}
   <section className="pkr-ed-group" aria-label="Upcoming games">
    <div className="pkr-ed-group-heading"><h2>Upcoming games</h2><span>{scheduled.length} scheduled</span></div>
    {scheduled.length?<div className="pkr-ed-session-list">{scheduled.map(g=>session(g,false))}</div>:<div className="pkr-ed-empty" role="status">
     <PkrGlyph name="schedule" size={24}/><div><h3>No upcoming games</h3><p>{p.isHost?'Schedule a game when you are ready.':'Your host has not scheduled another game yet.'}</p></div>
     {!p.isHost&&<button type="button" className="pkr-ed-secondary" onClick={p.onCalendar}>View calendar</button>}
    </div>}
   </section>
   {p.unfinished.length>0&&<div className="pkr-ed-review"><PkrGlyph name="history" size={21}/><div><strong>{p.unfinished.length} past {p.unfinished.length===1?'game needs':'games need'} review</strong><p>Saved records are preserved. These games are not counted as live.</p></div><button type="button" className="pkr-ed-secondary" onClick={()=>setView('history')}>Review history <PkrGlyph name="chevron-right" size={16}/></button></div>}
   <div className="pkr-ed-bottom-link"><button type="button" className="pkr-ed-link" onClick={()=>setView('history')}>View past games <PkrGlyph name="chevron-right" size={17}/></button></div>
  </>:<GamesArchive key={p.roomId+':history'} roomId={p.roomId} initialFilter="all" compact completed={completed} unfinished={p.unfinished} onGame={p.onGame} onResults={p.onResults} isHost={p.isHost}/>}
 </section>
}
