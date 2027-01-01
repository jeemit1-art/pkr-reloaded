'use client';
import {fmt,type Event,type Game,type RoomDashboardLayout} from '@/lib/api';
import {homePaymentMetrics,type HomePaymentAmounts,type HomePaymentTarget} from '@/lib/payment-state';
import type {ReactNode} from 'react';
import {isLiveGame} from '@/lib/game-status';
import V5HomeSurface from './V5HomeSurface';
type Props={sharedLayout?:RoomDashboardLayout|null;room:Event;next:Game|null;loading:boolean;error:string;upcomingCount:number;onGame:()=>void;onLive:()=>void;onRsvp:()=>void;onCalendar:()=>void;onGames:()=>void;onRefresh:()=>void;onResults:()=>void;onPayments:()=>void;onMembers:()=>void;upcoming?:Game[];history?:Game[];paymentLabel?:string;paymentCaption?:string;attention?:ReactNode;insights?:ReactNode;personalAmounts?:HomePaymentAmounts|null;onPersonalPayment?:(target:HomePaymentTarget)=>void;liveSeats?:number|null;liveBuyins?:string;onOpenRecord?:(id:string)=>void};
const date=(t:number,opts:Intl.DateTimeFormatOptions)=>new Date(t*1000).toLocaleDateString('en-AU',{...opts,timeZone:'Australia/Brisbane'});
const time=(t:number)=>new Date(t*1000).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});
export default function PrivateClubPlayerHome(p:Props){
 const game=p.next,live=!!game&&isLiveGame(game),next=p.upcoming?.[0]||(!live?game:null);
 return <V5HomeSurface sharedLayout={p.sharedLayout} roomName={p.room.name} role="Player" game={game} live={live} loading={p.loading} error={p.error}
  headingAction={{label:'View games',icon:'arrow',run:p.onGames}}
  primaryAction={{label:live?'Watch live table':game?'My RSVP':'View calendar',icon:live?'arrow':'calendar',run:game?live?p.onLive:p.onRsvp:p.onCalendar,disabled:p.loading&&!game}}
  secondaryAction={game?{label:'Game details',icon:'cards',run:p.onGame}:undefined}
  heroTitle={game?p.room.name:p.loading?'Checking your schedule…':p.error?'Game details unavailable':'No game scheduled yet'}
  heroMeta={game?date(game.scheduled_at,{weekday:'long',day:'numeric',month:'short'}):undefined}
  heroSubtitle={game?(game.location?.trim()||p.room.name)+' · Scheduled '+time(game.scheduled_at):'Your next game will appear when your host schedules it.'}
  heroStatus={live?'Live now':game?.status==='lobby'?'Lobby open':game?'Scheduled':'Your game night'}
  heroMetrics={game?live?[{label:'Players seated',value:p.liveSeats==null?'—':p.liveSeats+' / '+game.seats,detail:'',run:p.onLive},{label:'Recorded buy-ins',value:p.liveBuyins||'—',detail:'',run:p.onLive}]:[{label:'Recorded players',value:game.player_count??'—',detail:'',run:p.onGame},{label:'Table seats',value:game.seats>0?game.seats:'—',detail:'',run:p.onGame}]:[]}
  queue={[{title:'My payments',detail:p.paymentCaption||'Review your records',icon:'wallet',tone:'pay',run:p.onPayments},{title:'Upcoming game RSVP',detail:game?'Review your attendance':'View scheduled games',icon:'calendar',run:game?p.onRsvp:p.onGames}]}
  attention={p.attention} insights={p.insights} personalPayments={p.onPersonalPayment?homePaymentMetrics(p.personalAmounts??null).map(m=>({label:m.label,value:m.cents===null?'—':fmt(m.cents),detail:m.cents===null?'Records incomplete or checking':m.detail,run:()=>p.onPersonalPayment?.(m.target)})):undefined}
  metrics={[{label:'Club members',value:p.room.member_count??'—',detail:'Club directory',run:p.onMembers},{label:'Games played',value:p.history?.length??'—',detail:'Saved settled games',run:p.onResults},{label:'Next game',value:next?date(next.scheduled_at,{day:'2-digit',month:'short'}):'—',detail:'View calendar',run:p.onCalendar},{label:'Outstanding',value:p.paymentLabel||'—',detail:p.paymentCaption||'Review your records',run:p.onPayments}]}
  upcoming={p.upcoming||[]} history={p.history||[]} onOpenRecord={id=>p.onOpenRecord?p.onOpenRecord(id):p.onGames()} onCalendar={p.onCalendar} onResults={p.onResults} onRetry={p.onRefresh}/>;
}
