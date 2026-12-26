'use client';
import type {ComponentProps} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import type GameNightHostHome from '@/components/GameNightHostHome';

type Props=ComponentProps<typeof GameNightHostHome>;
const zone='Australia/Brisbane';
const datePart=(value:number,options:Intl.DateTimeFormatOptions)=>new Date(value*1000).toLocaleDateString('en-AU',{...options,timeZone:zone});
const hour=(value:number)=>new Date(value*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:zone});

/** PKR / The Night Is On. All game, RSVP and payment information comes from the live record. */
export default function PrivateClubHostHome(p:Props){
 const game=p.featured;
 const done=game?.status==='settled'||game?.status==='completed';
 const live=!!p.active;
 const date=game?datePart(game.scheduled_at,{weekday:'short',day:'numeric',month:'short',year:'numeric'}):'Not scheduled';
 const confirmed=p.attendanceState==='ready'&&!done;
 const primary=live?'Open live table':game?'View game details':p.canManageGames?'Schedule your game':'Game calendar';
 const goPrimary=game?p.onGame:p.canManageGames?p.onSchedule:p.onCalendar;
 return <section className="pkr-privateclub-home pkr-no-host pkr-ed-workspace pkr-ed-home" data-testid="private-club-host-home" aria-label="PKR game night host home">
  <header className="pkr-no-hero pkr-no-host-hero pkr-ed-page-head">
   <div><h1>Home</h1><p>{p.room.name}</p></div>
   <div className="pkr-no-hero-actions"><button type="button" className="pkr-no-hero-cta pkr-ed-primary" onClick={goPrimary}>{primary}<PkrGlyph name="chevron-right" size={18}/></button></div>
  </header>
  <section className="pkr-ed-home-section" aria-label={live?'Current game':'Next game'}>
   <div className="pkr-ed-group-heading"><h2>{live?'Live now':'Next game'}</h2>{game&&<span>{live?'In progress':date}</span>}</div>
   <div className="pkr-no-next-ticket pkr-ed-home-session" aria-label={game?'Next game details':'Next game'}>
    <div className="pkr-no-ticket-info">
     {game&&<div className="pkr-no-ticket-date pkr-ed-home-date"><strong>{datePart(game.scheduled_at,{day:'2-digit'})}</strong><span>{datePart(game.scheduled_at,{month:'short'})}</span></div>}
     <div className="pkr-no-ticket-copy"><h3>{game?.location||(live?'Game in progress':game?'Scheduled game':'No game scheduled')}</h3>
      <p>{game?hour(game.scheduled_at)+' · '+date:'Schedule a game to invite your players.'}</p>
      {game&&Number.isFinite(game.seats)&&game.seats>0&&<p>{game.seats} seats{confirmed?' · '+p.going.length+' confirmed':''}</p>}
     </div>
    </div>
    <div className="pkr-no-ticket-footer">
     <button type="button" className="pkr-ed-secondary" onClick={game?p.onRsvp:p.onCalendar}><PkrGlyph name="members" size={18}/>{game?'RSVPs & seats':'Calendar'}</button>
     <button type="button" className="pkr-ed-secondary" onClick={game?p.onSharing:p.onInvite}><PkrGlyph name="share" size={18}/>Share</button>
    </div>
   </div>
  </section>
  <section className="pkr-ed-home-section" aria-label="Club overview"><div className="pkr-ed-group-heading"><h2>Club overview</h2></div>
  <div className="pkr-no-stats pkr-ed-stat-rail" aria-label="Club at a glance">
   <button type="button" onClick={p.onRsvp} className="pkr-no-stat"><span>Attendance</span><strong>{confirmed?p.going.length:'—'}</strong><small>{confirmed?'Confirmed players':'View attendance'}</small></button>
   <button type="button" onClick={p.onPayments} className="pkr-no-stat"><span>Payments</span><strong>{p.paymentState==='ready'?p.payments.length:'—'}</strong><small>Review records</small></button>
   <button type="button" onClick={p.onResults} className="pkr-no-stat"><span>Results</span><strong><PkrGlyph name="trophy" size={28}/></strong><small>Club leaderboard</small></button>
  </div></section>
  <section className="pkr-no-tools pkr-ed-home-section" aria-label="Host shortcuts">
   <div className="pkr-no-section-heading pkr-no-section-heading-small"><h2>Host shortcuts</h2></div>
   <div className="pkr-no-tools-grid">
    {game&&<button type="button" onClick={p.canManageGames?p.onSchedule:p.onCalendar}><PkrGlyph name="schedule" size={22}/><span>{p.canManageGames?'Host a game':'Calendar'}</span><PkrGlyph name="chevron-right" size={17}/></button>}
    <button type="button" onClick={p.canInvite?p.onInvite:p.onSharing}><PkrGlyph name={p.canInvite?'user-add':'share'} size={22}/><span>{p.canInvite?'Invite players':'Share club'}</span><PkrGlyph name="chevron-right" size={17}/></button>
    <button type="button" onClick={p.onAppearance}><PkrGlyph name="grid" size={22}/><span>Detailed dashboard</span><PkrGlyph name="chevron-right" size={17}/></button>
   </div>
   {p.refreshError&&<p className="pkr-no-error" role="alert">{p.refreshError}</p>}
   <button type="button" className="pkr-no-refresh" onClick={p.onRefresh} disabled={p.refreshing}>{p.refreshing?'Refreshing club…':'Refresh club information'}</button>
  </section>
 </section>;
}
