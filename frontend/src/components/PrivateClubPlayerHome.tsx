'use client';
import PkrGlyph from '@/components/PkrGlyph';
import type {Event,Game} from '@/lib/api';
import {isLiveGame} from '@/lib/game-status';
type Props={room:Event;next:Game|null;loading:boolean;error:string;onGame:()=>void;onRsvp:()=>void;onCalendar:()=>void;onResults:()=>void;onPayments:()=>void;onMembers:()=>void};
const datePart=(t:number,options:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...options,timeZone:'Australia/Brisbane'});
const hour=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
/** The approved club pass and upcoming-game design, driven by real records. */
export default function PrivateClubPlayerHome(p:Props){
 const game=p.next;const live=!!game&&isLiveGame(game);
 return <section className="pkr-privateclub-player pkr-no-player pkr-ed-workspace pkr-ed-home" data-testid="private-club-player-home" aria-label="PKR player home">
  <header className="pkr-no-player-pass pkr-ed-page-head">
   <div><h1>Home</h1><p>{p.room.name}</p></div>
  </header>
  <section className="pkr-ed-home-section" aria-label="Your game">
   <div className="pkr-ed-group-heading"><h2>{live?'Live now':'Next game'}</h2>{game&&<span>{live?'In progress':'Scheduled'}</span>}</div>
   <section className="pkr-no-player-next pkr-ed-home-session" aria-label="Your next scheduled poker game">
    <div className="pkr-ed-player-summary">
     {game&&<div className="pkr-ed-date"><strong>{datePart(game.scheduled_at,{day:'2-digit'})}</strong><span>{datePart(game.scheduled_at,{month:'short'})}</span></div>}
     <div><h3>{game?.location||(game?datePart(game.scheduled_at,{weekday:'long',day:'numeric',month:'long'}):p.loading?'Checking the schedule…':p.error?'Schedule unavailable':'No game scheduled')}</h3>
     {game&&<p>{hour(game.scheduled_at)} · {datePart(game.scheduled_at,{weekday:'short',day:'numeric',month:'short'})}</p>}
     {!game&&<p>{p.error||'Your next game will appear here when your host schedules it.'}</p>}</div>
    </div>
    <div className="pkr-no-player-next-actions">
     <button type="button" className="pkr-no-player-primary pkr-ed-primary" onClick={game?(live?p.onGame:p.onRsvp):p.onCalendar}>{game?(live?'View live game':'My RSVP'):'View calendar'}<PkrGlyph name="chevron-right" size={18}/></button>
     {game&&!live&&<button type="button" className="pkr-no-player-secondary pkr-ed-secondary" onClick={p.onGame}>Game details</button>}
    </div>
   </section>
  </section>
  <section className="pkr-ed-home-section"><div className="pkr-ed-group-heading"><h2>My club</h2></div><div className="pkr-no-player-links" aria-label="Player shortcuts">
   <button type="button" onClick={p.onResults}><PkrGlyph name="trophy" size={22}/><span>My club results</span><PkrGlyph name="chevron-right" size={18}/></button>
   <button type="button" onClick={p.onPayments}><PkrGlyph name="settle" size={22}/><span>My payment records</span><PkrGlyph name="chevron-right" size={18}/></button>
   <button type="button" onClick={p.onMembers}><PkrGlyph name="members" size={22}/><span>Club players</span><PkrGlyph name="chevron-right" size={18}/></button>
  </div></section>
 </section>;
}
