'use client';

import {useEffect,useMemo,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmt,fmtDate,fmtSign,type Event,type EventMember,type Game,type GameDetail,
  type LeaderboardEntry,type RoomPlayerProfile} from '@/lib/api';
import RoomOutstandingCard from '@/components/RoomOutstandingCard';
import GameNightAssistant from '@/components/GameNightAssistant';
import PrivateClubHostHome from '@/components/PrivateClubHostHome';
import {useSharedDashboardLayout} from '@/lib/shared-dashboard-layout';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import {CasinoStageArt} from '@/components/PokerClubStage';
import {loadRoomTransfers,outstandingRoomTransfers,totalTransferCents,type RoomTransferLoad} from '@/lib/room-payment-schedule';
import {homePaymentQuery,homePaymentMetrics,type HomePaymentTarget} from '@/lib/payment-state';
import {verifiedHomePaymentAmounts} from '@/lib/home-payment-amounts';
import HomeAttentionPanel from '@/components/HomeAttentionPanel';
import DashboardInsightsPanel from '@/components/DashboardInsightsPanel';
import {profileHref} from '@/lib/player-profile';
import {isCurrentGame,isLiveGame} from '@/lib/game-status';
import {subscribeClubRefresh} from '@/lib/club-refresh';
import './RoomDashboardDual.css';
import './RoomDashboardRefit.css';
import './DashboardDiscoverability.css';
import './HomeDashboardHierarchy.css';

