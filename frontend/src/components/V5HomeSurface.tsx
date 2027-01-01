'use client';
import type {ReactNode,ComponentProps} from 'react';
import {useHomeClock} from '@/lib/use-home-attention';
import {gameCountdown} from '@/lib/home-attention-contract';
import type {Game,RoomDashboardLayout} from '@/lib/api';
import TableArtwork from '@/components/TableArtwork';
import RecordMetric from '@/components/RecordMetric';
type IconName='plus'|'calendar'|'arrow'|'cards'|'wallet'|'userplus'|'chevron';
function Icon({name}:{name:IconName}){
 const paths:Record<IconName,ReactNode>={
 plus:<path d="M12 5v14M5 12h14"/>,calendar:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5 2 2 4-4"/></>,
 arrow:<path d="M4 12h15m-6-6 6 6-6 6"/>,cards:<><rect x="6" y="3" width="13" height="18" rx="2"/><path d="M3 6v13a2 2 0 0 0 2 2m7-13 3 4-3-4z"/></>,
 wallet:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-5 4h5v4h-5a2 2 0 0 1 0-4z"/></>,
 userplus:<><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M20 8v6m-3-3h6"/></>,chevron:<path d="m9 18 6-6-6-6"/>
 };
 return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}
type Action={label:string;run:()=>void;icon?:IconName;disabled?:boolean};
type QueueItem={title:string;detail:string;icon:IconName;run:()=>void;tone?:'warn'|'pay';label?:string};
type Metric={label:string;value:ReactNode;detail:string;run:()=>void;ariaLabel?:string;record?:ComponentProps<typeof RecordMetric>['request']};
export type V5HomeProps={
 sharedLayout?:RoomDashboardLayout|null;roomName:string;role:'Host'|'Co-host'|'Player';game:Game|null;live:boolean;loading?:boolean;error?:string;
 headingAction:Action;primaryAction:Action;secondaryAction?:Action;heroTitle:string;heroSubtitle:string;heroStatus:string;heroMeta?:string;heroMetrics?:Metric[];
 queue:QueueItem[];attention?:ReactNode;insights?:ReactNode;metrics:Metric[];personalPayments?:Metric[];upcoming:Game[];history:Game[];onOpenRecord:(id:string)=>void;onCalendar:()=>void;onResults:()=>void;onRetry:()=>void;
};
const date=(t:number,opts:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...opts,timeZone:'Australia/Brisbane'});
const time=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
function Button({action,kind=''}:{action:Action;kind?:'primary'|'link'|''}){
 return <button type="button" className={'btn '+kind} data-pkr-workspace-action={kind==='primary'?'primary':kind==='link'?'quiet':'secondary'} onClick={action.run} disabled={action.disabled}>{action.icon&&<Icon name={action.icon}/>} {action.label}</button>;
}
function MetricButton({metric,hero=false}:{metric:Metric;hero?:boolean}){
 const inner=hero?<><strong>{metric.value}</strong><small>{metric.label}</small></>:<><span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.detail}</small></>;
 if(metric.record)return <RecordMetric bare className={hero?'hero-stat':'stat'} request={metric.record}>{inner}</RecordMetric>;
 return <button className={hero?'hero-stat':'stat'} type="button" aria-label={metric.ariaLabel} onClick={metric.run}>{inner}</button>;
}
function GameRow({game,roomName,settled,onOpen}:{game:Game;roomName:string;settled:boolean;onOpen:()=>void}){
 return <button type="button" className="row record-row" onClick={onOpen}>
  <span className="date"><strong>{date(game.scheduled_at,{day:'2-digit'})}</strong><small>{date(game.scheduled_at,{month:'short'})}</small></span>
  <span className="row-copy"><strong>{game.location?.trim()||roomName}</strong><small>{date(game.scheduled_at,{weekday:'short',day:'numeric',month:'short'})} · {time(game.scheduled_at)}</small></span>
  {settled?<span className="status">Settled</span>:<span className="row-tail"><strong>{typeof game.player_count==='number'?game.player_count:'—'} / {game.seats>0?game.seats:'—'}</strong><small>Recorded players</small></span>}
  <Icon name="chevron"/>
 </button>;
}
/** Direct approved V5 Home presentation. All records and actions are supplied
 * by existing authorised controllers; no demonstration state or writes. */
