'use client';
import type {ComponentProps} from 'react';
import type GameNightHostHome from '@/components/GameNightHostHome';
import type {Game} from '@/lib/api';
import TableArtwork from '@/components/TableArtwork';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import {WorkspaceHeading,WorkspaceSection,WorkspaceAction,WorkspaceEmpty} from '@/components/ProductWorkspace';
import styles from './ProductWorkspace.module.css';

type Props=ComponentProps<typeof GameNightHostHome>&{upcoming?:Game[];history?:Game[];onOpenRecord?:(id:string)=>void};
const zone='Australia/Brisbane';
const datePart=(t:number,opts:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...opts,timeZone:zone});
const hour=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{timeZone:zone,hour:'numeric',minute:'2-digit'});

/** One decision-focused host Home. Record details and permissions still come
 * from the existing dashboard controller. A partial ledger is not a zero balance. */
export default function PrivateClubHostHome(p:Props){
 const game=p.featured;
 const live=!!p.active;
 const done=game?.status==='settled'||game?.status==='completed';
 const attendanceReady=!!game&&p.attendanceState==='ready'&&!done;
 const paymentReady=p.paymentState==='ready';
 const paymentPartial=p.paymentState==='partial';
 const paymentCaption=paymentReady?(p.payments.length?'Outstanding records':'No outstanding records'):paymentPartial?'Partial history — review records':p.paymentState==='loading'?'Checking records…':'Records unavailable';
 return <section className={styles.root+' v5-reference v5-home'} data-testid="private-club-host-home" data-workspace="host-home" aria-label="PKR game night host home">
  <WorkspaceHeading title="Game night" eyebrow={p.room.name+' · '+(p.room.role==='cohost'?'Co-host':'Host')} description="Your club, games and next actions." actions={<>{p.canManageGames&&<WorkspaceAction kind="primary" icon="schedule" onClick={p.onSchedule}>Schedule game</WorkspaceAction>}<WorkspaceAction kind="quiet" icon="refresh" onClick={p.onRefresh} disabled={p.refreshing}>{p.refreshing?'Refreshing…':'Refresh club information'}</WorkspaceAction></>}/>
  {p.refreshError&&<p className={styles.notice} role="alert">{p.refreshError}</p>}
  <div className="v5-home-grid">
   <article className={styles.feature+' '+styles.homeFeature+' '+styles.tableHero+' v5-hero'} data-pkr-workspace-feature="true" aria-label={game?'Next game details':'Next game'} aria-busy={p.refreshing}>
    <TableArtwork/>
    <div className="v5-hero-inner"><div className={styles.featureHead+' v5-hero-head'}><span className={styles.featureLabel}>{live?'LIVE NOW':done?'SAVED SESSION':game?'SCHEDULED':'YOUR NEXT POKER NIGHT'}</span><PkrGlyph name="spade" size={26}/></div>
    {game?<div className="v5-hero-copy"><div><h3 className={styles.homeTitle} data-pkr-feature-title="true">{game.location?.trim()||p.room.name}</h3><div className={styles.details}>{datePart(game.scheduled_at,{weekday:'long',day:'numeric',month:'short'})} · {hour(game.scheduled_at)}</div>
       {!done&&game.seats>0&&<div className={styles.featureRecords}><RecordMetric bare request={{kind:'seats',title:'Table seats',gameId:game.id}}>{game.seats} seats</RecordMetric>{attendanceReady&&<><RecordMetric bare request={{kind:'rsvps',title:'Confirmed RSVPs',gameId:game.id,filter:'yes'}}>{p.going.length} confirmed</RecordMetric><RecordMetric bare request={{kind:'players',title:'Seated players',gameId:game.id,filter:'seated'}}>{p.seated} assigned</RecordMetric></>}</div>}
       {!done&&!attendanceReady&&<p className={styles.featureCaption} data-pkr-feature-caption="true">{p.attendanceState==='unavailable'?'Attendance unavailable. Review RSVPs to retry.':'Checking attendance…'}</p>}
      </div>
     </div>:<div><h3 className={styles.homeTitle} data-pkr-feature-title="true">{p.refreshing?'Checking your schedule…':p.refreshError?'Schedule unavailable':'No game scheduled'}</h3><p className={styles.featureCaption} data-pkr-feature-caption="true">{p.refreshError?'Refresh to check the saved schedule.':p.refreshing?'Loading saved games.':'Schedule a game to invite your players.'}</p></div>}
    </div><div className={styles.actions+' v5-hero-actions'}>
     <WorkspaceAction kind="primary" icon={live?'table':'schedule'} onClick={game?p.onGame:p.canManageGames?p.onSchedule:p.onCalendar} disabled={!game&&p.refreshing}>{live?'Open live table':done?'View game results':game?'View game details':p.canManageGames?'Schedule game':'View calendar'}</WorkspaceAction>
     {game&&!done&&<WorkspaceAction onClick={p.onRsvp} icon="members">RSVPs &amp; seats</WorkspaceAction>}
     {game&&!done&&<WorkspaceAction onClick={p.onSharing} icon="share">Share game</WorkspaceAction>}
    </div>
   </article>
  <section className="v5-queue" aria-label="Needs your attention"><header className="v5-section-heading"><h2>Needs your attention</h2></header>
   <button type="button" className={styles.homeRecord+' v5-queue-row'} onClick={p.onPayments} aria-label="View underlying records: Outstanding payments"><span className="v5-queue-icon"><PkrGlyph name="settle" size={19}/></span><span><strong>{paymentReady||paymentPartial&&p.payments.length>0?p.paymentLabel+' outstanding':'Outstanding payments'}</strong><small>{paymentCaption}</small></span><PkrGlyph name="chevron-right" size={20}/></button>
   {game&&!done&&<button type="button" className={styles.queueRow+' v5-queue-row'} onClick={p.onRsvp}><span className="v5-queue-icon"><PkrGlyph name="schedule" size={20}/></span><span><strong>Attendance &amp; seats</strong><small>{attendanceReady?p.going.length+' confirmed · '+p.seated+' assigned':'Review attendance records'}</small></span><PkrGlyph name="chevron-right" size={17}/></button>}
   {p.canInvite&&<button type="button" className={styles.queueRow+' v5-queue-row'} onClick={p.onInvite}><span className="v5-queue-icon"><PkrGlyph name="user-add" size={20}/></span><span><strong>Player invitations</strong><small>Membership, approvals and recovery</small></span><PkrGlyph name="chevron-right" size={17}/></button>}
  </section></div>
  <section className="v5-summary-strip" aria-label="Club overview">
   <RecordMetric bare request={{kind:'members',title:'Club members',roomId:p.room.id}}><small>Club members</small><strong>{typeof p.room.member_count==='number'?p.room.member_count:'—'}</strong><span>Active roster</span></RecordMetric>
   <RecordMetric bare request={{kind:'games',title:'Completed games',roomId:p.room.id,filter:'settled'}}><small>Games played</small><strong>{p.history?.filter(g=>g.status==='settled').length??'—'}</strong><span>Saved settled games</span></RecordMetric>
   <button type="button" onClick={p.onCalendar}><small>Next game</small><strong>{p.upcoming?.[0]?datePart(p.upcoming[0].scheduled_at,{day:'2-digit',month:'short'}):game&&!done&&!live?datePart(game.scheduled_at,{day:'2-digit',month:'short'}):'—'}</strong><span>View calendar</span></button>
   <button type="button" onClick={p.onPayments}><small>Outstanding</small><strong>{paymentReady||paymentPartial&&p.payments.length?p.paymentLabel:'—'}</strong><span>{paymentCaption}</span></button>
  </section>
  <div className={styles.homeRecordsGrid+' v5-home-records'}>
   <WorkspaceSection title="Coming up" actions={<WorkspaceAction kind="quiet" onClick={p.onCalendar}>Calendar</WorkspaceAction>}>
    {(p.upcoming||[]).slice(0,3).map(g=><button key={g.id} type="button" className={styles.homeHistoryRow} onClick={()=>p.onOpenRecord?.(g.id)}><span className={styles.date}><strong>{datePart(g.scheduled_at,{day:'2-digit'})}</strong><small>{datePart(g.scheduled_at,{month:'short'})}</small></span><span><strong>{g.location||p.room.name}</strong><small>{datePart(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})} · {hour(g.scheduled_at)}</small></span><PkrGlyph name="chevron-right" size={17}/></button>)}
    {!p.upcoming?.length&&<p className={styles.meta}>No further scheduled games.</p>}
   </WorkspaceSection>
   <WorkspaceSection title="Latest results" actions={<WorkspaceAction kind="quiet" onClick={p.onResults}>Results</WorkspaceAction>}>
    {(p.history||[]).slice(0,3).map(g=><button key={g.id} type="button" className={styles.homeHistoryRow} onClick={()=>p.onOpenRecord?.(g.id)}><span className={styles.date}><strong>{datePart(g.scheduled_at,{day:'2-digit'})}</strong><small>{datePart(g.scheduled_at,{month:'short'})}</small></span><span><strong>{g.location||p.room.name}</strong><small>{typeof g.player_count==='number'?g.player_count+' players · ':''}Settled</small></span><PkrGlyph name="chevron-right" size={17}/></button>)}
    {!p.history?.length&&<p className={styles.meta}>No saved settled games.</p>}
   </WorkspaceSection>
  </div>
  <WorkspaceSection title="Club tools">
   <div className={styles.homeLinks} data-pkr-home-tools="true">
    {p.canManageGames&&game&&<WorkspaceAction icon="schedule" onClick={p.onSchedule}>Schedule game</WorkspaceAction>}
    <WorkspaceAction icon="members" onClick={p.canInvite?p.onInvite:p.onMembers}>{p.canInvite?'Invite players':'Club players'}</WorkspaceAction>
    <WorkspaceAction icon="trophy" onClick={p.onResults}>Club results</WorkspaceAction>
    <WorkspaceAction icon="schedule" onClick={p.onCalendar}>Calendar</WorkspaceAction>
    {p.canManageGames&&game&&!done&&<WorkspaceAction icon="settings" onClick={p.onRsvpSettings}>RSVP settings</WorkspaceAction>}
    <WorkspaceAction icon="qr" onClick={p.onScan}>Scan invitation</WorkspaceAction>
    <WorkspaceAction icon="grid" onClick={p.onAppearance}>Full dashboard</WorkspaceAction>
   </div>
  </WorkspaceSection>
 </section>;
}
