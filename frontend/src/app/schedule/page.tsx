'use client';
import {useEffect,useMemo,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmtDate,type Event,type Game} from '@/lib/api';
import {isCurrentGame,isLiveGame,isUnfinishedGame,gameStatusLabel} from '@/lib/game-status';
import GamesSectionTabs from '@/components/GamesSectionTabs';
import {downloadGameCalendar} from '@/lib/game-hub';
import StartGameButton from '@/components/StartGameButton';
import PkrGlyph from '@/components/PkrGlyph';

type Scheduled={room:Event;game:Game};
type Filter='all'|'live'|'upcoming'|'unfinished';
const dayFormat=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Australia/Brisbane'});
const localDay=(ms:number)=>{const parts=dayFormat.formatToParts(new Date(ms));return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value||'').join('-')};
function nextMonth(month:string,delta:number){const [y,m]=month.split('-').map(Number),date=new Date(Date.UTC(y,m-1+delta,1));return date.toISOString().slice(0,7)}
function MonthGrid({month,day,items,changeMonth,chooseDay}:{month:string;day:string;items:Scheduled[];changeMonth:(m:string)=>void;chooseDay:(day:string)=>void}){
 const [y,m]=month.split('-').map(Number),first=new Date(Date.UTC(y,m-1,1)),offset=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(y,m,0)).getUTCDate();
 const counts=new Map<string,number>();
 for(const {game} of items){const key=localDay(game.scheduled_at*1000);counts.set(key,(counts.get(key)||0)+1)}
 return <section className="v5-calendar v5-owned-calendar" data-pkr-v5-owned="calendar" aria-label="Monthly game calendar">
  <div className="v5-section-heading"><div><h2>{first.toLocaleDateString('en-AU',{month:'long',year:'numeric',timeZone:'UTC'})}</h2><p>Choose a day to inspect scheduled games.</p></div><div className="v5-calendar-actions">
   <button type="button" onClick={()=>changeMonth(nextMonth(month,-1))} aria-label="Previous month">‹ Previous</button>
   <button type="button" onClick={()=>changeMonth(nextMonth(month,1))} aria-label="Next month">Next ›</button>
  </div></div>
  <div className="pkr-batch3-calendar-viewport" tabIndex={0} role="region" aria-label="Scrollable month calendar"><div className="v5-calendar-grid" style={{minWidth:326,width:'max(100%, 326px)',gridTemplateColumns:'repeat(7,minmax(44px,1fr))'}} role="group" aria-label="Calendar days">
   {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><span key={d} className="v5-calendar-label">{d}</span>)}
   {Array.from({length:offset},(_,i)=><span key={'empty-'+i} aria-hidden="true"/>)}
   {Array.from({length:days},(_,i)=>{const key=month+'-'+String(i+1).padStart(2,'0'),count=counts.get(key)||0;return <button key={key} type="button" className={count?'v5-calendar-mark':''} aria-pressed={day===key} aria-label={key+', '+count+' '+(count===1?'game':'games')} onClick={()=>chooseDay(day===key?'':key)}><strong>{i+1}</strong>{count>0&&<small><span>{count}</span><span className="pkr-batch3-calendar-word"> {count===1?'game':'games'}</span></small>}</button>})}
  </div></div>
  <p className="pkr-batch3-calendar-hint">Swipe the calendar to see every day.</p>
  {day&&<button type="button" className="v5-clear-date" onClick={()=>chooseDay('')}>Clear selected date · show all matching games</button>}
 </section>
}

