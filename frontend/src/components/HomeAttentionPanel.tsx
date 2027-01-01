'use client';
import {useWebHomeAttention} from '@/lib/home-attention-web';
import {homeDate,responseOpen,savedResponseLabel,type HomeIdentity,type HomeTask} from '@/lib/home-attention-contract';
import type {HomePaymentTarget} from '@/lib/payment-state';
import type {Game} from '@/lib/api';
import HomeNotificationStatus from '@/components/HomeNotificationStatus';
type Props={showDeviceStatus?:boolean;layout?:'command'|'live'|null;scope:HomeIdentity;revision:number;games?:Game[];featured:Game|null|undefined;onRsvp:(id:string)=>void;onPayment:(target:HomePaymentTarget)=>void;onApprovals?:()=>void;onInbox:()=>void;onMyPayments?:()=>void;onUpcomingGame?:()=>void;onChanged?:()=>void};
// Use the existing V5 queue's three-column icon, copy and chevron contract.
function QueueIcon({kind}:{kind:HomeTask['kind']}){
 const path=kind==='pay'||kind==='confirm'?'M3 7h18v14H3zM3 11h18m-5 4h5':kind==='approval'?'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M3 21v-2a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v2':kind==='inbox'?'M3 5h18v14H3zM3 5l9 8 9-8':'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18';
 return <span className={'queue-icon '+(kind==='pay'||kind==='confirm'?'pay':kind==='approval'?'warn':'')} aria-hidden="true"><svg className="ico" viewBox="0 0 24 24"><path d={path}/></svg></span>;
}
function QueueArrow(){return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>}
export default function HomeAttentionPanel(p:Props){
 const h=useWebHomeAttention(p.scope,p.revision,p.games,p.onChanged);
 const featured=p.featured&&['scheduled','lobby'].includes(p.featured.status)?h.snapshot?.attendance?.games.find(g=>g.id===p.featured!.id&&g.scheduled_at===p.featured!.scheduled_at&&g.event_id===p.scope.roomId):undefined;
 const can=!!featured&&responseOpen(featured,h.now)&&!h.loading&&!h.busy;
 function open(t:HomeTask){if(t.kind==='approval')p.onApprovals?.();else if(t.kind==='pay')p.onPayment('pay');else if(t.kind==='confirm')p.onPayment('confirmations');else if(t.kind==='inbox')p.onInbox();else if(t.gameId)p.onRsvp(t.gameId)}
 const personalRsvp=p.featured&&['scheduled','lobby'].includes(p.featured.status)&&<div className="inv-panel" data-testid="home-personal-rsvp" aria-label="Your RSVP for the featured game"><h3>Your RSVP · next session</h3>{featured?<><p><strong data-testid="home-saved-response">{savedResponseLabel(featured,h.now)}</strong></p><small>{featured.deadline_at?'RSVP deadline: '+homeDate(featured.deadline_at)+' (Brisbane)':'No specific response deadline recorded'}{!responseOpen(featured,h.now)?' · Closed':''}</small>
   {responseOpen(featured,h.now)&&<div className="actions" role="group" aria-label="Home RSVP choices">{featured.choices.map(c=><button type="button" className="btn btn-outline" key={c.value} aria-pressed={featured.answer?.choice===c.value} disabled={!can} onClick={()=>void h.respond(featured,c.value)}>{c.label}</button>)}</div>}
   {can&&featured.available===0&&!featured.registered&&featured.answer?.status!=='yes'&&!featured.waitlist&&<button type="button" className="btn btn-outline" onClick={()=>void h.join(featured)}>Join waitlist</button>}
   {featured.attendance&&<div data-testid="home-attendance-breakdown"><h3>Attendance breakdown</h3><small>Account-linked club and invited players</small><p>Confirmed {featured.attendance.confirmed} · Unanswered {featured.attendance.unanswered} · Declined {featured.attendance.declined} · Tentative {featured.attendance.tentative} · Waitlisted {featured.attendance.waitlisted}</p><p>Reserved seats {featured.attendance.reserved_seats} / {featured.seats}</p>{featured.attendance.unlinked>0&&<small>{featured.attendance.unlinked} unlinked attendance records excluded from the verified person counts; review identities.</small>}</div>}
   {!featured.attendance&&<small>Attendance breakdown unavailable.</small>}
   {h.notice?.gameId===featured.id&&<p role={h.notice.error?'alert':'status'}>{h.notice.message}</p>}
  </>:<p role="status">Saved personal response unavailable or checking. No RSVP has been assumed.</p>}</div>;
 return <section className="queue v5-queue" data-testid="home-attention" aria-label="Needs your attention" aria-busy={h.loading||h.busy}>
  {p.layout==='live'&&personalRsvp}
  <header className="section-heading v5-section-heading"><div><h2>{p.scope.role==='member'?'Your next actions':'Needs your attention'}</h2><small>{h.loading?'Checking actions…':h.tasks.tasks.length+' verified '+(h.tasks.tasks.length===1?'action':'actions')}</small></div></header>
  {p.showDeviceStatus&&<HomeNotificationStatus key={p.scope.memberId+':'+p.scope.roomId} roomId={p.scope.roomId} memberId={p.scope.memberId}/>}
  {h.tasks.tasks.map(t=><button type="button" key={t.id} className="queue-row v5-queue-row" data-testid={'home-task-'+t.kind} disabled={h.loading||h.busy} onClick={()=>open(t)}><QueueIcon kind={t.kind}/><span><strong>{t.title}</strong><small>{t.detail}</small></span><QueueArrow/></button>)}
  {!h.tasks.tasks.length&&<p role="status" className="empty">{h.loading?'Checking saved actions…':h.tasks.complete?'You’re up to date. No actions needed.':'Some action records are unavailable. Review saved records before assuming there is nothing to do.'}</p>}
  {!!h.tasks.tasks.length&&!h.tasks.complete&&!h.loading&&<p className="muted">Some action records are unavailable; these are the verified actions only.</p>}
  {p.scope.role==='member'&&p.onMyPayments&&<button className="queue-row v5-queue-row" type="button" onClick={p.onMyPayments}><QueueIcon kind="pay"/><span><strong>My payments</strong><small>Review your own recorded transfers</small></span><QueueArrow/></button>}
  {p.scope.role==='member'&&p.onUpcomingGame&&<button className="queue-row v5-queue-row" type="button" onClick={p.onUpcomingGame}><QueueIcon kind="rsvp"/><span><strong>{p.featured?'Upcoming game RSVP':'Upcoming games'}</strong><small>{p.featured?'Review your attendance':'View scheduled games'}</small></span><QueueArrow/></button>}
  <div data-testid="home-access-summary" className="muted">{p.scope.role==='host'&&<p>Host approvals: {h.snapshot?.approvals??'Unavailable'}</p>}<p>My invitations: {h.snapshot?.inbox? h.snapshot.inbox.received+' received · '+h.snapshot.inbox.pending+' awaiting approval':'Unavailable'}</p></div>
  {p.layout!=='live'&&personalRsvp}
  <button className="btn btn-outline" type="button" disabled={h.loading||h.busy} onClick={h.refresh}>Refresh actions</button>
 </section>;
}