type Props={
  room:Event;
  games:Game[];
  history?:Game[];
  leaders?:LeaderboardEntry[];
  members?:EventMember[];
  rooms?:Event[];
  viewerIsHost:boolean;
  viewerCanManageGames?:boolean;
  onRoomSelect?:(id:string)=>void;
  onCreateGame?:()=>void;
  onInvite?:()=>void;
  onScan?:()=>void;
  onMembers?:()=>void;
  onHistory?:()=>void;
  userName?:string;
  viewerId?:string;
  planName?:string;
  searchValue?:string;
  onSearchChange?:(text:string)=>void;
  onSignOut?:()=>void;
  onPlan?:()=>void;
  onRefreshData?:()=>void;
  refreshing?:boolean;
  refreshError?:string;
  showDeviceStatus?:boolean;homeMode?:'night'|'full';pendingApprovals?:number|null;onApprovals?:()=>void;onHomeModeChange?:(mode:'night'|'full')=>void;
};
const money=(cents:number|null|undefined)=>Number.isSafeInteger(cents)?fmt(cents as number):'—';
const shortName=(name:string)=>name.split(/\s+/).filter(Boolean).map(s=>s[0]).slice(0,2).join('').toUpperCase();
function niceDate(ts:number){return new Date(ts*1000).toLocaleString('en-AU',{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Australia/Brisbane'});}
function isCurrent(ts:number){return ts>Math.floor(Date.now()/1000)-86400;}
type DashboardIconName='spade'|'people'|'calendar'|'scan'|'wallet'|'trophy'|'chip'|'table';
function DashIcon({name}:{name:DashboardIconName}){
  const paths:Record<DashboardIconName,string>={
    spade:'M12 2C9 7 3 9 3 14a5 5 0 0 0 8 4l-1 3h4l-1-3a5 5 0 0 0 8-4c0-5-6-7-9-12Z',
    people:'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-3a7 7 0 0 1 14 0v3H2Zm15-15a3 3 0 0 1 0 6m1 2a6 6 0 0 1 4 6v1h-4',
    calendar:'M4 5h16a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm4-3v6m8-6v6M2 11h20m-14 4h3m3 0h3m-9 4h3',
    scan:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m5-6h6v6H9z',
    wallet:'M4 6h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm-2 5h20m-6 5h3',
    trophy:'M7 3h10v7a5 5 0 0 1-10 0V3Zm0 2H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4m-5 3v4m-4 2h8',
    chip:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 3v4m0 10v4M3 12h4m10 0h4',
    table:'M3 6h18v12H3V6Zm3 6h12m-6-6v12',
  };
  return <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
function PlayerAvatar({name,image,size='normal'}:{name:string;image?:string|null;size?:'normal'|'small'}){
  return <span className={'pkr-dual-avatar'+(size==='small'?' small':'')}>
    {image?<img src={image} alt="" loading="lazy"/>:shortName(name)}</span>;
}

// A display-only countdown must not remount or refresh account-scoped panels.
function GameStartCountdown({scheduledAt}:{scheduledAt:number}){
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{
    const update=()=>setClock(Date.now());
    update();
    const timer=window.setInterval(update,1000);
    return()=>clearInterval(timer);
  },[scheduledAt]);
  const secondsToStart=Math.max(0,Math.floor((scheduledAt*1000-clock)/1000));
  if(secondsToStart<=0)return null;
  const countDownText=[Math.floor(secondsToStart/3600),Math.floor(secondsToStart/60)%60,secondsToStart%60]
    .map(n=>String(n).padStart(2,'0')).join(' : ');
  return <div className="pkr-dual-countdown">
    <span>GAME STARTS IN</span><strong aria-live="off">{countDownText}</strong>
  </div>;
}
export default function RoomDashboardDual({
  room,games,history=[],leaders=[],members=[],viewerIsHost,viewerCanManageGames,
  onCreateGame,onInvite,onScan,onMembers,onHistory,
  onRefreshData,refreshing,refreshError,viewerId,homeMode,pendingApprovals,onApprovals,onHomeModeChange,showDeviceStatus=false,
}:Props){
  const router=useRouter();
  const canManageGames=viewerCanManageGames??viewerIsHost;
  const shared=useSharedDashboardLayout(room.id);
  const layout=shared.layout||'command',layoutReady=!shared.loading,layoutError=shared.error?'Saved club layout unavailable. Showing the default overview.':'';
  const [gameDetail,setGameDetail]=useState<GameDetail|null>(null);
  const [gameError,setGameError]=useState(false);
  const paymentScope=JSON.stringify([room.id,viewerId||'']);
  const [ledgerSnapshot,setLedgerSnapshot]=useState<{scope:string;data:RoomTransferLoad}|null>(null);
  const ledger=ledgerSnapshot?.scope===paymentScope?ledgerSnapshot.data:null;
  const [ledgerError,setLedgerError]=useState(false);
  const [profiles,setProfiles]=useState<RoomPlayerProfile[]>([]);
  const [savedHomeView,setHomeView]=useState<'night'|'full'>('night');
  const homeView=homeMode??savedHomeView;
  const [hostActionRequest,setHostActionRequest]=useState(0);
  const [refreshKey,setRefreshKey]=useState(0);
  useEffect(()=>subscribeClubRefresh(()=>setRefreshKey(v=>v+1),0),[room.id,viewerId]);
  // Focused Home is the default for a new preference. Retain explicit saved full
  // dashboard preferences and both existing direct URLs.
  useEffect(()=>{
    try{
      const requested=new URLSearchParams(window.location.search).get('home');
      const stored=localStorage.getItem('pkr_home_view:v2');
      setHomeView(requested==='night'||requested==='full'?requested:stored==='full'?'full':'night');
    }catch{setHomeView('night');}
  },[]);
  const selectHomeView=(next:'night'|'full')=>{
    setHomeView(next);onHomeModeChange?.(next);
    try{localStorage.setItem('pkr_home_view:v2',next);}catch{}
  };
  const current=useMemo(()=>games.filter(game=>isCurrentGame(game)).sort((a,b)=>{
    if(isLiveGame(a)!==isLiveGame(b))return isLiveGame(a)?-1:1;
    return a.scheduled_at-b.scheduled_at;
  }),[games]);
  const featured=current[0]||null;
  const latestFeatured=featured&&gameDetail?.id===featured.id?gameDetail:featured;
  const active=latestFeatured&&isLiveGame(latestFeatured)?latestFeatured:null;
  const settlements=useMemo(()=>history.filter(g=>g.status==='settled')
    .sort((a,b)=>b.scheduled_at-a.scheduled_at),[history]);


  useEffect(()=>{
    let mounted=true,sequence=0;
    setGameDetail(null);setGameError(false);
    if(!featured)return;
    const refresh=async()=>{
      const request=++sequence;
      try{const result=await api.games.get(featured.id,{cache:'no-store'});if(result.id!==featured.id||result.event_id!==room.id)throw Error('Unverified game');
        if(mounted&&request===sequence){setGameDetail(result);setGameError(false);}}
      catch{if(mounted&&request===sequence){setGameDetail(null);setGameError(true);}}
    };
    void refresh();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},30000);
    return()=>{mounted=false;clearInterval(timer)};
  },[room.id,viewerId,featured?.id,refreshKey]);

  useEffect(()=>{
    let mounted=true,sequence=0;setLedgerSnapshot(null);setLedgerError(false);
    const refresh=()=>{const request=++sequence;return loadRoomTransfers(room.id).then(x=>{if(mounted&&request===sequence){setLedgerSnapshot({scope:paymentScope,data:x});setLedgerError(false);}})
      .catch(()=>{if(mounted&&request===sequence){setLedgerSnapshot(null);setLedgerError(true);}})};
    void refresh();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},45000);
    return()=>{mounted=false;clearInterval(timer)};
  },[room.id,viewerId,refreshKey]);

  useEffect(()=>{
    let mounted=true;setProfiles([]);
    api.events.profiles(room.id).then(r=>{if(mounted)setProfiles(r.profiles);}).catch(()=>{});
    return()=>{mounted=false};
  },[room.id,viewerId,refreshKey]);

  const openRoom=()=>router.push('/events/'+encodeURIComponent(room.id));
  const openGame=()=>featured&&router.push('/games/'+encodeURIComponent(featured.id));
  const openTable=()=>{
    if(!active)return;
    router.push('/games/'+encodeURIComponent(active.id)+'/play');
  };
  const goMembers=()=>onMembers?onMembers():router.push('/events/'+encodeURIComponent(room.id)+'?tab=members');
  const goHistory=()=>router.push('/results?room='+encodeURIComponent(room.id)+'&view=history');
  const goGameNight=()=>router.push('/events/'+encodeURIComponent(room.id)+'?tab=night'+(featured?'&game='+encodeURIComponent(featured.id):''));
  const goInvite=()=>viewerIsHost?(onInvite?onInvite():goMembers()):goMembers();
  const goCreate=()=>canManageGames?(onCreateGame?onCreateGame():openRoom()):openRoom();
  const goSchedule=()=>router.push('/schedule');
  const goPayments=()=>router.push('/payments?room='+encodeURIComponent(room.id)+'&payments=outstanding&paymentsScope='+(canManageGames?'club':'mine'));
  const goLeaders=()=>router.push('/results?room='+encodeURIComponent(room.id));
  const goRsvp=()=>featured&&router.push('/games/'+encodeURIComponent(featured.id)+'/rsvp');
  const goRsvpSettings=()=>{
    const editable=current.find(g=>['scheduled','lobby'].includes(g.status));
    if(editable)router.push('/games/'+encodeURIComponent(editable.id)+'/rsvp?settings=1#pkr-rsvp-settings');
    else goGameNight();
  };
  const goNotificationSettings=()=>router.push('/account');
  const goQuickBuyin=(amount:number)=>{
    if(!active||!canManageGames)return;
    router.push('/games/'+encodeURIComponent(active.id)+'/play?quickBuyin='+amount);
  };
  const payments=useMemo(()=>outstandingRoomTransfers(ledger?.records||[]),[ledger]);
  const pendingCents=totalTransferCents(payments);
  const personalAmounts=verifiedHomePaymentAmounts(ledger,room.id,viewerId||'');
  const goPersonalPayment=(target:HomePaymentTarget)=>router.push(homePaymentQuery(room.id,target));
 const insights=viewerId?<DashboardInsightsPanel key={'insights:'+paymentScope} scope={{roomId:room.id,memberId:viewerId,role:viewerIsHost?'host':'cohost'}} revision={refreshKey} onPerformance={()=>router.push(profileHref(room.id,viewerId))} onGame={id=>router.push('/games/'+encodeURIComponent(id))} onGames={goHistory} onPayments={()=>router.push('/payments?paymentsScope=mine&room='+encodeURIComponent(room.id))} onMembers={goMembers} onClub={(id,target)=>router.push((target==='Payments'?'/payments?paymentsScope=mine&room=':'/dashboard?room=')+encodeURIComponent(id))}/>:undefined;
 const homeAttention=viewerId?<HomeAttentionPanel showDeviceStatus={showDeviceStatus} layout={shared.layout} key={'attention:'+paymentScope} scope={{roomId:room.id,memberId:viewerId,role:viewerIsHost?'host':'cohost'}} revision={refreshKey} games={history} featured={featured} onRsvp={id=>router.push('/games/'+encodeURIComponent(id)+'/rsvp')} onPayment={goPersonalPayment} onApprovals={onApprovals||goInvite} onInbox={()=>router.push('/dashboard?room='+encodeURIComponent(room.id)+'#my-invitations')} onChanged={()=>setRefreshKey(v=>v+1)}/>:undefined;
  const incomplete=!!ledgerError||!!ledger?.unavailable.length||!!ledger?.records.some(row=>row.transfer.status==='legacy');
  const paymentLabel=ledgerError||!ledger?'—':incomplete?(payments.length?'≥ '+fmt(pendingCents):'—'):fmt(pendingCents);
  const paymentHint=ledgerError?'Payments unavailable':incomplete?'Total unverified':payments.length+' pending transfer'+(payments.length===1?'':'s');
  const livePlayers=gameDetail&&featured&&gameDetail.id===featured.id?gameDetail.players:[];
  const seated=livePlayers.filter(p=>Number.isInteger(p.seat_number)&&Number(p.seat_number)>0)
    .sort((a,b)=>Number(a.seat_number)-Number(b.seat_number));
  const rsvps=gameDetail&&featured&&gameDetail.id===featured.id?gameDetail.rsvps:[];
  const going=rsvps.filter(r=>r.status==='yes');
  const maybe=rsvps.filter(r=>r.status==='maybe');
  const roomMembers=members.length?members.length:room.member_count||0;
  const countAvailable=featured&&gameDetail?Math.max(0,featured.seats-seated.length):null;
  const leaderboard=leaders.slice().sort((a,b)=>b.total_net-a.total_net).slice(0,4);
  const nameFor=(userId:string,name:string)=>{
    const profile=profiles.find(p=>p.profile_key==='member:'+userId||
      p.profile_key==='history:'+name.trim().toLowerCase());
    return profile?.screen_name||name;
  };
  const avatarFor=(userId:string,name:string)=>{
    const match=profiles.find(p=>p.profile_key==='member:'+userId||
      p.profile_key==='history:'+name.trim().toLowerCase());
    return match?.avatar_data||members.find(m=>m.id===userId)?.avatar_url||null;
  };
  const paidHistory=(ledger?.records||[]).filter(x=>x.transfer.status==='paid')
    .sort((a,b)=>(b.transfer.paid_at||b.game.scheduled_at)-(a.transfer.paid_at||a.game.scheduled_at)).slice(0,3);
  const totalBuyins=livePlayers.length>0&&livePlayers.every(p=>Number.isSafeInteger((p as any).buy_in_total))
    ?livePlayers.reduce((sum,p)=>sum+Number((p as any).buy_in_total),0):null;
  const liveLabel=active?'LIVE NOW':featured?'UP NEXT':'NO GAME SCHEDULED';
  const seatText=featured?(gameDetail?seated.length+' / '+featured.seats+' seated':'Seats loading'): 'No scheduled game';
  // Present only real recorded buy-ins, never infer a live pot or hand-adjusted chip stack.
  const seatCount=Math.min(Math.max(featured?.seats||8,2),13);
  const displaySeats=Array.from({length:seatCount},(_,i)=>{
    const seat=i+1,angle=-Math.PI/2+2*Math.PI*i/seatCount;
    return {seat,player:seated.find(p=>Number(p.seat_number)===seat),
      left:Math.min(86,Math.max(14,50+43*Math.cos(angle))).toFixed(3)+'%',
      top:(50+39*Math.sin(angle)).toFixed(3)+'%'};
  });
  const nameAvatar=(name:string)=>{
    const member=members.find(m=>m.name.trim().toLowerCase()===name.trim().toLowerCase());
    const profile=profiles.find(p=>p.profile_key==='history:'+name.trim().toLowerCase());
    return profile?.avatar_data||member?.avatar_url||null;
  };
  // All five primary destinations stay in the persistent navigation. These
  // small links expose host-only tasks without duplicating the navigation.
  const featureHub=<section className="pkr-dual-block pkr-dual-secondary-tools pkr-home-tools" aria-label="Useful host actions">
    <div className="pkr-dual-secondary-heading"><h3>Quick actions</h3><small>Common host tasks</small></div>
    <div className="pkr-dual-utility-strip">
      {featured&&<button type="button" onClick={goGameNight}><DashIcon name="table"/> RSVPs & WhatsApp</button>}
      {canManageGames&&featured&&<button type="button" onClick={goRsvpSettings}><DashIcon name="table"/> RSVP settings</button>}
      {canManageGames&&<button type="button" onClick={goInvite}><DashIcon name="people"/> Player invitations</button>}
      <button type="button" onClick={goSchedule}><DashIcon name="calendar"/> Calendar</button>
      <button type="button" onClick={goNotificationSettings}><DashIcon name="chip"/> Notifications</button>
    </div>
  </section>;

  const smartHost=canManageGames&&viewerId?<GameNightAssistant key={room.id+':'+viewerId} roomId={room.id} userId={viewerId} games={[...history,...games]} onSchedule={goCreate} actionRequest={hostActionRequest}/>:null;
  return <>
    {homeView==='full'&&canManageGames&&viewerId&&<nav className="pkr-smart-actions" aria-label="Host workspace shortcuts" style={{margin:'0 0 12px'}}>
      <button className="pkr-smart-button" type="button" aria-controls="pkr-host-assistant" onClick={()=>{
        setHostActionRequest(v=>v+1);
        requestAnimationFrame(()=>{
          const panel=document.getElementById('pkr-host-assistant');
          if(panel){panel.focus({preventScroll:true});panel.scrollIntoView({block:'start',behavior:'instant'});}
        });
      }}><PkrGlyph name="check" size={18}/> Host action centre</button>
      <button className="pkr-smart-button" type="button" onClick={()=>router.push('/events/'+encodeURIComponent(room.id)+'?tab=games#pkr-host-tools')}><PkrGlyph name="table" size={18}/> Hosting tools</button>
      <button className="pkr-smart-button" type="button" disabled={refreshing} onClick={()=>{setRefreshKey(v=>v+1);onRefreshData?.();}}><PkrGlyph name="refresh" size={18}/> {refreshing?'Refreshing…':'Refresh club information'}</button>
    </nav>}
    {homeView==='night'&&<div>
      <PrivateClubHostHome sharedLayout={shared.layout} room={room} featured={featured} active={!!active} pendingApprovals={pendingApprovals} onApprovals={onApprovals} totalBuyins={totalBuyins}
       upcoming={current.filter(g=>!isLiveGame(g)&&g.id!==featured?.id)} history={settlements}
       onOpenRecord={id=>router.push('/games/'+encodeURIComponent(id))}
       going={going} seated={seated.length} payments={payments} paymentLabel={paymentLabel} personalAmounts={personalAmounts} onPersonalPayment={goPersonalPayment} attention={homeAttention} insights={insights}
       paymentState={ledgerError?'unavailable':!ledger?'loading':incomplete?'partial':'ready'}
       attendanceState={gameError?'unavailable':!featured||gameDetail?.id===featured.id?'ready':'loading'}
       canInvite={viewerIsHost} canManageGames={canManageGames}
       onGame={()=>{if(active)openTable();else if(featured)openGame();else goCreate();}}
       onSchedule={goCreate} onInvite={goInvite} onRsvp={featured?goRsvp:goGameNight}
       onSharing={goGameNight} onPayments={goPayments} onResults={goLeaders}
       onCalendar={goSchedule} onMembers={goMembers} onScan={onScan||goMembers}
       onAppearance={()=>selectHomeView('full')} onRsvpSettings={goRsvpSettings}
       onAccount={goNotificationSettings} onRoom={openRoom} refreshing={refreshing}
       refreshError={refreshError} onRefresh={()=>{setRefreshKey(v=>v+1);onRefreshData?.();}}/>
    </div>}
    {homeView==='full'&&homeAttention}
    {homeView==='full'&&insights}
    {homeView==='full'&&viewerId&&<section aria-label="My payment summary" data-testid="home-payment-summary" className="pkr-dual-highlights">{homePaymentMetrics(personalAmounts).map(m=><button key={m.target} type="button" onClick={()=>goPersonalPayment(m.target)}><span>{m.label}</span><strong>{m.cents===null?'—':fmt(m.cents)}</strong><small>{m.cents===null?'Records incomplete or checking':m.detail}</small></button>)}</section>}
    {homeView==='full'&&<div style={{display:'flex',justifyContent:'flex-end',margin:'0 0 12px'}}><button type="button" className="btn btn-ghost" onClick={()=>selectHomeView('night')}>Back to Home overview</button></div>}
    <section hidden={homeView!=='full'} className={'pkr-dual-root pkr-dual-'+layout} data-testid="dual-dashboard"
    data-layout={layout} data-room-id={room.id} aria-label="Poker room dashboard">
    <div className="pkr-dual-shell">
      {layoutError&&<p role="alert" className="pkr-dual-error">{layoutError}</p>}
      {!layoutReady?<div role="status" className="pkr-dual-wait">Loading the room's saved layout…</div>:layout==='command'?<>
        <div className="pkr-dual-heading pkr-home-heading-row">
          <div><span className="pkr-dual-kicker">YOUR ROOM DASHBOARD</span><h2>Club overview</h2></div>
          <button type="button" className="pkr-home-room-settings" onClick={()=>router.push('/account#pkr-account-room-appearance')}><PkrGlyph name="settings"/> Room settings</button>
        </div>
        <section className="pkr-dual-hero pkr-dual-hero-command">
          <div className="pkr-dual-hero-text">
            <div className="pkr-dual-eyebrow"><span><PkrGlyph name="grid"/> CURRENT ROOM</span><span className="pkr-dual-status" data-game-state={active?'live':featured?'upcoming':'empty'}>{liveLabel}</span></div>
            <h3>{room.name}</h3>
            <p><PkrGlyph name="spade" size={16}/> Private room · <RecordMetric bare request={{kind:'members',title:'Room members',roomId:room.id}}>{roomMembers} members</RecordMetric> · {featured?<RecordMetric bare
              request={{kind:'seats',title:'Table seats',gameId:featured.id}}>{seatText}</RecordMetric>:seatText}</p>
            <div className="pkr-dual-hero-buttons">
              <button type="button" className="pkr-dual-gold-button" onClick={active?openTable:featured?openGame:goCreate}>
                {active?'Resume Game':featured?'View Next Game':canManageGames?'Create a Game':'Open Room'} <span>→</span></button>
              <button type="button" className="pkr-dual-outline-button" onClick={openRoom}>Room details ↗</button>
            </div>
          </div>
          <div className="pkr-dual-hero-image" aria-hidden="true"><PkrGlyph name="spade" size={72}/></div>
          <CasinoStageArt kind="games"/>
        </section>
        <div className="pkr-home-priority-grid">
        <section className={'pkr-dual-nextgame'+(!featured?' pkr-nextgame-empty':'')}>
          <div><span className="pkr-dual-kicker"><PkrGlyph name="schedule"/> NEXT GAME NIGHT</span>
            <h3>{featured?niceDate(featured.scheduled_at):'No session scheduled'}</h3>
            <p>{featured?.location||'Choose a date for the next game'}</p>
            <span className="pkr-dual-tag">{active?'Game in progress':featured?'Game scheduled':'Ready when you are'}</span>
          </div>
          <div className="pkr-dual-rsvp-summary">
            {featured?<RecordMetric bare request={{kind:'rsvps',title:'Confirmed RSVPs',gameId:featured.id,filter:'yes'}}><strong>{going.length} going</strong></RecordMetric>:<strong>No RSVPs yet</strong>}
            {featured&&<span><RecordMetric bare request={{kind:'rsvps',title:'All RSVP responses',gameId:featured.id}}>{rsvps.length} responses</RecordMetric>
              {' · '}<RecordMetric bare request={{kind:'rsvps',title:'Interested RSVPs',gameId:featured.id,filter:'maybe'}}>{maybe.length} maybe</RecordMetric></span>}
            {featured&&<div className="pkr-dual-progress"><span style={{width:(rsvps.length?100*going.length/rsvps.length:0)+'%'}}/></div>}
            <button className="pkr-schedule-cta" type="button" onClick={featured?goRsvp:goCreate}><PkrGlyph name="schedule"/><span>{featured?'RSVP & game details':'Schedule a game'}</span><span aria-hidden="true">→</span></button>
          </div>
        </section>
        <RoomOutstandingCard roomId={room.id}/>
        </div>
        {homeView==='full'&&smartHost}
        {featureHub}
        <div className="pkr-dual-metrics">
          {featured?<RecordMetric bare request={{kind:'players',title:'Recorded buy-ins',gameId:featured.id,measure:'buyins'}}><span><PkrGlyph name="settle"/> Recorded buy-ins</span><strong>{money(totalBuyins)}</strong><small>{active?'Current live table':'Saved game records'}</small></RecordMetric>:
            <button type="button" onClick={openRoom}><span><PkrGlyph name="settle"/> Recorded buy-ins</span><strong>—</strong><small>Open a live game to view</small></button>}
          <RecordMetric bare request={{kind:'members',title:'Room members',roomId:room.id}}><span><PkrGlyph name="members"/> Room members</span><strong>{roomMembers}</strong><small>Private club</small></RecordMetric>
          <button type="button" onClick={goPayments}><span><PkrGlyph name="settle"/> Pending transfers</span><strong>{paymentLabel}</strong><small>{paymentHint}</small></button>
          <RecordMetric bare request={{kind:'games',title:'Settled games',roomId:room.id,filter:'settled'}}><span><PkrGlyph name="history"/> Settled games</span><strong>{settlements.length}</strong><small>Recorded results</small></RecordMetric>
        </div>
        <div className="pkr-dual-data-grid">
          <section className="pkr-dual-data-card">
            <div className="pkr-dual-section-title"><h3><PkrGlyph name="trophy"/> Leaderboard</h3><button onClick={goLeaders}>View all ↗</button></div>
            {leaderboard.length?leaderboard.map((p,i)=><RecordMetric bare className="pkr-dual-leader" key={p.user_id||p.display_name}
              request={{kind:'player',title:p.display_name+' — game history',roomId:room.id,playerId:p.user_id,playerName:p.display_name}}>
              <span className="pkr-dual-rank">{i+1}</span>
              <PlayerAvatar name={p.display_name} image={avatarFor(p.user_id,p.display_name)} size="small"/>
              <strong>{nameFor(p.user_id,p.display_name)}</strong>
              <b className={p.total_net>=0?'pkr-dual-positive':'pkr-dual-negative'}>{fmtSign(p.total_net)}</b>
            </RecordMetric>):<p className="pkr-dual-empty">No settled-game leaderboard yet.</p>}
          </section>
          <section className="pkr-dual-data-card">
            <div className="pkr-dual-section-title"><h3><PkrGlyph name="history"/> Recent activity</h3><button onClick={goHistory}>View history ↗</button></div>
            {paidHistory.length?paidHistory.map(({game,transfer})=>
              <button className="pkr-dual-activity" type="button"
                key={game.id+':'+transfer.id} onClick={()=>router.push(game.results_token?'/games/results/'+encodeURIComponent(game.results_token):'/games/'+encodeURIComponent(game.id))}>
                <span className="pkr-dual-activity-mark"><PkrGlyph name="check"/></span>
                <span><strong>{transfer.from_name} · marked paid</strong>
                  <small>{transfer.paid_at?niceDate(transfer.paid_at):'Paid date not recorded'} · {money(transfer.amount)}</small></span>
              </button>):settlements.length?settlements.slice(0,3).map(g=>
              <button className="pkr-dual-activity" key={g.id} type="button" onClick={()=>router.push('/games/'+g.id)}>
                <span className="pkr-dual-activity-mark"><PkrGlyph name="games"/></span>
                <span><strong>Poker game settled</strong><small>{niceDate(g.scheduled_at)}</small></span>
              </button>):<p className="pkr-dual-empty">Game and payment history will appear here.</p>}
          </section>
        </div>
      </>:<>
        <div className="pkr-dual-heading pkr-home-heading-row"><div><span className="pkr-dual-kicker">YOUR LIVE POKER HUB</span><h2>Live game overview</h2></div>
          <button type="button" className="pkr-home-room-settings" onClick={()=>router.push('/account#pkr-account-room-appearance')}><PkrGlyph name="settings"/> Room settings</button></div>
        <section className="pkr-dual-hero pkr-dual-hero-live">
          <div className="pkr-dual-hero-text">
            <div className="pkr-dual-eyebrow"><span>TONIGHT'S GAME</span><span className="pkr-dual-status" data-game-state={active?'live':featured?'upcoming':'empty'}>{liveLabel}</span></div>
            <h3>{room.name}</h3>
            <p>{featured?niceDate(featured.scheduled_at):'No game has been scheduled'}</p>
            <p className="pkr-dual-seatline"><PkrGlyph name="members"/> {featured?<RecordMetric bare request={{kind:'seats',title:'Table seats',gameId:featured.id}}>{seatText}</RecordMetric>:seatText}
              {featured&&countAvailable!==null&&<small> · <RecordMetric bare request={{kind:'seats',title:'Available seats',gameId:featured.id,filter:'available'}}>{countAvailable} available</RecordMetric></small>}</p>
            {featured&&!active&&<GameStartCountdown scheduledAt={featured.scheduled_at}/>}
            <div className="pkr-dual-hero-buttons">
              <button type="button" className="pkr-dual-gold-button" onClick={active?openTable:featured?openGame:goCreate}>
                {active?'Join the Table':featured?'View Game':canManageGames?'Schedule Game':'Open Room'} <span>→</span></button>
              <button type="button" className="pkr-dual-outline-button" onClick={openRoom}>Game room ↗</button>
            </div>
          </div><div className="pkr-dual-hero-image pkr-dual-hero-cards" aria-hidden="true"><PkrGlyph name="spade" size={72}/></div>
          <CasinoStageArt kind="games"/>
        </section>
        <div className="pkr-home-priority-grid pkr-home-live-priority">
          <section className="pkr-home-rsvp-board" aria-label="Upcoming game and attendance">
            <span className="pkr-dual-kicker"><PkrGlyph name="schedule"/> GAME NIGHT & RSVPs</span>
            <h3>{featured?niceDate(featured.scheduled_at):'No game scheduled'}</h3>
            <p>{featured?seatText+' · '+going.length+' going · '+maybe.length+' maybe':'Schedule a game to start collecting RSVPs.'}</p>
            <button type="button" onClick={featured?goGameNight:goCreate}>
              {featured?'View live RSVPs & WhatsApp':'Schedule a game'} <span aria-hidden="true">→</span>
            </button>
          </section>
          <RoomOutstandingCard roomId={room.id}/>
        </div>
        {homeView==='full'&&smartHost}
        {featureHub}
        <div className="pkr-dual-highlights">
          <button type="button" onClick={goPayments}><span><DashIcon name="wallet"/></span><strong>{paymentLabel}</strong><small>Outstanding payments</small></button>
          <RecordMetric bare disabled={!featured} request={{kind:'rsvps',title:'RSVPs not confirmed going',gameId:featured?.id,filter:'not-confirmed'}}><span><DashIcon name="calendar"/></span><strong>{featured?rsvps.length-going.length:'—'}</strong><small>Not confirmed going</small></RecordMetric>
          <RecordMetric bare disabled={!featured} request={{kind:'seats',title:'Available seats',gameId:featured?.id,filter:'available'}}><span><DashIcon name="table"/></span><strong>{countAvailable===null?'—':countAvailable}</strong><small>Seats available</small></RecordMetric>
          <RecordMetric bare disabled={!ledger} request={{kind:'games',title:'Games with unavailable payment records',roomId:room.id,gameIds:ledger?.unavailable.map(game=>game.id)||[]}}><span><PkrGlyph name="warning"/></span><strong>{ledger?ledger.unavailable.length:'—'}</strong><small>Games to verify</small></RecordMetric>
        </div>
        <section className="pkr-dual-table-panel">
          <div className="pkr-dual-section-title"><h3><i className="pkr-dual-live-dot"/> Live table</h3>
            <div className="pkr-dual-panel-actions">{featured?<>
              <RecordMetric bare className="pkr-dual-table-count"
                request={{kind:'seats',title:'Table seats',gameId:featured.id}}>{gameDetail?.id===featured.id?seated.length+' / '+featured.seats+' players':featured.seats+' seats'}</RecordMetric>
              <button className="pkr-dual-table-open" type="button" onClick={active?openTable:openGame}>View table <span aria-hidden="true">↗</span></button>
            </>:canManageGames?<button className="pkr-dual-table-open" type="button" onClick={goCreate}>Schedule a game</button>:<span className="pkr-dual-table-status">No game scheduled</span>}</div></div>
          <div className={'pkr-dual-felt-stage'+(seatCount>9?' pkr-dual-dense':'')} aria-label="Read-only seating preview">
            <div className="pkr-dual-felt">
              <span><PkrGlyph name="spade" size={16}/> <PkrGlyph name="heart" size={16}/> <PkrGlyph name="club" size={16}/> <PkrGlyph name="diamond" size={16}/></span>
              <small>{active?'RECORDED BUY-INS':'NEXT GAME SEATING'}</small>
              {featured?<RecordMetric bare className="pkr-dual-felt-record"
                request={active?{kind:'players',title:'Recorded buy-ins',gameId:active.id,measure:'buyins'}:{kind:'seats',title:'Table seats',gameId:featured.id}}>
                <strong>{active?(totalBuyins===null?'—':fmt(totalBuyins)):seatText}</strong></RecordMetric>:<strong className="pkr-dual-felt-empty">No scheduled game</strong>}
              <b><PkrGlyph name="spade" size={16}/> PKR <PkrGlyph name="spade" size={16}/></b>
            </div>
            {featured&&displaySeats.map((item)=>item.player?
              <button type="button" key={item.seat}
                className={'pkr-dual-table-seat'+(item.player.cashout!==null?' cashed':'')}
                style={{left:item.left,top:item.top}} onClick={active?openTable:openGame}
                title={'Seat '+item.seat+' · '+item.player.display_name}>
                <PlayerAvatar name={nameFor(item.player.user_id,item.player.display_name)}
                  image={avatarFor(item.player.user_id,item.player.display_name)} size="small"/>
                <span className="pkr-dual-table-player"><b>{nameFor(item.player.user_id,item.player.display_name)}</b>
                  <small className={item.player.cashout!==null&&Number.isSafeInteger(item.player.net)?
                      (Number(item.player.net)>=0?'pkr-dual-positive':'pkr-dual-negative'):''}>
                    {item.player.cashout!==null?(Number.isSafeInteger(item.player.net)?fmtSign(item.player.net as number):'Cashed out'):
                      (Number.isSafeInteger((item.player as typeof item.player & {buy_in_total?:number}).buy_in_total)?
                        money((item.player as typeof item.player & {buy_in_total?:number}).buy_in_total):'Seat '+item.seat)}
                  </small></span>
              </button>:
              <button type="button" key={item.seat} className="pkr-dual-table-seat empty"
                style={{left:item.left,top:item.top}} onClick={active?openTable:openGame} title={'Open seat '+item.seat}>
                <span>+</span><small>{item.seat}</small>
              </button>)}
          </div>
          <p className="pkr-dual-stage-note">{active?'Displays recorded buy-ins, not a current hand pot or live chip stack.':'Read-only seating preview for the next game.'}</p>
          {gameError&&<p className="pkr-dual-empty">Seat information is temporarily unavailable. Open the game for the latest details.</p>}
          {seated.length>0&&<div className="pkr-dual-seat-grid">{seated.map(p=>
            <button type="button" key={p.user_id||p.seat_number} onClick={active?openTable:openGame}>
              <PlayerAvatar name={nameFor(p.user_id,p.display_name)} image={avatarFor(p.user_id,p.display_name)} size="small"/>
              <span><strong>{nameFor(p.user_id,p.display_name)}</strong>
                <small>Seat {p.seat_number}{Number.isSafeInteger((p as typeof p & {buy_in_total?:number}).buy_in_total)?
                  ' · '+money((p as typeof p & {buy_in_total?:number}).buy_in_total):''}</small></span>
            </button>)}</div>}
        </section>
        <section className="pkr-dual-coming">
          <div className="pkr-dual-section-title"><h3>Player attendance</h3>{featured&&<button type="button" onClick={goRsvp}>See all RSVPs ↗</button>}</div>
          {featured?<p className="pkr-dual-attendance-summary"><RecordMetric bare request={{kind:'rsvps',title:'Confirmed RSVPs',gameId:featured.id,filter:'yes'}}>{going.length} confirmed</RecordMetric>
            <RecordMetric bare request={{kind:'rsvps',title:'Interested RSVPs',gameId:featured.id,filter:'maybe'}}>{maybe.length} maybe</RecordMetric>
            <RecordMetric bare request={{kind:'rsvps',title:'All RSVP responses',gameId:featured.id}}>{rsvps.length} recorded responses</RecordMetric></p>:<p className="pkr-dual-no-rsvps">No game is scheduled. Attendance will appear once a game is created.</p>}
          <div className="pkr-dual-coming-grid">
            {featured&&rsvps.length?rsvps.slice(0,16).map(r=>
              <button type="button" key={r.id} onClick={goRsvp}>
                <PlayerAvatar name={r.display_name} image={nameAvatar(r.display_name)} size="small"/>
                <strong>{r.display_name}</strong>
                <small className={'pkr-dual-rsvp-'+r.status}>{r.status==='yes'?'Going':r.status==='maybe'?'Maybe':'Not coming'}</small>
              </button>):featured?<p className="pkr-dual-empty">RSVPs appear when players respond.</p>:null}
          </div>
        </section>
        <div className="pkr-dual-data-grid pkr-dual-live-tools">
          <section className="pkr-dual-data-card">
            <div className="pkr-dual-section-title"><h3><PkrGlyph name="settle"/> Quick Buy-in</h3><small>Host / co-host · player seat required</small></div>
            <div className="pkr-dual-banks">
              {[25,50,100].map(amount=><button type="button" key={amount} disabled={!canManageGames||!active}
                onClick={()=>goQuickBuyin(amount)} title={'Open the table with $'+amount+' selected, then choose a player'}>
                  {fmt(amount*100)}</button>)}
            </div>
            <p className="pkr-dual-help">Select an amount, then select a player at the table to confirm. No buy-in is recorded here.</p>
          </section>
          <section className="pkr-dual-data-card">
            <div className="pkr-dual-section-title"><h3><PkrGlyph name="members"/> RSVP & WhatsApp updates</h3><small>Live board</small></div>
            <p className="pkr-dual-help">Current attendance, arrival times, available seats and one-tap WhatsApp updates are in Game Night.</p>
            <button type="button" className="pkr-dual-wide-link" onClick={goGameNight}>Manage RSVPs →</button>
          </section>
        </div>
        <section className="pkr-dual-data-card pkr-dual-settlements">
          <div className="pkr-dual-section-title"><h3><PkrGlyph name="settle"/> Recent Settlements</h3><button onClick={goPayments}>View all ↗</button></div>
          {paidHistory.length?<div className="pkr-dual-settlement-grid">{paidHistory.map(({game,transfer})=>
            <button type="button" key={game.id+':'+transfer.id} onClick={()=>router.push(game.results_token?'/games/results/'+encodeURIComponent(game.results_token):'/games/'+encodeURIComponent(game.id))}>
              <PlayerAvatar name={transfer.from_name} size="small"/>
              <span><strong>{transfer.from_name}</strong><b className="pkr-dual-positive">{money(transfer.amount)} paid</b>
              <small>{transfer.paid_at?niceDate(transfer.paid_at):'Paid date not recorded'}</small></span>
            </button>)}</div>:<p className="pkr-dual-empty">No confirmed payments recorded in this room.</p>}
        </section>
      </>}
    </div>
  </section>
  </>;
}