export default function SchedulePage(){
 const router=useRouter();
 const [items,setItems]=useState<Scheduled[]>([]),[availableRooms,setAvailableRooms]=useState<Event[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[calendarError,setCalendarError]=useState('');
 const [roomId,setRoomId]=useState('all'),[filter,setFilter]=useState<Filter>('all'),[search,setSearch]=useState('');
 const [month,setMonth]=useState(()=>localDay(Date.now()).slice(0,7)),[selectedDay,setSelectedDay]=useState('');
 useEffect(()=>{
   const q=new URLSearchParams(window.location.search).get('room');
   if(q)setRoomId(q);
 },[]);

 async function refresh(){
   setLoading(true);setError('');
   try{
     const rooms=await api.events.list();
     setAvailableRooms(rooms.filter(r=>r.status!=='ended'));
     const batches=await Promise.allSettled(rooms.filter(r=>r.status!=='ended').map(async room=>({
       room,games:await api.games.list(room.id)
     })));
     const all=batches.flatMap(x=>x.status==='fulfilled'
       ?x.value.games.map(game=>({room:x.value.room,game})):[])
       .filter(x=>['scheduled','lobby','active'].includes(x.game.status));
     setItems(all);
     if(batches.some(x=>x.status==='rejected'))
       setError('One or more rooms could not be loaded. The schedule may be incomplete.');
   }catch(e:any){setError(e.message||'Unable to load games.');}
   finally{setLoading(false);}
 }
 useEffect(()=>{void refresh();},[]);
 const rooms=availableRooms;
 const selectedRoom=rooms.find(r=>r.id===roomId)||(roomId==='all'&&rooms.length===1?rooms[0]:undefined);
 const canSchedule=!!selectedRoom&&(selectedRoom.role==='host'||selectedRoom.role==='cohost');
 const scoped=items.filter(({room})=>roomId==='all'||room.id===roomId);
 const current=scoped.filter(({game})=>isCurrentGame(game));
 const unfinished=scoped.filter(({game})=>isUnfinishedGame(game));
 const live=current.filter(({game})=>isLiveGame(game)).length;
 const matches=useMemo(()=>items.filter(({room,game})=>
   (roomId==='all'||room.id===roomId)&&
   (filter==='unfinished'?isUnfinishedGame(game)
     :isCurrentGame(game)&&(filter==='all'||(filter==='live'?isLiveGame(game):!isLiveGame(game))))&&
   (!search.trim()||(room.name+' '+(game.location||'')+' '+fmtDate(game.scheduled_at))
     .toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()))
 ).sort((a,b)=>(isLiveGame(b.game)?1:0)-(isLiveGame(a.game)?1:0)||a.game.scheduled_at-b.game.scheduled_at),[items,roomId,filter,search]);
 const visible=selectedDay?matches.filter(({game})=>localDay(game.scheduled_at*1000)===selectedDay):matches;

 return <main className="pkr-schedule-page v5-owned-schedule-page" data-pkr-v5-owned="schedule-page" data-workspace="calendar">
  <div className="v5-schedule-frame">
   <header className="v5-owned-heading"><div className="page-head" data-pkr-workspace-heading><div><div className="eyebrow">{selectedRoom?.name||'Your poker clubs'}</div><h1>Games</h1><p>Schedule, seating and attendance.</p></div>{canSchedule&&selectedRoom&&<div className="head-actions"><button type="button" className="btn primary" data-pkr-workspace-action="primary" onClick={()=>router.push('/events/'+encodeURIComponent(selectedRoom.id)+'?tab=games&newGame=1'+(selectedDay?'&date='+encodeURIComponent(selectedDay):''))}><PkrGlyph name="schedule" size={17}/> Schedule game</button></div>}</div></header>
   <GamesSectionTabs roomId={selectedRoom?.id||''} active="calendar" showTools={canSchedule}/>
   {error&&<div role="alert" className="pkr-vnext-warning"><p>{error}</p><button type="button" className="btn" disabled={loading} onClick={()=>void refresh()}>Retry schedule</button></div>}{calendarError&&<p role="alert" className="pkr-vnext-warning">{calendarError}</p>}
   {!loading&&<MonthGrid month={month} day={selectedDay} items={matches} changeMonth={m=>{setMonth(m);setSelectedDay('')}} chooseDay={setSelectedDay}/>}
   <div className="pkr-schedule-counts" aria-label="Saved game status totals"><span><strong>{loading||error?'—':current.length}</strong> upcoming &amp; live</span><span><strong>{loading||error?'—':live}</strong> live now</span><span><strong>{loading||error?'—':unfinished.length}</strong> unfinished</span></div>
   <section className="pkr-schedule-toolbar" aria-label="Schedule filters">
     <label>Search games
       <input aria-label="Search room, place or time" placeholder="Search room or location…"
         type="search" value={search} onChange={e=>setSearch(e.target.value)}/>
     </label>
     <label>Poker room
       <select aria-label="Filter by poker room" value={roomId} onChange={e=>setRoomId(e.target.value)}>
         <option value="all">All rooms</option>
         {rooms.map(r=><option value={r.id} key={r.id}>{r.name}</option>)}
       </select>
     </label>
     <label>Status
       <select aria-label="Filter by game status" value={filter} onChange={e=>setFilter(e.target.value as Filter)}>
         <option value="all">Upcoming &amp; live</option>
         <option value="upcoming">Not yet started</option>
         <option value="live">Live games</option>
         <option value="unfinished">Unfinished / past due</option>
       </select>
     </label>
     <button className="btn btn-outline" type="button" disabled={loading}
       onClick={()=>void refresh()} aria-label="Refresh game schedule">↻ Refresh</button>
   </section>
   {unfinished.length>0&&filter!=='unfinished'&&<div className="pkr-unfinished-note" role="status" style={{marginBottom:12}}>
     {unfinished.length} older session{unfinished.length===1?' is':'s are'} unfinished and excluded from the live count.
     <button type="button" onClick={()=>setFilter('unfinished')} className="btn link">Review older games</button>
   </div>}
   {loading?<div className="pkr-schedule-empty" role="status">Loading your poker nights…</div>:
     visible.length?<section className="pkr-schedule-cards" aria-label="Matching games">
       <div className="section-heading"><div><h2>Matching games</h2><p>{visible.length} saved records</p></div></div>
       {visible.map(({room,game})=><article className="pkr-schedule-game" key={game.id}>
         <div className="v5-calendar-record">
          <span className="date"><strong>{new Date(game.scheduled_at*1000).toLocaleDateString('en-AU',{day:'2-digit',timeZone:'Australia/Brisbane'})}</strong><small>{new Date(game.scheduled_at*1000).toLocaleDateString('en-AU',{month:'short',timeZone:'Australia/Brisbane'})}</small></span>
          <span className="row-copy"><strong>{game.location||'Location to be confirmed'}</strong><small>{room.name} · {new Date(game.scheduled_at*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'})} · {game.seats} seats</small></span>
          <span className={isUnfinishedGame(game)?'pkr-unfinished-label':'pkr-game-status'}>{isLiveGame(game)?'● LIVE TABLE':gameStatusLabel(game)}</span>
         </div>
         <div className="pkr-game-actions">
           {isCurrentGame(game)&&game.status!=='active'&&<button type="button" className="btn btn-outline" onClick={()=>{setCalendarError('');try{downloadGameCalendar(game,room.name)}catch{setCalendarError('Calendar export could not be prepared. Try again.')}}}>Add to calendar</button>}
           {!isUnfinishedGame(game)&&<StartGameButton key={game.id} gameId={game.id} status={game.status} canManage={room.role==='host'||room.role==='cohost'}/>}
           <button type="button" onClick={()=>router.push('/games/'+game.id)}>
             Game details →
           </button>
           <button type="button" onClick={()=>router.push(
             isUnfinishedGame(game)?'/games/'+game.id
             :isLiveGame(game)?(room.role==='host'||room.role==='cohost'?'/games/'+game.id+'/play':game.live_token?'/games/live/'+encodeURIComponent(game.live_token):'/games/'+game.id):'/games/'+game.id+'/rsvp')}>
             {isUnfinishedGame(game)?'Review unfinished game →':isLiveGame(game)?(room.role==='host'||room.role==='cohost'?'Open live table →':'Watch live →'):'RSVP / seats →'}
           </button>
         </div>
       </article>)}
     </section>:
     <section className="pkr-schedule-empty" aria-label={error?'Schedule unavailable':'No matching games'}>
       <h2>{error?'Schedule could not be verified':items.length?'No matching games':rooms.length?'No upcoming games':'No clubs available'}</h2>
       <p>{error?'Some saved records could not be loaded. Do not rely on this as an empty schedule.':items.length?'Clear the day, search or status filters to see other saved games.':rooms.length?'Games appear here after a host schedules them.':'Open Home to review your club access.'}</p>
       <button className="btn btn-primary" type="button"
         onClick={()=>error?void refresh():items.length?(setFilter('all'),setSearch(''),setSelectedDay('')):router.push('/dashboard')}>
         {error?'Try again':items.length?'Clear filters':'Open my rooms →'}
       </button>
     </section>}
  </div>
 </main>;
}
