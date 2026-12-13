'use client';
import {useCallback,useEffect,useState} from 'react';
import {useParams} from 'next/navigation';
import {api} from '@/lib/api';
import {clockRemaining,clockText,verifyClock} from '@/lib/saved-view-records';
import {useSavedView} from '@/lib/use-saved-view';
import {PkrEntryBrand,SavedViewStatus,SavedViewEmpty} from '@/components/SavedRoleSurface';
export default function TVPage(){
 const {id}=useParams<{id:string}>();
 const read=useCallback(async(signal:AbortSignal)=>verifyClock(await api.clubExtras.getTournament(id,{signal,cache:'no-store'})),[id]);
 const saved=useSavedView(id,read,15000),{data,checkedAt,status,refresh}=saved;
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{const t=setInterval(()=>{if(document.visibilityState==='visible')setNow(Date.now())},1000);return()=>clearInterval(t)},[]);
 if(!data)return <SavedViewEmpty title="Tournament display" refresh={()=>refresh()}>{status==='loading'?'Loading the saved tournament clock…':saved.error}</SavedViewEmpty>;
 const ts=data.state,lv=data.levels.find(l=>l.level_num===ts?.current_level),next=data.levels.find(l=>l.level_num===(ts?.current_level??0)+1);
 const seconds=clockRemaining(data,status==='ready'?Math.max(now,checkedAt):checkedAt);
 const label=ts?.status==='running'?(status==='ready'?'Running':'Last confirmed · running'):ts?.status==='paused'?'Paused':ts?.status==='setup'?'Ready to start':ts?.status==='finished'||ts?.status==='completed'?'Completed':ts?.status==='cancelled'?'Cancelled':'Not configured';
 return <main className="pkr-role-surface pkr-tournament-display" data-testid="pkr-tournament-display">
  <div className="pkr-tv-header"><PkrEntryBrand label="TOURNAMENT CLOCK"/><a className="btn btn-outline" aria-label="Back to poker game" href={'/games/'+encodeURIComponent(id)}>Back to game</a></div>
  <SavedViewStatus status={status} checkedAt={checkedAt} refresh={()=>refresh()} label="clock"/>
  <section className="pkr-tv-main pkr-role-card">
   <span className="pkr-role-kicker" data-testid="pkr-tv-state">{label}</span>
   <h1>{lv?.is_break?'Break':lv?'Blind level '+lv.level_num:'Tournament clock'}</h1>
   <strong className={'pkr-tv-clock'+(status==='ready'&&seconds!==null&&seconds<60&&ts?.status==='running'?' urgent':'')} data-testid="pkr-tv-clock">{clockText(seconds)}</strong>
   {status!=='ready'&&<p role="note">Clock estimate frozen at the last confirmed update. Check the host display before acting.</p>}
   {status==='ready'&&seconds===0&&ts?.status==='running'&&<p role="status">Level time elapsed · waiting for the host to advance.</p>}
   {!ts&&<p>No tournament structure has been saved for this game.</p>}
   {lv&&!lv.is_break&&<div className="pkr-tv-blinds"><div><span>Small blind</span><strong>{lv.small_blind.toLocaleString('en-AU')}</strong></div><div><span>Big blind</span><strong>{lv.big_blind.toLocaleString('en-AU')}</strong></div><div><span>Ante</span><strong>{lv.ante.toLocaleString('en-AU')}</strong></div></div>}
   {next&&<div className="pkr-tv-next"><span>NEXT LEVEL</span><strong>{next.is_break?'Break':next.small_blind.toLocaleString('en-AU')+' / '+next.big_blind.toLocaleString('en-AU')+(next.ante?' · Ante '+next.ante.toLocaleString('en-AU'):'')}</strong></div>}
  </section>
  {data.levels.length>0&&<section className="pkr-tv-levels" aria-label="Blind structure">{data.levels.map(l=><article key={l.level_num} aria-current={l.level_num===ts?.current_level?'step':undefined}><span>LEVEL {l.level_num}</span><strong>{l.is_break?'Break':l.small_blind+' / '+l.big_blind}</strong><small>{Math.floor(l.duration_secs/60)} min</small></article>)}</section>}
 </main>;
}
