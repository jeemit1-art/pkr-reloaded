'use client';

import {useMemo,useState} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import RecordMetric from '@/components/RecordMetric';
import {gameStatusLabel} from '@/lib/game-status';
import type {Game} from '@/lib/api';

const zone='Australia/Brisbane';
const date=(seconds:number,options:Intl.DateTimeFormatOptions)=>
 new Date(seconds*1000).toLocaleDateString('en-AU',{timeZone:zone,...options});
const fullDate=(s:number)=>date(s,{weekday:'short',day:'numeric',month:'short',year:'numeric'});
const monthKey=(s:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit'}).format(s*1000);
const monthLabel=(s:number)=>date(s,{month:'short',year:'numeric'});
const validCount=(g:Game)=>typeof g.player_count==='number'&&Number.isSafeInteger(g.player_count)&&g.player_count>=0;
type ArchiveFilter='all'|'settled'|'review';
const PAGE=8;

/** Read-only summaries derived from the same authorised room game list as
 * Games. No inferred cash amounts, player identities or changed game status. */
export default function GamesArchive({roomId,completed,unfinished,onGame,onResults,isHost,initialFilter='all',compact=false}:
 {roomId:string;completed:Game[];unfinished:Game[];onGame:(id:string)=>void;onResults:()=>void;isHost:boolean;initialFilter?:ArchiveFilter;compact?:boolean}){
 const [insights,setInsights]=useState(!compact);
 const [filter,setFilter]=useState<ArchiveFilter>(initialFilter);
 const [query,setQuery]=useState('');
 const [page,setPage]=useState(0);
 const history=useMemo(()=>[...new Map([...completed,...unfinished].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at),[completed,unfinished]);
 const settled=useMemo(()=>history.filter(g=>g.status==='settled'),[history]);
 const review=history.filter(g=>g.status!=='settled');
 const known=settled.filter(validCount);
 const missing=settled.length-known.length;
 const attendance=known.reduce((n,g)=>n+(g.player_count??0),0);
 const recent=useMemo(()=>{
  const byMonth=new Map<string,{label:string;games:Game[]}>();
  for(const g of settled){
   const key=monthKey(g.scheduled_at);const group=byMonth.get(key)||{label:monthLabel(g.scheduled_at),games:[]};
   group.games.push(g);byMonth.set(key,group);
  }
  return [...byMonth.values()].slice(0,6).reverse();
 },[settled]);
 const max=Math.max(1,...recent.map(m=>m.games.length));
 const filtered=history.filter(g=>(filter==='all'||(filter==='settled'?g.status==='settled':g.status!=='settled'))&&
  (!query.trim()||[fullDate(g.scheduled_at),g.location,gameStatusLabel(g),date(g.scheduled_at,{year:'numeric',month:'long'})].join(' ').toLowerCase().includes(query.trim().toLowerCase())));
 const pageCount=Math.max(1,Math.ceil(filtered.length/PAGE)),current=Math.min(page,pageCount-1);
 const shown=filtered.slice(current*PAGE,(current+1)*PAGE);
 const request=(title:string,games:Game[])=>({kind:'games' as const,title,roomId,gameIds:games.map(g=>g.id)});
 return <div className="pkr-ds-history v5-owned-archive" data-pkr-v5-owned="archive" data-testid="games-history-workspace">
  {compact&&<button type="button" className="pkr-ed-insights-toggle pkr-ed-link" aria-expanded={insights} onClick={()=>setInsights(v=>!v)}>{insights?'Hide attendance insights':'Show attendance insights'} <PkrGlyph name="chevron-right" size={17}/></button>}
  {insights&&<section className="pkr-ds-section pkr-ds-activity" aria-label="Club activity">
   <header className="pkr-ds-section-head"><div><h2>Club activity</h2><p>Attendance and activity from saved sessions, not estimates.</p></div></header>
   <div className="pkr-ds-stat-strip">
    <RecordMetric bare request={request('Completed sessions',settled)}><span>Completed nights</span><strong>{settled.length}</strong><small>View saved sessions</small></RecordMetric>
    <RecordMetric bare request={request('Sessions with recorded attendance',known)}><span>Player visits</span><strong>{known.length?attendance.toLocaleString('en-AU'):'—'}</strong><small>{missing?known.length+' of '+settled.length+' nights recorded':'Recorded attendance'}</small></RecordMetric>
    <RecordMetric bare request={request('Sessions with recorded attendance',known)}><span>Average attendance</span><strong>{known.length?(attendance/known.length).toFixed(1):'—'}</strong><small>Per night with a player count</small></RecordMetric>
    <RecordMetric bare request={request('Historical sessions needing review',review)}><span>{isHost?'Needs review':'Unfinished sessions'}</span><strong>{review.length}</strong><small>Not included in completed nights</small></RecordMetric>
   </div>
   {missing>0&&<p className="pkr-ds-muted">Attendance is incomplete for {missing} saved session{missing===1?'':'s'}; those sessions are excluded from the attendance figures.</p>}
   {recent.length>0&&<div className="pkr-ds-trend" aria-label="Completed sessions by recorded month"><div><h3>Club activity by month</h3><p className="pkr-ds-muted">Up to six most recent months with completed sessions. Select a bar to view its records.</p></div>
    <div className="pkr-ds-trend-rows">{recent.map(m=><RecordMetric key={m.label} bare request={request('Completed sessions · '+m.label,m.games)}>
      <span>{m.label}</span><span className="pkr-ds-trend-track"><span style={{width:(m.games.length/max*100)+'%'}}/></span><strong>{m.games.length}</strong>
    </RecordMetric>)}</div></div>}
  </section>}
  <section className="pkr-ds-section pkr-ds-archive" aria-label="Historical games" id="pkr-games-archive">
   <header className="pkr-ds-section-head"><div><h2>Historical games</h2><p>Open a session to review the game, or inspect its saved player results.</p></div>
    <button className="pkr-ds-button" type="button" onClick={onResults}><PkrGlyph name="trophy" size={18}/> All results <PkrGlyph name="chevron-right" size={17}/></button></header>
   <div className="pkr-ds-archive-tools">
    <div className="pkr-ds-tabs" role="group" aria-label="Historical session filter">
     {([['all','All',history.length],['settled','Completed',settled.length],['review','Unfinished',review.length]] as const).map(([key,label,count])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>{setFilter(key);setPage(0)}}>{label} <span>{count}</span></button>)}
    </div>
    <label className="pkr-ds-search"><PkrGlyph name="search" size={18}/><input type="search" aria-label="Search historical games" placeholder="Find a date or venue" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
   </div>
   {shown.length?<div className="pkr-ds-history-list">
    {shown.map(g=><article key={g.id} className="pkr-ds-history-row">
     <button type="button" className="pkr-ds-history-main" onClick={()=>onGame(g.id)} aria-label={'Open historical game '+fullDate(g.scheduled_at)}>
      <span className="pkr-ds-history-date"><strong>{date(g.scheduled_at,{day:'2-digit'})}</strong><small>{date(g.scheduled_at,{month:'short'})}</small></span>
      <span className="pkr-ds-history-copy"><strong>{fullDate(g.scheduled_at)}</strong><small>{g.location||'Venue not recorded'}</small></span>
      <span className="pkr-ds-history-status" data-state={g.status==='settled'?'complete':'review'}>{gameStatusLabel(g)}</span>
      <span className="pkr-ds-history-count">{validCount(g)?g.player_count+' players':'Count unavailable'}</span>
      <PkrGlyph name="chevron-right" size={18}/>
     </button>
     <RecordMetric bare className="pkr-ds-button pkr-ds-history-records" request={{kind:'players',title:'Player records · '+fullDate(g.scheduled_at),gameId:g.id}}><PkrGlyph name="members" size={17}/> Player records</RecordMetric>
    </article>)}
   </div>:<p className="pkr-ds-muted pkr-ds-empty-line">{history.length?'No saved sessions match these filters.':'No historical sessions yet. Completed and unfinished games will appear here.'}</p>}
   <footer className="pkr-ds-archive-footer"><span aria-live="polite">{filtered.length?current*PAGE+1:0}–{Math.min((current+1)*PAGE,filtered.length)} of {filtered.length} sessions</span>
    <div><button type="button" className="pkr-ds-button" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><button type="button" className="pkr-ds-button" disabled={current+1>=pageCount} onClick={()=>setPage(current+1)}>Next</button></div></footer>
  </section>
 </div>;
}
