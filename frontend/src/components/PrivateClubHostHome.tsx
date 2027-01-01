'use client';
import type {ComponentProps} from 'react';
import type GameNightHostHome from '@/components/GameNightHostHome';
import {fmt,type Game,type RoomDashboardLayout} from '@/lib/api';
import V5HomeSurface,{type V5HomeProps} from './V5HomeSurface';
import {homePaymentMetrics,type HomePaymentAmounts,type HomePaymentTarget} from '@/lib/payment-state';
import type {ReactNode} from 'react';
type Props=ComponentProps<typeof GameNightHostHome>&{sharedLayout?:RoomDashboardLayout|null;upcoming?:Game[];history?:Game[];onOpenRecord?:(id:string)=>void;pendingApprovals?:number|null;onApprovals?:()=>void;totalBuyins?:number|null;attention?:ReactNode;insights?:ReactNode;personalAmounts?:HomePaymentAmounts|null;onPersonalPayment?:(target:HomePaymentTarget)=>void};
const date=(t:number,opts:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...opts,timeZone:'Australia/Brisbane'});
const time=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
export default function PrivateClubHostHome(p:Props){
 const game=p.featured,live=!!p.active,done=game?.status==='settled'||game?.status==='completed';
 const ready=!!game&&p.attendanceState==='ready'&&!done;
 const paymentCaption=p.paymentState==='ready'?(p.payments.length?'Outstanding records':'No outstanding records'):p.paymentState==='partial'?'Partial history — review records':p.paymentState==='loading'?'Checking records…':'Records unavailable';
 const payment=p.paymentState==='ready'||p.paymentState==='partial'&&p.payments.length?p.paymentLabel:'—';
 const next=p.upcoming?.[0]||(!live&&!done?game:null);
 const queue:V5HomeProps['queue']=[];
 if(p.canInvite&&(p.pendingApprovals===null||typeof p.pendingApprovals==='number'&&p.pendingApprovals>0))queue.push({title:p.pendingApprovals===null?'Approval records unavailable':p.pendingApprovals+' membership '+(p.pendingApprovals===1?'request':'requests'),detail:p.pendingApprovals===null?'Refresh the verified approval queue':'Review pending approvals',icon:'userplus',tone:'warn',run:p.onApprovals||p.onInvite});
 queue.push({title:payment!=='—'?payment+' outstanding':'Outstanding payments',detail:paymentCaption,icon:'wallet',tone:'pay',run:p.onPayments,label:'View underlying records: Outstanding payments'});
 if(game&&!done)queue.push({title:'Upcoming game RSVP',detail:ready?p.going.length+' confirmed · '+p.seated+' assigned':'Review attendance records',icon:'calendar',run:p.onRsvp});
 else queue.push({title:'Upcoming games',detail:'Check the club calendar',icon:'calendar',run:p.onCalendar});
 return <V5HomeSurface sharedLayout={p.sharedLayout} roomName={p.room.name} role={p.room.role==='cohost'?'Co-host':'Host'} game={game} live={live} loading={p.refreshing} error={p.refreshError}
  headingAction={p.canManageGames?{label:'Schedule game',icon:'plus',run:p.onSchedule}:{label:'View games',icon:'arrow',run:p.onRoom}}
  primaryAction={{label:live?'Open live table':done?'View game results':game?p.sharedLayout==='live'?'RSVPs & seats':'View game details':p.canManageGames?'Schedule game':'View calendar',icon:live?'arrow':'calendar',run:game?p.sharedLayout==='live'&&!live&&!done?p.onRsvp:p.onGame:p.canManageGames?p.onSchedule:p.onCalendar,disabled:!game&&p.refreshing}}
  secondaryAction={game&&!done?{label:live||p.sharedLayout==='live'?'Game details':'RSVPs & seats',icon:'cards',run:live||p.sharedLayout==='live'?()=>p.onOpenRecord?p.onOpenRecord(game.id):p.onRsvp():p.onRsvp}:undefined}
  heroTitle={game?p.room.name:p.refreshing?'Checking your schedule…':p.refreshError?'Schedule unavailable':'No game scheduled'}
  heroMeta={game?date(game.scheduled_at,{weekday:'long',day:'numeric',month:'short'}):undefined}
  heroSubtitle={game?(game.location?.trim()||p.room.name)+' · Scheduled '+time(game.scheduled_at):'Schedule a game to invite your players.'}
  heroStatus={live?'Live now':done?'Saved session':game?'Scheduled':'Your next poker night'}
  heroMetrics={game&&!done?[{label:live?'Players seated':'Confirmed RSVPs',value:ready?(live?p.seated:p.going.length)+' / '+game.seats:'—',detail:'',run:p.onRsvp,record:live?{kind:'players',title:'Seated players',gameId:game.id,filter:'seated'}:{kind:'rsvps',title:'Confirmed RSVPs',gameId:game.id,filter:'yes'}},{label:live?'Recorded buy-ins':'Table seats',value:live?p.totalBuyins!=null?fmt(p.totalBuyins):'—':game.seats,detail:'',run:p.onGame,record:live?{kind:'players',title:'Recorded buy-ins',gameId:game.id,measure:'buyins'}:{kind:'seats',title:'Table seats',gameId:game.id}}]:[]}
  queue={queue} attention={p.attention} insights={p.insights} personalPayments={p.onPersonalPayment?homePaymentMetrics(p.personalAmounts??null).map(m=>({label:m.label,value:m.cents===null?'—':fmt(m.cents),detail:m.cents===null?'Records incomplete or checking':m.detail,run:()=>p.onPersonalPayment?.(m.target)})):undefined} metrics={[
   {label:'Club members',value:p.room.member_count??'—',detail:'Active roster',run:p.onMembers,record:{kind:'members',title:'Room members',roomId:p.room.id}},
   {label:'Games played',value:p.history?.length??'—',detail:'Saved settled games',run:p.onResults,record:{kind:'games',title:'Completed games',roomId:p.room.id,filter:'settled'}},
   {label:'Next game',value:next?date(next.scheduled_at,{day:'2-digit',month:'short'}):'—',detail:'View calendar',run:p.onCalendar},
   {label:'Outstanding',value:payment,detail:paymentCaption,run:p.onPayments,ariaLabel:p.attention?'View underlying records: Outstanding payments':undefined}
  ]} upcoming={p.upcoming||[]} history={p.history||[]} onOpenRecord={id=>p.onOpenRecord?p.onOpenRecord(id):p.onGame()} onCalendar={p.onCalendar} onResults={p.onResults} onRetry={p.onRefresh}/>;
}
