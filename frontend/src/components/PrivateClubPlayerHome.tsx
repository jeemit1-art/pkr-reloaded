'use client';
import PkrGlyph from '@/components/PkrGlyph';
import TableArtwork from '@/components/TableArtwork';
import type {Event,Game} from '@/lib/api';
import {isLiveGame} from '@/lib/game-status';
import {WorkspaceHeading,WorkspaceSection,WorkspaceAction} from '@/components/ProductWorkspace';
import styles from './ProductWorkspace.module.css';

type Props={room:Event;next:Game|null;loading:boolean;error:string;upcomingCount:number;onGame:()=>void;onLive:()=>void;onRsvp:()=>void;onCalendar:()=>void;onGames:()=>void;onRefresh:()=>void;onResults:()=>void;onPayments:()=>void;onMembers:()=>void};
const datePart=(t:number,opts:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...opts,timeZone:'Australia/Brisbane'});
const hour=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{timeZone:'Australia/Brisbane',hour:'numeric',minute:'2-digit'});
/** Single player session summary. Keep the existing RSVP and personal record
 * components below this overview; never duplicate their controls or state. */
export default function PrivateClubPlayerHome(p:Props){
 const game=p.next,live=!!game&&isLiveGame(game);
 return <section className={styles.root+' v5-reference v5-home'} data-testid="private-club-player-home" data-workspace="player-home" aria-label="PKR player home">
  <WorkspaceHeading title="Game night" eyebrow={p.room.name+' · Player'} description="Your club, games and next actions." actions={<WorkspaceAction kind="quiet" icon="refresh" onClick={p.onRefresh} disabled={p.loading} aria-label={p.loading?'Refreshing game':'Refresh game'}>{p.loading?'Updating…':'Refresh'}</WorkspaceAction>}/>
  <div className="v5-home-grid"><article className={styles.feature+' '+styles.homeFeature+' '+styles.tableHero+' v5-hero'} data-pkr-workspace-feature="true" aria-label="Your next scheduled poker game" aria-busy={p.loading}><TableArtwork/>
    <div className="v5-hero-inner"><div className={styles.featureHead+' v5-hero-head'}><span className={styles.featureLabel}>{live?'LIVE NOW':game?.status==='lobby'?'LOBBY OPEN':game?'SCHEDULED':'YOUR GAME NIGHT'}</span><PkrGlyph name="spade" size={26}/></div>
    {game?<div className="v5-hero-copy"><div><h3 className={styles.homeTitle} data-pkr-feature-title="true">{game.location?.trim()||p.room.name}</h3><div className={styles.details}>{datePart(game.scheduled_at,{weekday:'long',day:'numeric',month:'short'})} · {hour(game.scheduled_at)}{game.seats>0?' · '+game.seats+' seats':''}</div></div></div>:
    <div><h3 className={styles.homeTitle} data-pkr-feature-title="true">{p.loading?'Checking your schedule…':p.error?'Game details unavailable':'No game scheduled yet'}</h3><p className={styles.featureCaption} data-pkr-feature-caption="true" role={p.error?'alert':'status'}>{p.error|| (p.loading?'Loading saved games.':'Your next game will appear when your host schedules it.')}</p></div>}
    </div><div className={styles.actions+' v5-hero-actions'}>
     <WorkspaceAction kind="primary" icon={live?'table':'schedule'} onClick={game?(live?p.onLive:p.onRsvp):p.onCalendar} disabled={p.loading&&!game}>{game?(live?'Watch live table':'My RSVP'):'View calendar'}</WorkspaceAction>
     {game&&<WorkspaceAction onClick={p.onGame}>Game details</WorkspaceAction>}
     {live&&<WorkspaceAction onClick={p.onRsvp}>My RSVP &amp; attendance</WorkspaceAction>}
     {p.error&&<WorkspaceAction onClick={p.onRefresh}>Try again</WorkspaceAction>}
    </div>
   </article><section className="v5-queue" aria-label="Your next actions"><header className="v5-section-heading"><h2>Your next actions</h2></header>
    <button type="button" className="v5-queue-row" onClick={p.onPayments}><span className="v5-queue-icon"><PkrGlyph name="settle"/></span><span><strong>My payment records</strong><small>View your saved balances</small></span><PkrGlyph name="chevron-right" size={16}/></button>
    {game&&<button type="button" className="v5-queue-row" onClick={p.onRsvp}><span className="v5-queue-icon"><PkrGlyph name="schedule"/></span><span><strong>Game RSVP</strong><small>View your attendance</small></span><PkrGlyph name="chevron-right" size={16}/></button>}
   {(p.upcomingCount>1||!game)&&<WorkspaceAction kind="quiet" onClick={p.onGames}>{p.upcomingCount>1?'View all '+p.upcomingCount+' upcoming and live games':'View games'}<PkrGlyph name="chevron-right" size={17}/></WorkspaceAction>}
  </section></div>
  <div className={styles.homeLinks} aria-label="Player shortcuts">
   <WorkspaceAction icon="trophy" onClick={p.onResults}>My club results</WorkspaceAction>
   <WorkspaceAction icon="settle" onClick={p.onPayments}>My payment records</WorkspaceAction>
   <WorkspaceAction icon="members" onClick={p.onMembers}>Club players</WorkspaceAction>
  </div>
 </section>;
}
