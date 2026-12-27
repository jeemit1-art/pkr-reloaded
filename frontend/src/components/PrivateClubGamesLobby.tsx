'use client';

import type {ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import TableArtwork from '@/components/TableArtwork';
import GamesArchive from '@/components/GamesArchive';
import styles from './ProductWorkspace.module.css';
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

const date=(ts:number,opts:Intl.DateTimeFormatOptions)=>new Date(ts*1000).toLocaleDateString('en-AU',{...opts,timeZone:'Australia/Brisbane'});
const time=(ts:number)=>new Date(ts*1000).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'});
/** Approved V5 Sessions composition. All actions retain their existing controllers.
 * Advanced scheduled controls remain explicitly accessible; the history workspace
 * continues to own the existing search, filters, pagination and record dialogs. */
export default function PrivateClubGamesLobby(p:Props){
 const current=p.upcoming.filter(isCurrentGame);
 const live=current.filter(isLiveGame).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const scheduled=current.filter(g=>!isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const completed=p.settled.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const reviewIds=new Set(p.unfinished.map(g=>g.id));
 const recent=[...new Map([...completed,...p.unfinished].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at).slice(0,2);
 const featured=live[0]||scheduled[0];
 const btn=(label:string,run:()=>void,kind='' ,icon?:'schedule'|'chevron-right'|'cards'|'share')=><button type="button" className={'btn '+kind} data-pkr-workspace-action={kind==='primary'?'primary':kind==='link'?'quiet':'secondary'} onClick={run}>{icon&&<PkrGlyph name={icon} size={17}/>} {label}</button>;
 const tools=(g:Game,featured=false)=><div className="game-tools">
  {!featured&&(p.isHost?<StartGameButton gameId={g.id} status={g.status} canManage={p.isHost} className="btn primary"/>:btn('My RSVP',()=>p.onRsvp(g.id),'primary'))}
  {btn(p.isHost?'Manage RSVPs':'Invitations',()=>p.onShare(g.id))}
  {(['yes','maybe','no'] as const).map((choice,i)=><button type="button" key={choice} className="btn link" onClick={()=>p.onRsvp(g.id,choice)}>{['Going','Maybe','Out'][i]}</button>)}
  {p.isHost&&<details data-pkr-manage-game="true"><summary>Manage game <PkrGlyph name="chevron-right" size={15}/></summary><div className="menu" aria-label="Host session controls">
   {btn('RSVP settings',()=>p.onRsvpSettings(g.id))}{btn('Quick seat',()=>p.onQuickSeat(g.id))}
   <button type="button" className="btn" data-pkr-destructive="true" onClick={()=>p.onCancel(g.id)}>Cancel game</button>
   {p.isOwner&&<button type="button" className="btn" data-pkr-destructive="true" onClick={()=>p.onDelete(g.id)}>Delete</button>}
  </div></details>}
 </div>;
 function row(g:Game,history=false){
  const active=isLiveGame(g);
  return <article key={g.id} className="v5-session-row" data-testid={'session-'+g.id} data-pkr-session="true" data-live={active?'true':'false'}>
   <button type="button" className="row record-row game-record" onClick={()=>p.onGame(g.id)}><span className="date"><strong>{date(g.scheduled_at,{day:'2-digit'})}</strong><small>{date(g.scheduled_at,{month:'short'})}</small></span><span className="row-copy"><strong>{g.location?.trim()||p.club}</strong><small>{date(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})} · {time(g.scheduled_at)}</small></span>
   {history?<span className="status">{reviewIds.has(g.id)?'Needs review':'Settled'}</span>:<span className="row-tail"><strong>{typeof g.player_count==='number'?g.player_count:'—'} / {g.seats>0?g.seats:'—'}</strong><small>Recorded players</small></span>}<PkrGlyph name="chevron-right" size={16}/></button>
   {!history&&!active&&tools(g)}
   {!history&&active&&<div className="game-tools">{btn(p.isHost?'Open live table':g.live_token?'Watch live':'View live game',()=>p.isHost?p.onOpenTable(g.id):g.live_token?p.onWatch(g.id):p.onGame(g.id),'primary','cards')}</div>}
  </article>;
 }
 function feature(g:Game){
  const active=isLiveGame(g);
  return <article className="hero v5-session-feature" data-testid={'session-'+g.id} data-pkr-session="true" data-pkr-workspace-feature="true" data-live={active?'true':'false'}>
    <div className="v5-session-art" aria-hidden="true"><TableArtwork/></div>
    <div className="hero-inner"><div className="hero-head"><span className={active?'live':'hero-state'}>{active?'Live now':'Scheduled'}</span><span>{date(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})}</span></div><h2 data-pkr-feature-title="true">{g.location?.trim()||p.club}</h2><p className="hero-sub" data-pkr-feature-caption="true">{p.club} · Scheduled {time(g.scheduled_at)}</p><div className="hero-stats"><button type="button" className="hero-stat" onClick={()=>p.onGame(g.id)}><strong>{typeof g.player_count==='number'?g.player_count:'—'}</strong><small>Recorded players</small></button><button type="button" className="hero-stat" onClick={()=>p.onGame(g.id)}><strong>{g.seats>0?g.seats:'—'}</strong><small>Table seats</small></button></div></div>
    <div className="hero-actions">{active?btn(p.isHost?'Open live table':g.live_token?'Watch live':'View live game',()=>p.isHost?p.onOpenTable(g.id):g.live_token?p.onWatch(g.id):p.onGame(g.id),'primary','cards'):p.isHost?<StartGameButton gameId={g.id} status={g.status} canManage={p.isHost} className="btn primary"/>:btn('My RSVP',()=>p.onRsvp(g.id),'primary')}{btn('Session details',()=>p.onGame(g.id))}</div>
  </article>;
 }
 return <section className={styles.root+' v5-reference v5-games'} data-testid="private-club-games" data-workspace="games" aria-label="PKR Games">
  <div className="v5-owned-games" data-pkr-v5-owned="games">
   <header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{p.club}</div><h1>Games</h1><p>Live tables, upcoming nights and saved games.</p></div>{p.isHost&&<div className="head-actions">{btn('Schedule game',p.onSchedule,'primary','schedule')}</div>}</header>
   {p.navigation}
   {p.view==='current'&&<>
    {featured?<section className="featured-session" aria-label={isLiveGame(featured)?'Live games':'Featured session'}>{feature(featured)}{live.slice(1).map(g=>row(g))}</section>:<section className="section" data-pkr-empty-state="games" aria-label="No upcoming games"><h2>No upcoming games</h2><p className="empty">{p.isHost?'Schedule your next session and invite your players.':'Your host has not scheduled another game yet.'}</p></section>}
    {featured&&!isLiveGame(featured)&&tools(featured,true)}
    <section className="section" aria-label="Upcoming games"><header className="section-heading"><div><h2>Upcoming sessions</h2><p>{scheduled.length} scheduled</p></div>{btn('Calendar',p.onCalendar,'link','schedule')}</header>
     <div className="list" data-pkr-scheduled-list="true" aria-label="Scheduled session records">{scheduled.filter(g=>g.id!==featured?.id).map(g=>row(g))}{!scheduled.length&&<p className="empty">No upcoming games.</p>}</div>
    </section>
    {p.unfinished.length>0&&<div className="notice" aria-label="Needs attention"><span>{p.unfinished.length} unfinished {p.unfinished.length===1?'game needs':'games need'} review.</span>{btn('Review history',()=>p.onView('history'),'link')}</div>}
    <section className="section"><header className="section-heading"><div><h2>Recent games</h2><p>Saved game records</p></div>{btn('View game history',()=>p.onView('history'),'link','chevron-right')}</header><div className="list">{recent.map(g=>row(g,true))}{!recent.length&&<p className="empty">No saved games.</p>}</div></section>
    {p.isHost&&p.onShareClub&&<div className="head-actions">{btn('Share club',p.onShareClub,'link','share')}</div>}
   </>}
  </div>
  {p.view==='history'&&<GamesArchive key={p.roomId+':history'} roomId={p.roomId} initialFilter="all" compact completed={completed} unfinished={p.unfinished} onGame={p.onGame} onResults={p.onResults} isHost={p.isHost}/>}
 </section>;
}
