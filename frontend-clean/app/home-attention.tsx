'use client';
import {useWebHomeAttention} from './home-attention-web';
import {homeDate,responseOpen,savedResponseLabel,type HomeIdentity,type HomeTask} from '@domain/home-attention-contract';
import type {HomePaymentTarget} from '@domain/payment-state';
import type {Game} from '@domain/api';
type Props={layout?:'command'|'live'|null;scope:HomeIdentity;revision:number;games?:Game[];featured:Game|null|undefined;onRsvp:(id:string)=>void;onPayment:(target:HomePaymentTarget)=>void;onApprovals?:()=>void;onInbox:()=>void;onChanged?:()=>void};
export default function HomeAttentionPanel(p:Props){
 const h=useWebHomeAttention(p.scope,p.revision,p.games,p.onChanged);
 const featured=p.featured&&['scheduled','lobby'].includes(p.featured.status)?h.snapshot?.attendance?.games.find(g=>g.id===p.featured!.id&&g.scheduled_at===p.featured!.scheduled_at&&g.event_id===p.scope.roomId):undefined;
 const can=!!featured&&responseOpen(featured,h.now)&&!h.loading&&!h.busy;
 function open(t:HomeTask){if(t.kind==='approval')p.onApprovals?.();else if(t.kind==='pay')p.onPayment('pay');else if(t.kind==='confirm')p.onPayment('confirmations');else if(t.kind==='inbox')p.onInbox();else if(t.gameId)p.onRsvp(t.gameId)}
 const personalRsvp=p.featured&&['scheduled','lobby'].includes(p.featured.status)&&<div className={'panel v2-home-rsvp'+(!featured?' v2-rsvp-unavailable':'')} data-testid="home-personal-rsvp" aria-label="Your RSVP for the featured game"><h3>Your RSVP · next session</h3>{featured?<><p><strong data-testid="home-saved-response">{savedResponseLabel(featured,h.now)}</strong></p><small>{featured.deadline_at?'RSVP deadline: '+homeDate(featured.deadline_at)+' (Brisbane)':'No specific response deadline recorded'}{!responseOpen(featured,h.now)?' · Closed':''}</small>
   {responseOpen(featured,h.now)&&<div className="actions" role="group" aria-label="Home RSVP choices">{featured.choices.map(c=><button type="button" className="btn " key={c.value} aria-pressed={featured.answer?.choice===c.value} disabled={!can} onClick={()=>void h.respond(featured,c.value)}>{c.label}</button>)}</div>}
   {can&&featured.available===0&&!featured.registered&&featured.answer?.status!=='yes'&&!featured.waitlist&&<button type="button" className="btn " onClick={()=>void h.join(featured)}>Join waitlist</button>}
   {featured.attendance&&<div data-testid="home-attendance-breakdown"><h3>Attendance breakdown</h3><small>Account-linked club and invited players</small><p>Confirmed {featured.attendance.confirmed} · Unanswered {featured.attendance.unanswered} · Declined {featured.attendance.declined} · Tentative {featured.attendance.tentative} · Waitlisted {featured.attendance.waitlisted}</p><p>Reserved seats {featured.attendance.reserved_seats} / {featured.seats}</p>{featured.attendance.unlinked>0&&<small>{featured.attendance.unlinked} unlinked attendance records excluded from the verified person counts; review identities.</small>}</div>}
   {!featured.attendance&&<small>Attendance breakdown unavailable.</small>}
   {h.notice?.gameId===featured.id&&<p role={h.notice.error?'alert':'status'}>{h.notice.message}</p>}
  </>:<p role="status">Saved personal response unavailable or checking. No RSVP has been assumed.</p>}</div>;
 return <section className={'panel queue'+(!h.loading&&h.tasks.complete&&!h.tasks.tasks.length&&!personalRsvp?' v2-no-tasks':'')} data-testid="home-attention" aria-label="Needs your attention" aria-busy={h.loading||h.busy}>
  {p.layout==='live'&&personalRsvp}
  <header className="section-head"><div><h2>Needs attention</h2>{(h.loading||h.tasks.tasks.length>0)&&<small>{h.loading?'Checking actions…':h.tasks.tasks.length+' verified '+(h.tasks.tasks.length===1?'action':'actions')}</small>}</div></header>
  {!!h.tasks.tasks.length&&<div className="v2-attention-tasks">{h.tasks.tasks.map(t=><button type="button" key={t.id} className="queue-row" data-testid={'home-task-'+t.kind} disabled={h.loading||h.busy} onClick={()=>open(t)}><span><strong>{t.title}</strong><small>{t.detail}</small></span><span aria-hidden="true" className={t.kind==='inbox'?'btn primary inbox-task-action':undefined}>{t.kind==='inbox'?'Review invitations':'›'}</span></button>)}</div>}
  {!h.tasks.tasks.length&&<p role="status" className="empty">{h.loading?'Checking saved actions…':h.tasks.complete?'You’re up to date. No actions needed.':'Some action records are unavailable. Review saved records before assuming there is nothing to do.'}</p>}
  {!!h.tasks.tasks.length&&!h.tasks.complete&&!h.loading&&<p className="muted">Some action records are unavailable; these are the verified actions only.</p>}
  <div data-testid="home-access-summary" className="muted v2-access-summary">{p.scope.role==='host'&&<p>Host approvals: {h.snapshot?.approvals??'Unavailable'}</p>}<p>My invitations: {h.snapshot?.inbox? h.snapshot.inbox.received+' received · '+h.snapshot.inbox.pending+' awaiting approval':'Unavailable'}</p></div>
  {p.layout!=='live'&&personalRsvp}
  <button className="btn link" type="button" disabled={h.loading||h.busy} onClick={h.refresh}>Refresh actions</button>
 </section>;
}
