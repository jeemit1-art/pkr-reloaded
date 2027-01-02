'use client';
import {fmt,fmtSign} from '@domain/api';
import {webDashboardIO} from '@domain/dashboard-insights-web';
import {clubLabel,countLabel,dashboardPerformanceView} from '@domain/dashboard-insights';
import {homeDate,type HomeIdentity} from '@domain/home-attention-contract';
import {useDashboardInsights} from './use-dashboard-insights';
type Props={scope:HomeIdentity;revision:number;onPerformance:()=>void;onGame:(id:string)=>void;onGames:()=>void;onPayments:()=>void;onMembers:()=>void;onClub:(id:string,target:'Home'|'Payments')=>void;showClubs?:boolean};
export default function DashboardInsightsPanel(p:Props){
 const h=useDashboardInsights(webDashboardIO,p.scope,p.revision),perf=h.data?.performance,view=dashboardPerformanceView(perf,h.loading,h.slow,h.loadFailed);
 return <div className="home-insights" data-testid="home-insights">
  <section className="section panel" data-testid="home-performance" data-performance-state={view.state} aria-busy={h.loading}><header className="section-head"><div><h2>My performance</h2><small>All time · verified personal game results</small></div></header>
   <button type="button" className="btn" data-testid="home-performance-open" onClick={()=>void h.openPerformance(p.onPerformance)}>{perf?<><strong>{fmtSign(perf.net)}</strong> · {countLabel(perf.count,'session')} · </>:null}View my results</button>
   {perf?.latest&&<p>Latest result: {fmtSign(perf.latest.net)} · {homeDate(perf.latest.scheduled_at)}</p>}
   {view.message&&<p role={view.state==='failed'?'alert':'status'}>{view.message}</p>}
   {!h.loading&&!perf&&<button type="button" className="btn link" onClick={h.refresh}>Retry saved results</button>}
  </section>
  <section className="section panel" data-testid="home-recent-activity"><header className="section-head"><div><h2>Recent activity</h2><small>Saved club games, personal payments and membership</small></div></header>
   {h.data?.activity?.map(e=><button type="button" className="row record-row home-activity-row" key={e.id} data-testid={'home-activity-'+e.kind} onClick={()=>void h.open(e,d=>{if(d.kind==='game'&&d.gameId)p.onGame(d.gameId);else if(d.kind==='payments')p.onPayments();else if(d.kind==='membership')p.onMembers();else p.onGames()})}><span className="copy"><strong>{e.title}</strong><small>{e.detail} · {homeDate(e.at)}</small></span><span aria-hidden="true">›</span></button>)}
   {!h.data?.activity?.length&&<p>{h.loading?'Checking saved activity…':h.data?.activity?'No recorded activity available.':'Saved activity unavailable.'}</p>}{h.data?.activityPartial&&<small>Some event dates or records are unavailable; only verified activity is shown.</small>}
  </section>
  {p.showClubs!==false&&<section className="section panel" data-testid="home-all-clubs"><header className="section-head"><div><h2>My clubs</h2><small>Next game, pending tasks and personal balances by club</small></div></header><button type="button" className="btn" aria-expanded={h.expanded} onClick={h.toggle}>{h.expanded?'Hide club overview':'Show all my clubs'}</button>
   {h.expanded&&<>{h.clubsLoading?<p role="status">Checking approved clubs…</p>:!h.clubs?<p role="status">Club overview unavailable.</p>:!h.clubs.length?<p>No active clubs.</p>:h.clubs.map(r=><div className="home-club-row" key={r.club.id} data-testid={'home-club-'+r.club.id}><h3>{clubLabel(r.club,h.clubs!.map(x=>x.club))}{r.club.id===p.scope.roomId?' · Current':''}</h3><small>{r.club.role==='host'?'Host':r.club.role==='cohost'?'Co-host':'Player'}</small><p>{r.next===undefined?'Schedule unavailable':r.next?homeDate(r.next.scheduled_at)+' · '+(r.next.location||'Venue not recorded'):'No upcoming session'}</p><p>{countLabel(r.tasks,'pending task')}</p><p>{r.balances?'To pay '+fmt(r.balances.payable)+' · To receive '+fmt(r.balances.receivable)+' · Awaiting confirmation '+fmt(r.balances.confirmation):'Personal balances unavailable'}</p><div className="actions"><button type="button" className="btn" onClick={()=>void h.openClub(r.club.id,()=>p.onClub(r.club.id,'Home'))}>Open club</button><button type="button" className="btn" onClick={()=>void h.openClub(r.club.id,()=>p.onClub(r.club.id,'Payments'))}>My payments</button></div></div>)}</>}
  </section>}
  {h.error&&<p role="alert">{h.error}</p>}<button type="button" className="btn link" onClick={h.refresh}>Refresh dashboard records</button>
 </div>
}
