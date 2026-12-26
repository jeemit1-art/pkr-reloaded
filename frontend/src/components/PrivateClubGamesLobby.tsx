'use client';

import type {ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import GamesArchive from '@/components/GamesArchive';
import ClubhouseLiveFeature from '@/components/ClubhouseLiveFeature';
import StartGameButton from '@/components/StartGameButton';
import type {Game} from '@/lib/api';
import {isLiveGame,isCurrentGame} from '@/lib/game-status';

type Props={
 navigation:ReactNode;view:'current'|'history';onView:(view:'current'|'history')=>void;onHostingTools?:()=>void;
 roomId:string;userId?:string;club:string;games:Game[];upcoming:Game[];unfinished:Game[];settled:Game[];
 isHost:boolean;isOwner:boolean;
 onSchedule:()=>void;onGame:(id:string)=>void;onOpenTable:(id:string)=>void;
 onWatch:(id:string)=>void;onRsvp:(id:string,choice?:'yes'|'maybe'|'no')=>void;
 onShare:(id:string)=>void;onRsvpSettings:(id:string)=>void;
 onQuickSeat:(id:string)=>void;onCancel:(id:string)=>void;onDelete:(id:string)=>void;
 onResults:()=>void;onCalendar:()=>void;onSharing:()=>void;onShareClub?:()=>void;
};

const date=(ts:number,options:Intl.DateTimeFormatOptions)=>new Date(ts*1000).toLocaleDateString('en-AU',{...options,timeZone:'Australia/Brisbane'});
const time=(ts:number)=>new Date(ts*1000).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'});
/** One composition, independent of the old casino ticket and hero classes.
 * Only presentation and existing role-checked callbacks are used. */
export default function PrivateClubGamesLobby(p:Props){
 const {view,onView:setView}=p;
 const current=p.upcoming.filter(g=>isCurrentGame(g));
 const live=current.filter(g=>isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const scheduled=current.filter(g=>!isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const completed=p.settled.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const recent=[...new Map([...completed,...p.unfinished].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at).slice(0,3);
 const reviewIds=new Set(p.unfinished.map(g=>g.id));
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
     <button type="button" className="pkr-ed-secondary" onClick={()=>active?details():p.onShare(g.id)}>{active?'Session details':p.isHost?'Manage RSVPs':'Invitations'}</button>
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
 return <section className="pkr-ed-games pkr-ch-games" data-testid="private-club-games" aria-label="PKR Games">
  <header className="pkr-ed-page-head">
   <div><h1>Games</h1><p>{p.isHost?'Manage your table, attendance and game history.':'Find your next session and respond to invitations.'}</p></div>
   <div className="pkr-ed-header-actions">
    {p.isHost&&p.onShareClub&&<button type="button" className="pkr-ch-quiet pkr-ch-share-club" onClick={p.onShareClub}><PkrGlyph name="share" size={18}/>Share club</button>}
    {p.isHost&&<button type="button" className="pkr-ed-primary" onClick={p.onSchedule}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Schedule game</button>}
   </div>
  </header>
  <div className="pkr-ed-section-navigation">{p.navigation}</div>
  {view==='current'?<>
   <div className="pkr-ch-games-grid">
    <section className="pkr-ch-current" aria-label="Live games"><div className="pkr-ch-section-head"><h2>Current game</h2><span>{live.length} active {live.length===1?'session':'sessions'}</span></div>
     {live.length?live.map(game=><ClubhouseLiveFeature key={game.id} game={game} action={p.isHost?'Open live table':game.live_token?'Watch live':'View live game'} onAction={()=>p.isHost?p.onOpenTable(game.id):game.live_token?p.onWatch(game.id):p.onGame(game.id)} onDetails={()=>p.onGame(game.id)}/>):<div className="pkr-ch-no-live"><PkrGlyph name="table" size={28}/><h3>No live game</h3><p>{scheduled.length?'Start or join a scheduled game when it is ready.':'Live sessions appear here when a host starts a game.'}</p></div>}
    </section>
    <aside className="pkr-ch-side"><section className="pkr-ch-side-section" aria-label="Upcoming games"><div className="pkr-ch-section-head"><h2>Next game</h2><span>{scheduled.length} scheduled</span></div>
     {scheduled.length?<div className="pkr-ed-session-list">{scheduled.map(game=>session(game,false))}</div>:<div className="pkr-ed-empty pkr-ch-empty" role="status"><span className="pkr-ch-date-tile"><PkrGlyph name="schedule" size={23}/></span><div><h3>No upcoming games</h3><p>{p.isHost?'Choose a date for your next session and invite your players.':'Your host has not scheduled another game yet.'}</p><button type="button" className="pkr-ch-inline-link" onClick={p.onCalendar}>View calendar <PkrGlyph name="chevron-right" size={15}/></button></div></div>}
    </section>{p.unfinished.length>0&&<section className="pkr-ch-side-section" aria-label="Needs attention"><div className="pkr-ch-section-head"><h2>Needs attention</h2></div><div className="pkr-ch-attention"><PkrGlyph name="history" size={21}/><div><strong>{p.unfinished.length} unfinished {p.unfinished.length===1?'game':'games'}</strong><p>Review {p.unfinished.length===1?'the saved session from '+date(p.unfinished[0].scheduled_at,{day:'numeric',month:'long'}):'saved sessions'}. Existing records are preserved.</p><button type="button" className="pkr-ch-inline-link" onClick={()=>setView('history')}>Review history <PkrGlyph name="chevron-right" size={15}/></button></div></div></section>}</aside>
   </div>
   <section className="pkr-ch-recent" aria-label="Recent games"><div className="pkr-ch-section-head"><h2>Recent games</h2><button type="button" className="pkr-ch-inline-link" onClick={()=>setView('history')}>View game history <PkrGlyph name="chevron-right" size={15}/></button></div><div className="pkr-ch-history-list">
    {recent.map(game=><button type="button" className="pkr-ch-history-row" key={game.id} onClick={()=>p.onGame(game.id)}><span className="pkr-ch-date-col"><strong>{date(game.scheduled_at,{day:'2-digit'})}</strong><small>{date(game.scheduled_at,{month:'short'})}</small></span><span><strong className="pkr-ch-history-title">{date(game.scheduled_at,{weekday:'long',day:'numeric',month:'long'})}</strong><small className="pkr-ch-history-detail">{game.location?.trim()||'Venue not recorded'}</small></span><span className="pkr-ch-history-players">{typeof game.player_count==='number'?game.player_count+' players':'Count unavailable'}</span><span className={'pkr-ch-state'+(reviewIds.has(game.id)?' review':'')}><i/>{reviewIds.has(game.id)?'Needs review':'Settled'}</span><PkrGlyph name="chevron-right" size={17}/></button>)}
    {!recent.length&&<p className="pkr-ch-no-history">Saved games will appear here.</p>}</div></section>
  </>:<GamesArchive key={p.roomId+':history'} roomId={p.roomId} initialFilter="all" compact completed={completed} unfinished={p.unfinished} onGame={p.onGame} onResults={p.onResults} isHost={p.isHost}/>}
 </section>
}
