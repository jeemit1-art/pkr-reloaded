'use client';

import type {ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import TableArtwork from '@/components/TableArtwork';
import GamesArchive from '@/components/GamesArchive';
import {WorkspaceHeading,WorkspaceSection,WorkspaceAction,WorkspaceEmpty} from '@/components/ProductWorkspace';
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
/** Existing authoritative records and role-checked actions; no data mutations here. */
export default function PrivateClubGamesLobby(p:Props){
 const current=p.upcoming.filter(g=>isCurrentGame(g));
 const live=current.filter(g=>isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const scheduled=current.filter(g=>!isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const completed=p.settled.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const reviewIds=new Set(p.unfinished.map(g=>g.id));
 const recent=[...new Map([...completed,...p.unfinished].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at).slice(0,3);
 function session(g:Game,active:boolean,feature:boolean){
  const details=()=>p.onGame(g.id);
  return <article key={g.id} className={styles.session+(feature?' '+styles.feature+' v5-session-feature':' v5-session-row')} data-testid={'session-'+g.id} data-pkr-session="true" data-pkr-workspace-feature={feature?'true':undefined} data-live={active?'true':'false'}>
   {feature&&<div className="v5-session-art" aria-hidden="true"><TableArtwork/></div>}
   <div className={styles.sessionInfo}><div className={styles.date} aria-hidden="true"><strong>{date(g.scheduled_at,{day:'2-digit'})}</strong><small>{date(g.scheduled_at,{month:'short'})}</small></div>
    <div><span className={styles.state+' '+(active?styles.live:styles.scheduled)}>{active?'Live now':'Scheduled'}</span>
     <h3 className={styles.sessionTitle}><button type="button" onClick={details}>{g.location?.trim()||p.club}<PkrGlyph name="chevron-right" size={17}/></button></h3>
     <div className={styles.details}><span>{date(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})} · {time(g.scheduled_at)}</span><span>{typeof g.player_count==='number'?g.player_count+' players':'Player count unavailable'}{g.seats>0?' · '+g.seats+' seats':''}</span></div>
    </div></div>
   <div className={styles.actions}>
    {active?<WorkspaceAction kind="primary" icon="table" onClick={()=>p.isHost?p.onOpenTable(g.id):g.live_token?p.onWatch(g.id):details()}>{p.isHost?'Open live table':g.live_token?'Watch live':'View live game'}</WorkspaceAction>:
     p.isHost?<StartGameButton gameId={g.id} status={g.status} canManage={p.isHost} className={styles.action}/>:
     <WorkspaceAction kind="primary" onClick={()=>p.onRsvp(g.id)}>My RSVP</WorkspaceAction>}
    <WorkspaceAction onClick={()=>active?details():p.onShare(g.id)}>{active?'Session details':p.isHost?'Manage RSVPs':'Invitations'}</WorkspaceAction>
   </div>
   {!active&&<div className={styles.options}><div className={styles.rsvp} aria-label="Open RSVP response form">
    {(['yes','maybe','no'] as const).map((choice,i)=><WorkspaceAction key={choice} kind="quiet" onClick={()=>p.onRsvp(g.id,choice)}>{['Going','Maybe','Out'][i]}</WorkspaceAction>)}
   </div>{p.isHost&&<details className={styles.manage} data-pkr-manage-game="true"><summary>Manage game <PkrGlyph name="chevron-right" size={15}/></summary>
    <div className={styles.menu} aria-label="Host session controls">
     <button type="button" className={styles.option} onClick={()=>p.onRsvpSettings(g.id)}>RSVP settings</button>
     <button type="button" className={styles.option} onClick={()=>p.onQuickSeat(g.id)}>Quick seat</button>
     <button type="button" className={styles.option} data-pkr-destructive="true" onClick={()=>p.onCancel(g.id)}>Cancel game</button>
     {p.isOwner&&<button type="button" className={styles.option} data-pkr-destructive="true" onClick={()=>p.onDelete(g.id)}>Delete</button>}
    </div></details>}</div>}
  </article>;
 }
 return <section className={styles.root+' v5-reference v5-games'} data-testid="private-club-games" data-workspace="games" aria-label="PKR Games">
  <WorkspaceHeading title="Games" eyebrow={p.club} description="Live tables, upcoming nights and saved games." actions={p.isHost&&<>
   {p.onShareClub&&<WorkspaceAction icon="share" onClick={p.onShareClub}>Share club</WorkspaceAction>}
   <WorkspaceAction kind="primary" icon="schedule" onClick={p.onSchedule}>Schedule game</WorkspaceAction>
  </>}/>
  {p.navigation}
  {p.view==='current'?<>
   {live.length>0&&<WorkspaceSection title="Live games" detail={live.length+' active'}><div className={styles.list}>{live.map(g=>session(g,true,true))}</div></WorkspaceSection>}
   <WorkspaceSection title="Upcoming games" detail={scheduled.length+' scheduled'}>
    {scheduled.length?<div className={styles.list} data-pkr-scheduled-list="true">{scheduled.map((g,i)=>session(g,false,live.length===0&&i===0))}</div>:
    <><WorkspaceEmpty title="No upcoming games" description={p.isHost?'Schedule your next session and invite your players.':'Your host has not scheduled another game yet.'}/>{!p.isHost&&<WorkspaceAction kind="quiet" onClick={p.onCalendar}>View calendar</WorkspaceAction>}</>}
   </WorkspaceSection>
   {p.unfinished.length>0&&<div className={styles.notice} aria-label="Needs attention"><PkrGlyph name="history" size={20}/><span>{p.unfinished.length} unfinished {p.unfinished.length===1?'game needs':'games need'} review.</span><WorkspaceAction kind="quiet" onClick={()=>p.onView('history')}>Review history</WorkspaceAction></div>}
   <WorkspaceSection title="Recent games" actions={<WorkspaceAction kind="quiet" onClick={()=>p.onView('history')}>View game history</WorkspaceAction>}>
    {recent.length?recent.map(g=><button type="button" key={g.id} className={styles.historyRow} onClick={()=>p.onGame(g.id)}><span><strong>{date(g.scheduled_at,{day:'2-digit'})}</strong><small>{date(g.scheduled_at,{month:'short'})}</small></span><span><strong>{g.location?.trim()||date(g.scheduled_at,{weekday:'long',day:'numeric',month:'long'})}</strong><small>{typeof g.player_count==='number'?g.player_count+' players':'Player count unavailable'}</small></span><span className={reviewIds.has(g.id)?styles.review:styles.meta}>{reviewIds.has(g.id)?'Needs review':'Settled'}</span><PkrGlyph name="chevron-right" size={17}/></button>):<WorkspaceEmpty title="No saved games" description="Completed games and saved records appear here." icon="history"/>}
   </WorkspaceSection>
  </>:<GamesArchive key={p.roomId+':history'} roomId={p.roomId} initialFilter="all" compact completed={completed} unfinished={p.unfinished} onGame={p.onGame} onResults={p.onResults} isHost={p.isHost}/>}
 </section>;
}
