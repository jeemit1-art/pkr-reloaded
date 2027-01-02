'use client';
import {useEffect,useRef,useState} from 'react';
import {api,fmt} from '@domain/api';
import {personalContributions,verifyClubList,sameClubScope,type ClubContribution,type PersonalContribution} from '@domain/batch4-cross-club';
import {withinReportPeriod,reportWindow,type CalendarPeriod,type DateRange} from '@domain/batch4-reporting';
import {loadReport,incompleteSessions} from './report-records';
const signed=(v:number|null)=>v===null?'—':(v>0?'+':'')+fmt(v);
export function PersonalCrossClub({memberId,period,range}:{memberId:string;period:CalendarPeriod;range:DateRange}){
 const [data,setData]=useState<PersonalContribution|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const scope=JSON.stringify([memberId,period,range]),current=useRef(scope),abort=useRef<AbortController|null>(null);
 current.current=scope;
 useEffect(()=>{setData(null);setBusy(false);setError('');return()=>abort.current?.abort()},[scope]);
 async function load(){
  if(busy||!reportWindow(period,Date.now()/1000,range))return;
  abort.current?.abort();const controller=new AbortController();abort.current=controller;
  const active=()=>!controller.signal.aborted&&current.current===scope;
  setBusy(true);setError('');setData(null);
  try{
   const [me,raw]=await Promise.all([api.auth.me(),api.events.list()]);
   if(me.id!==memberId)throw Error('Account changed.');
   const clubs=verifyClubList(raw),results:ClubContribution[]=[];const now=Date.now()/1000;
   for(let i=0;i<clubs.length;i+=3){
    if(!active())return;
    const batch=await Promise.all(clubs.slice(i,i+3).map(async club=>{
     try{const r=await loadReport(club.id,memberId,controller.signal);const games=r.games.filter(g=>withinReportPeriod(g.scheduled_at,period,now,range));
      if(!r.reconciled||incompleteSessions(r,games))throw Error('Saved history requires review.');
      return {roomId:club.id,name:club.name,rows:r.rows.filter(x=>x.ownerId===memberId&&withinReportPeriod(x.game.scheduled_at,period,now,range)).map(x=>({gameId:x.game.id,roomId:x.game.event_id,ownerId:x.ownerId,date:x.game.scheduled_at,net:x.net}))};
     }catch{return {roomId:club.id,name:club.name,rows:null,reason:'Unverified or unavailable history'};}
    }));results.push(...batch);
   }
   const [after,latest]=await Promise.all([api.auth.me(),api.events.list()]);
   if(after.id!==memberId||!sameClubScope(clubs,latest))throw Error('Approved clubs changed. Refresh before combining results.');
   if(active())setData(personalContributions(clubs,memberId,results));
  }catch(e){if(active())setError(e instanceof Error?e.message:'Personal results unavailable.')}
  finally{if(active())setBusy(false)}
 }
 return <section className="panel" data-testid="cross-club-personal"><header className="section-head"><div><h2>My results across clubs</h2><p>Selected report period · verified linked account only</p></div><button className="btn" disabled={busy||!reportWindow(period,Date.now()/1000,range)} onClick={()=>void load()}>{busy?'Checking clubs…':data?'Refresh all clubs':'Compare my clubs'}</button></header>{error&&<p role="alert">{error}</p>}{data&&<><div className="metrics"><div className="metric"><span className="metric-label">Combined personal net</span><span className="value">{signed(data.totals?.total??null)}</span><small>{data.complete?'All approved clubs checked':'Withheld — one or more clubs require review'}</small></div><div className="metric"><span className="metric-label">Verified games</span><span className="value">{data.totals?.count??'—'}</span></div></div><div className="rows">{data.clubs.map(c=><div className="row" key={c.roomId}><span className="copy"><strong>{c.name}</strong><small>{c.stats?c.stats.count+' verified games':c.reason}</small></span><b>{signed(c.stats?.total??null)}</b></div>)}</div>{!data.complete&&<p className="notice">Individual verified club results are shown, but the combined amount is withheld. No missing records are estimated.</p>}</>}</section>;
}
