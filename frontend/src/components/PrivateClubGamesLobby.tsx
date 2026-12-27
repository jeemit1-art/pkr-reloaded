'use client';

import {useEffect,useState,type ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import TableArtwork from '@/components/TableArtwork';
import GamesArchive from '@/components/GamesArchive';

import StartGameButton from '@/components/StartGameButton';
import {api,type Game,type RsvpBoardData} from '@/lib/api';
import {downloadGameCalendar} from '@/lib/game-hub';
import {isLiveGame,isCurrentGame} from '@/lib/game-status';

type Props={
 navigation:ReactNode;view:'current'|'history';onView:(view:'current'|'history')=>void;onHostingTools?:(tool?:'chips'|'practice')=>void;onTemplate?:()=>void;onRepeat?:(id:string)=>void;loading?:boolean;loadError?:string;onRetry?:()=>void;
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
 const current=p.upcoming.filter(g=>g.event_id===p.roomId&&isCurrentGame(g));
 const live=current.filter(g=>isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const scheduled=current.filter(g=>!isLiveGame(g)).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const completed=p.settled.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const reviewIds=new Set(p.unfinished.map(g=>g.id));
 const recent=[...new Map([...completed,...p.unfinished].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at).slice(0,2);
 const featured=live[0]||scheduled[0];
 const featuredId=featured&&!isLiveGame(featured)?featured.id:'';
 const [attendance,setAttendance]=useState<{id:string;board:RsvpBoardData|null;error:boolean;loading:boolean}>({id:'',board:null,error:false,loading:false});
 const [attendanceRetry,setAttendanceRetry]=useState(0);
 const [calendarError,setCalendarError]=useState('');
 useEffect(()=>{
  if(!featuredId||p.view!=='current')return;
  let active=true;
  setAttendance({id:featuredId,board:null,error:false,loading:true});
  api.games.rsvpBoard(featuredId).then(board=>{
   if(board.game?.id!==featuredId||board.event?.id!==p.roomId||!Array.isArray(board.guests)||!Array.isArray(board.players)||!Number.isInteger(board.game.seats)||board.game.seats<=0||board.guests.some(r=>!['yes','maybe','no'].includes(r.status)))throw Error('Attendance could not be verified');
   if(active)setAttendance({id:featuredId,board,error:false,loading:false});
  }).catch(()=>{if(active)setAttendance({id:featuredId,board:null,error:true,loading:false})});
  return()=>{active=false};
 },[featuredId,p.roomId,attendanceRetry,p.view]);
 const board=attendance.id===featuredId?attendance.board:null;
 const confirmed=board?.guests.filter(r=>r.status==='yes').length;
 const interested=board?.guests.filter(r=>r.status==='maybe').length;
 const declined=board?.guests.filter(r=>r.status==='no').length;
 const reserved=new Set<number>();
 if(board){
  for(const player of board.players)if(Number.isInteger(player.seat_number)&&player.seat_number>=1&&player.seat_number<=board.game.seats)reserved.add(player.seat_number);
  for(const guest of board.guests)if(guest.status==='yes'&&guest.seat_number!==null&&Number.isInteger(guest.seat_number)&&guest.seat_number>=1&&guest.seat_number<=board.game.seats)reserved.add(guest.seat_number);
 }
 function exportCalendar(game:Game){
  setCalendarError('');
  try{downloadGameCalendar(game,p.club)}catch{setCalendarError('Calendar export could not be prepared. Open the game details and try again.')}
 }
 const btn=(label:string,run:()=>void,kind='' ,icon?:'schedule'|'chevron-right'|'cards'|'share')=><button type="button" className={'btn '+kind} data-pkr-workspace-action={kind==='primary'?'primary':kind==='link'?'quiet':'secondary'} onClick={run}>{icon&&<PkrGlyph name={icon} size={17}/>} {label}</button>;
 const tools=(g:Game,featured=false)=><div className="game-tools">
  {!featured&&(p.isHost?<StartGameButton gameId={g.id} status={g.status} canManage={p.isHost} className="btn primary"/>:btn('My RSVP',()=>p.onRsvp(g.id),'primary'))}
  {btn(p.isHost?'Manage RSVPs':'View RSVP board',()=>p.onRsvp(g.id))}{btn('Share invitation',()=>p.onShare(g.id))}{btn('Add to calendar',()=>exportCalendar(g))}
  {(['yes','maybe','no'] as const).map((choice,i)=><button type="button" key={choice} className="btn link" onClick={()=>p.onRsvp(g.id,choice)}>{['Going','Maybe','Out'][i]}</button>)}
  {p.isHost&&<details data-pkr-manage-game="true"><summary>Manage game <PkrGlyph name="chevron-right" size={15}/></summary><div className="menu" aria-label="Host session controls">
   {btn('RSVP settings',()=>p.onRsvpSettings(g.id))}{btn('Quick seat',()=>p.onQuickSeat(g.id))}{p.onRepeat&&btn('Repeat setup',()=>p.onRepeat!(g.id))}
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
    <div className="hero-inner"><div className="hero-head"><span className={active?'live':'hero-state'}>{active?'Live now':g.status==='lobby'?'Lobby open':'Next game'}</span><span>{date(g.scheduled_at,{weekday:'short',day:'numeric',month:'short'})}</span></div><h2 data-pkr-feature-title="true">{g.location?.trim()||p.club}</h2><p className="hero-sub" data-pkr-feature-caption="true">{p.club} · Scheduled {time(g.scheduled_at)}</p><div className="hero-stats"><button type="button" className="hero-stat" onClick={()=>active?p.onGame(g.id):p.onRsvp(g.id)}><strong>{active?(typeof g.player_count==='number'?g.player_count:'—'):(confirmed??'—')}</strong><small>{active?'Recorded players':'Confirmed RSVPs'}</small></button><button type="button" className="hero-stat" onClick={()=>p.onGame(g.id)}><strong>{g.seats>0?g.seats:'—'}</strong><small>Table seats</small></button></div></div>
    <div className="hero-actions">{active?btn(p.isHost?'Open live table':g.live_token?'Watch live':'View live game',()=>p.isHost?p.onOpenTable(g.id):g.live_token?p.onWatch(g.id):p.onGame(g.id),'primary','cards'):p.isHost?<StartGameButton gameId={g.id} status={g.status} canManage={p.isHost} className="btn primary"/>:btn('My RSVP',()=>p.onRsvp(g.id),'primary')}{btn('Session details',()=>p.onGame(g.id))}</div>
  </article>;
 }
 return <section className="v5-games-root v5-reference v5-games" data-testid="private-club-games" data-workspace="games" aria-label="PKR Games">
  <div className="v5-owned-games" data-pkr-v5-owned="games">
   <header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{p.club}</div><h1>Games</h1><p>Plan your poker night, organise players and manage every session.</p></div>{p.isHost&&<div className="head-actions">{btn('Schedule game',p.onSchedule,'primary','schedule')}</div>}</header>
   {p.navigation}
   {p.view==='current'&&<>
    {p.loading?<section className="section" role="status"><h2>Checking your games…</h2><p className="empty">Loading the saved club schedule.</p></section>:p.loadError?<section className="section" role="alert"><h2>Games could not be loaded</h2><p className="empty">{p.loadError}</p>{p.onRetry&&btn('Retry',p.onRetry)}</section>:featured?<section className="featured-session" aria-label={isLiveGame(featured)?'Live games':'Featured session'}>{feature(featured)}{live.slice(1).map(g=>row(g))}</section>:<section className="section v5-games-plan" data-pkr-empty-state="games" aria-label="No upcoming games"><div><span className="eyebrow">YOUR NEXT POKER NIGHT</span><h2>No upcoming games</h2><p>{p.isHost?'Schedule your next session and invite your players.':'Your host has not scheduled another game yet.'}</p></div><div className="head-actions">{p.isHost?btn('Schedule a game',p.onSchedule,'primary','schedule'):btn('Open calendar',p.onCalendar,'primary','schedule')}{p.isHost&&p.onTemplate&&btn('Use a saved template',p.onTemplate)}{p.isHost&&completed[0]&&!completed[0].historical_import&&p.onRepeat&&btn('Repeat previous game',()=>p.onRepeat!(completed[0].id))}</div>{p.isHost&&<div className="v5-games-steps"><span>1 · Choose format &amp; date</span><span>2 · Invite players</span><span>3 · Prepare your table</span></div>}</section>}
    {!p.loading&&!p.loadError&&featured&&!isLiveGame(featured)&&<>
    <section className="section v5-games-attendance" aria-label="Game readiness">
      <header className="section-heading"><div><h2>Game readiness</h2><p>Attendance and seat assignments from the saved RSVP board</p></div>{btn('Open RSVP board',()=>p.onRsvp(featured.id),'link','chevron-right')}</header>
      {board?<><div className="v5-games-metrics">{[['Confirmed',confirmed],['Maybe',interested],['Declined',declined],['Assigned seats',reserved.size+' / '+board.game.seats]].map(([label,value])=><div key={label}><strong>{value}</strong><small>{label}</small></div>)}</div><div className="v5-games-seat-preview" aria-label="Recorded seat assignments">{Array.from({length:Math.min(board.game.seats,15)},(_,index)=>{const seat=index+1;return <span key={seat} data-assigned={reserved.has(seat)} title={'Seat '+seat+(reserved.has(seat)?' assigned':' not assigned')}>{seat}</span>})}</div><p className="v5-games-footnote">Seat assignments are not the same as confirmed attendance or waiting-list availability. Open the board for current details.</p>{p.isHost&&confirmed!==undefined&&confirmed>0&&btn('Review attendance & invitations',()=>p.onShare(featured.id),'link')}</>:<div className="head-actions"><span>{attendance.id!==featuredId||attendance.loading?'Checking attendance…':'Attendance could not be verified.'}</span>{attendance.error&&btn('Retry attendance',()=>setAttendanceRetry(v=>v+1),'link')}</div>}
    </section>
    {tools(featured,true)}
    </>}
    {!!calendarError&&<p role="alert">{calendarError}</p>}
    {p.isHost&&<section className="section" aria-label="Hosting tools"><header className="section-heading"><div><h2>Hosting tools</h2><p>Prepare and reuse your game setup.</p></div>{p.onHostingTools&&btn('All tools',p.onHostingTools,'link','chevron-right')}</header><div className="v5-games-quick-grid">
     {p.onTemplate&&<button type="button" onClick={p.onTemplate}><PkrGlyph name="copy" size={22}/><strong>Game templates</strong><small>Reuse saved settings</small></button>}
     <button type="button" onClick={()=>featured&&!isLiveGame(featured)?p.onRsvp(featured.id):p.onCalendar()}><PkrGlyph name="table" size={22}/><strong>Seating plan</strong><small>{featured&&!isLiveGame(featured)?'Review player reservations':'Choose an upcoming session'}</small></button>
     {p.onHostingTools&&<><button type="button" onClick={()=>p.onHostingTools?.('chips')}><PkrGlyph name="table" size={22}/><strong>Chip inventory</strong><small>Prepare physical chips</small></button><button type="button" onClick={()=>p.onHostingTools?.('practice')}><PkrGlyph name="help" size={22}/><strong>Practice mode</strong><small>Learn without real records</small></button></>}
    </div></section>}
    <section className="section" aria-label="Upcoming games"><header className="section-heading"><div><h2>Upcoming sessions</h2><p>{scheduled.length} scheduled</p></div>{btn('Calendar',p.onCalendar,'link','schedule')}</header>
     <div className="list" data-pkr-scheduled-list="true" aria-label="Scheduled session records">{scheduled.filter(g=>g.id!==featured?.id).map(g=>row(g))}{!scheduled.filter(g=>g.id!==featured?.id).length&&!p.loading&&!p.loadError&&<p className="empty">{featured?'No additional scheduled games.':'Your upcoming sessions will appear here.'}</p>}</div>
    </section>
    {p.isHost&&p.unfinished.length>0&&<div className="notice" aria-label="Needs attention"><span>{p.unfinished.length} unfinished {p.unfinished.length===1?'game needs':'games need'} review.</span>{btn('Review history',()=>p.onView('history'),'link')}</div>}
    <section className="section"><header className="section-heading"><div><h2>Recent games</h2><p>Saved game records</p></div>{btn('View game history',()=>p.onView('history'),'link','chevron-right')}</header><div className="list">{recent.map(g=>row(g,true))}{!recent.length&&!p.loading&&!p.loadError&&<p className="empty">Completed sessions will appear here once recorded.</p>}</div></section>
    {p.isHost&&p.onShareClub&&<div className="head-actions">{btn('Share club',p.onShareClub,'link','share')}</div>}
   </>}
  </div>
  {p.view==='history'&&p.loading&&<p role="status">Checking saved games…</p>}{p.view==='history'&&p.loadError&&<p role="alert">{p.loadError} {p.onRetry&&btn('Retry',p.onRetry)}</p>}{p.view==='history'&&!p.loading&&!p.loadError&&<GamesArchive key={p.roomId+':history'} roomId={p.roomId} initialFilter="all" compact completed={completed} unfinished={p.unfinished} onGame={p.onGame} onResults={p.onResults} isHost={p.isHost}/>}
 </section>;
}