export default function V5HomeSurface(p:V5HomeProps){
 const player=p.role==='Player',command=p.sharedLayout!=='live';
 const now=useHomeClock();
 const personalSummary=!!p.personalPayments?.length&&<section className="section" aria-label="My payment summary" data-testid="home-payment-summary"><header className="section-heading"><div><h2>My payment summary</h2><p>Personal recorded transfers · selected club</p></div></header><div className="summary-strip pkr-personal-payment-strip">{p.personalPayments.map(m=><MetricButton key={m.label} metric={m}/>)}</div></section>;
 const summary=<section className="summary-strip v5-summary-strip" aria-label="Club overview" data-testid="shared-layout-summary">{p.metrics.map(m=><MetricButton key={m.label} metric={m}/>)}</section>;
 const queue=p.sharedLayout==='live'?[...p.queue].sort((a,b)=>Number(b.icon==='calendar')-Number(a.icon==='calendar')):p.queue;
 return <section data-pkr-v5-owned="home" className="v5-owned-home v5-reference v5-home" data-testid={player?'private-club-player-home':'private-club-host-home'} data-workspace={player?'player-home':'host-home'} data-shared-layout={p.sharedLayout||'unavailable'} aria-label={player?'PKR player home':'PKR game night host home'}>
  <header className="page-head" data-pkr-workspace-heading="true"><div><div className="eyebrow">{p.roomName} · {p.role}</div><h1>Game night</h1><p>{p.sharedLayout==='command'?'Command Centre · Club records and next actions':p.sharedLayout==='live'?'Live Poker · Games, seating and attendance':'Your club, games and next actions.'}</p></div><div className="head-actions"><Button action={p.headingAction} kind="primary"/></div></header>
  {p.error&&<div className="notice" role="alert"><span>{p.error}</span><Button action={{label:'Try again',run:p.onRetry}} kind="link"/></div>}
  <div className="home-grid v5-home-grid" data-testid="shared-layout-game">
   <article className="hero v5-hero" data-pkr-workspace-feature="true" aria-label={p.game?'Next game details':'Next game'} aria-busy={p.loading}>
    <div className="hero-inner v5-hero-inner"><div className="hero-head v5-hero-head"><span className={p.live?'live':'hero-state'}>{p.heroStatus}</span>{p.heroMeta&&<span>{p.heroMeta}</span>}</div>
     {p.game&&!p.live&&gameCountdown(p.game,now)&&<small data-testid="home-game-countdown">{gameCountdown(p.game,now)} · Brisbane</small>}
     <h2 data-pkr-feature-title="true">{p.heroTitle}</h2><p className="hero-sub" data-pkr-feature-caption="true">{p.heroSubtitle}</p>
     {!!p.heroMetrics?.length&&<div className="hero-stats">{p.heroMetrics.map(m=><MetricButton key={m.label} metric={m} hero/>)}</div>}
    </div><TableArtwork/>
    <div className="hero-actions v5-hero-actions"><Button action={p.primaryAction} kind="primary"/>{p.secondaryAction&&<Button action={p.secondaryAction}/>}</div>
   </article>
   {p.attention||<section className="queue v5-queue" aria-label="Needs your attention">
    <header className="section-heading v5-section-heading"><h2>{player?'Your next actions':'Needs your attention'}</h2><span className="eyebrow">{queue.length} {queue.length===1?'item':'items'}</span></header>
    {queue.map(item=><button key={item.title} type="button" className="queue-row v5-queue-row" onClick={item.run} aria-label={item.label}><span className={'queue-icon '+(item.tone||'')}><Icon name={item.icon}/></span><span><strong>{item.title}</strong><small>{item.detail}</small></span><Icon name="chevron"/></button>)}
   </section>}
  </div>
  {command&&summary}
  {command&&personalSummary}
  <div className="split home-records v5-home-records" data-testid="shared-layout-records">
   <section className="section"><header className="section-heading"><div><h2>Coming up</h2><p>Your next scheduled games</p></div><Button kind="link" action={{label:'Calendar',run:p.onCalendar,icon:'arrow'}}/></header>
    <div className="list">{p.upcoming.slice(0,2).map(g=><GameRow key={g.id} game={g} roomName={p.roomName} settled={false} onOpen={()=>p.onOpenRecord(g.id)}/>)}{!p.upcoming.length&&<p className="empty">{p.loading?'Checking scheduled games…':'No further scheduled games.'}</p>}</div>
   </section>
   <section className="section"><header className="section-heading"><div><h2>Latest results</h2><p>Recently settled games</p></div><Button kind="link" action={{label:'Results',run:p.onResults,icon:'arrow'}}/></header>
    <div className="list">{p.history.slice(0,2).map(g=><GameRow key={g.id} game={g} roomName={p.roomName} settled onOpen={()=>p.onOpenRecord(g.id)}/>)}{!p.history.length&&<p className="empty">No saved settled games.</p>}</div>
   </section>
  </div>
  {!command&&summary}
  {!command&&personalSummary}
  {p.insights}
 </section>;
}
