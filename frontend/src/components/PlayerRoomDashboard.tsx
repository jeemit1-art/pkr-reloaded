'use client';

import {useEffect,useMemo,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmt,fmtDate,fmtSign,type Event,type Game,type GameDetail,type LeaderboardEntry} from '@/lib/api';
import {isCurrentGame,isLiveGame} from '@/lib/game-status';
import {loadRoomTransfers,outstandingRoomTransfers,type RoomTransferLoad} from '@/lib/room-payment-schedule';
import {subscribeClubRefresh} from '@/lib/club-refresh';
import {isDuePayment,paymentBucket,paymentStateLabel,homePaymentQuery,type HomePaymentTarget} from '@/lib/payment-state';
import {verifiedHomePaymentAmounts} from '@/lib/home-payment-amounts';
import HomeAttentionPanel from '@/components/HomeAttentionPanel';
import DashboardInsightsPanel from '@/components/DashboardInsightsPanel';
import {profileHref} from '@/lib/player-profile';
import PlayerGameNightAccess from './PlayerGameNightAccess';
import PrivateClubPlayerHome from './PrivateClubPlayerHome';
import {useSharedDashboardLayout} from '@/lib/shared-dashboard-layout';
import PlayerSessionCard from '@/components/PlayerSessionCard';
import PlayerPerformance from '@/components/PlayerPerformance';
import ClubEngagementPanel from './ClubEngagementPanel';
import ClubExtrasPanel from './ClubExtrasPanel';
import RecordMetric from './RecordMetric';

type LedgerSnapshot={key:string;data:RoomTransferLoad|null;error:string;loading:boolean;updatedAt:Date|null};
type GameSnapshot={roomId:string;data:Game[]|null;error:string;loading:boolean;updatedAt:Date|null};
const emptyGames:Game[]=[];
const emptyLeaders:LeaderboardEntry[]=[];
const CLUB_TOOLS_AVAILABLE=process.env.NEXT_PUBLIC_PKR_CLUB_PLANNING_V1==='1'||
  process.env.NEXT_PUBLIC_PKR_CLUB_EXTRAS_V1==='1';

type Props={
  room:Event;games:Game[];history?:Game[];leaders?:LeaderboardEntry[];
  memberId?:string|null;memberName?:string|null;
  onMyProfile?:()=>void;showAllPayments?:boolean;paymentsOnly?:boolean;focused?:boolean;showDeviceStatus?:boolean;
};

function downloadCalendar(game:Game,room:Event){
  const utc=(date:Date)=>date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const escape=(value:string)=>value.replace(/\\/g,'\\\\').replace(/[,;]/g,(part)=>'\\'+part).replace(/\r?\n/g,'\\n');
  const start=new Date(game.scheduled_at*1000);
  const end=new Date(start.getTime()+4*60*60*1000);
  const body=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//PKR//Unified Player Dashboard//EN',
    'BEGIN:VEVENT','UID:'+escape(game.id)+'@mypkr.app','DTSTAMP:'+utc(new Date()),
    'DTSTART:'+utc(start),'DTEND:'+utc(end),'SUMMARY:'+escape(room.name+' — poker night'),
    'DESCRIPTION:'+escape('Open your authorised PKR account: '+window.location.origin+'/dashboard?room='+encodeURIComponent(room.id)),
    ...(game.location?['LOCATION:'+escape(game.location)]:[]),
    'END:VEVENT','END:VCALENDAR'
  ].join('\r\n')+'\r\n';
  const url=URL.createObjectURL(new Blob([body],{type:'text/calendar;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='PKR-poker-night.ics';link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function statusText(status:string|undefined,isPayer:boolean){
  if(status==='payer_claimed')return paymentStateLabel(status)+(isPayer?' · waiting for recipient':' · confirm receipt');
  return paymentStateLabel(status);
}

export default function PlayerRoomDashboard({
  room,games,history=emptyGames,leaders=emptyLeaders,memberId,memberName,onMyProfile,showAllPayments=false,paymentsOnly=false,focused=false,showDeviceStatus=false,
}:Props){
  const router=useRouter();
  const shared=useSharedDashboardLayout(paymentsOnly?'':room.id);
  const [ledgerSnapshot,setLedgerSnapshot]=useState<LedgerSnapshot|null>(null);
  const [gameSnapshot,setGameSnapshot]=useState<GameSnapshot|null>(null);
  const [paymentRefresh,setPaymentRefresh]=useState(0);
  const [gameRefresh,setGameRefresh]=useState(0);
  useEffect(()=>subscribeClubRefresh(()=>{setPaymentRefresh(n=>n+1);setGameRefresh(n=>n+1)}),[room.id,memberId]);
  const [shareNotice,setShareNotice]=useState('');
  const [clubToolsOpen,setClubToolsOpen]=useState(false);
  const ledgerKey=room.id+':'+(memberId||'');
  const currentLedger=ledgerSnapshot?.key===ledgerKey?ledgerSnapshot:null;
  const ledger=currentLedger?.data||null;
  const ledgerError=currentLedger?.error||'';
  const loadingPayments=!!memberId&&(!currentLedger||currentLedger.loading);
  const currentGameData=gameSnapshot?.roomId===room.id?gameSnapshot:null;
  const loadingGames=!paymentsOnly&&(!currentGameData||currentGameData.loading);
  const gameError=currentGameData?.error||'';
  const currentGames=useMemo(()=>gameError?[]:(currentGameData?.data||games).filter(game=>game.event_id===room.id),[gameError,currentGameData?.data,games,room.id]);
  useEffect(()=>{
    if(window.location.hash!=='#pkr-my-payments')return;
    // Payment panel is rendered after the selected player's room loads.
    const target=document.getElementById('pkr-my-payments');
    target?.scrollIntoView({block:'start'});
  },[room.id]);
  useEffect(()=>{
    const controller=new AbortController();
    const key=room.id+':'+(memberId||'');
    setLedgerSnapshot({key,data:null,error:'',loading:!!memberId,updatedAt:null});
    if(memberId)loadRoomTransfers(room.id,undefined,controller.signal)
      .then(data=>{if(!controller.signal.aborted)setLedgerSnapshot({key,data,error:'',loading:false,updatedAt:new Date()});})
      .catch(error=>{if(!controller.signal.aborted)setLedgerSnapshot({key,data:null,loading:false,updatedAt:null,
        error:error instanceof Error?error.message:'Payment records could not be loaded.'});});
    return()=>controller.abort();
  },[room.id,memberId,paymentRefresh]);
  useEffect(()=>{
    if(paymentsOnly)return;
    let active=true;
    setGameSnapshot(previous=>({roomId:room.id,data:previous?.roomId===room.id?previous.data:null,error:'',loading:true,updatedAt:null}));
    api.games.list(room.id).then(data=>{
      if(active)setGameSnapshot({roomId:room.id,data:data.filter(game=>game.event_id===room.id),error:'',loading:false,updatedAt:new Date()});
    }).catch(error=>{
      if(active)setGameSnapshot({roomId:room.id,data:null,loading:false,updatedAt:null,
        error:error instanceof Error?error.message:'Your games could not be loaded.'});
    });
    return()=>{active=false;};
  },[room.id,memberId,games,gameRefresh,paymentsOnly]);

  const upcoming=useMemo(()=>currentGames.filter(game=>isCurrentGame(game)).sort((a,b)=>{
    if(isLiveGame(a)!==isLiveGame(b))return isLiveGame(a)?-1:1;
    return a.scheduled_at-b.scheduled_at;
  }),[currentGames]);
  const next=upcoming[0]||null;
  const live=!!next&&isLiveGame(next);
  const [liveSnapshot,setLiveSnapshot]=useState<{scope:string;detail:GameDetail}|null>(null);
  const liveScope=room.id+':'+(memberId||'')+':'+(next?.id||'');
  useEffect(()=>{
    let active=true;setLiveSnapshot(null);
    if(!next||!live||!memberId||paymentsOnly)return;
    const refresh=()=>api.games.get(next.id).then(detail=>{
      if(!active)return;
      if(detail.id!==next.id||detail.event_id!==room.id||!isLiveGame(detail)||!Array.isArray(detail.players))throw Error('Live record does not match the selected club');
      setLiveSnapshot({scope:liveScope,detail});
    }).catch(()=>{if(active)setLiveSnapshot(null);});
    void refresh();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},30000);
    return()=>{active=false;window.clearInterval(timer);};
  },[liveScope,live,paymentsOnly,gameRefresh]);
  const liveDetail=liveSnapshot?.scope===liveScope&&live?liveSnapshot.detail:null;
  const liveSeats=liveDetail?liveDetail.players.filter(p=>Number.isInteger(p.seat_number)&&Number(p.seat_number)>0).length:null;
  const liveBuyins=liveDetail&&liveDetail.players.length&&liveDetail.players.every(p=>Number.isSafeInteger(p.buy_in_total)&&Number(p.buy_in_total)>=0)?liveDetail.players.reduce((n,p)=>n+Number(p.buy_in_total),0):null;
  const settled=useMemo(()=>[...new Map([...history,...currentGames].filter(game=>game.event_id===room.id)
    .map(game=>[game.id,game])).values()].filter(game=>game.status==='settled')
    .sort((a,b)=>b.scheduled_at-a.scheduled_at),[history,currentGames,room.id]);
  // Use authenticated IDs, not names that may match unrelated historical guests.
  const mine=useMemo(()=>memberId?(ledger?.records||[]).filter(item=>
    item.transfer.from===memberId||item.transfer.to===memberId):[],[ledger,memberId]);
  const pending=useMemo(()=>outstandingRoomTransfers(mine),[mine]);
  const owed=pending.filter(item=>item.transfer.from===memberId&&isDuePayment(item.transfer.status));
  const receiving=pending.filter(item=>item.transfer.to===memberId&&isDuePayment(item.transfer.status));
  const confirmations=pending.filter(item=>paymentBucket(item.transfer.status)==='confirmation');
  const confirmationCents=confirmations.reduce((sum,item)=>sum+item.transfer.amount,0);
  const owedCents=owed.reduce((sum,item)=>sum+item.transfer.amount,0);
  const receivingCents=receiving.reduce((sum,item)=>sum+item.transfer.amount,0);
  const visible=showAllPayments?mine.slice().sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at):pending.slice(0,4);
  const legacyPayments=mine.filter(item=>item.transfer.status==='legacy').length;
  const paymentsIncomplete=!!ledger?.unavailable.length||legacyPayments>0;
  const receiptsToConfirm=confirmations.filter(item=>item.transfer.to===memberId).length;
  const outstandingAmount=(cents:number)=>paymentsIncomplete?'—':fmt(cents);
  const ownResult=memberId?leaders.find(item=>item.user_id===memberId):undefined;
  const roomUrl='/events/'+encodeURIComponent(room.id);
  const goTab=(tab:string)=>router.push(roomUrl+'?tab='+tab);
  const goProfile=()=>onMyProfile?onMyProfile():router.push(roomUrl+'?tab=members&mine=profile');
  const goResults=()=>router.push('/results?room='+encodeURIComponent(room.id));
  const goPayments=()=>router.push('/payments?room='+encodeURIComponent(room.id)+'&paymentsScope=mine');
  const goPaymentGroup=(group:'pay'|'receive',status?:'payer_claimed')=>router.push('/payments?room='+encodeURIComponent(room.id)+'&paymentsScope=mine&paymentSection='+(status?'confirmations':'outstanding')+'&paymentGroup='+group+(status?'&paymentStatus='+status:''));
  const goPaymentHistory=()=>router.push('/payments?room='+encodeURIComponent(room.id)+'&payments=all&paymentsScope=mine');
  const openGame=(game:Game)=>router.push('/games/'+encodeURIComponent(game.id));
  const openResults=(game:Game)=>router.push(game.results_token
    ?'/games/results/'+encodeURIComponent(game.results_token)
    :'/games/'+encodeURIComponent(game.id));
  const goRsvp=()=>{if(next)router.push('/games/'+encodeURIComponent(next.id)+'/rsvp');};
  const shareRoom=async()=>{
    setShareNotice('');
    const url=window.location.origin+'/dashboard?room='+encodeURIComponent(room.id);
    try{
      if(navigator.share){
        await navigator.share({title:'PKR — '+room.name,text:'Open your private poker club',url});
      }else{
        await navigator.clipboard.writeText(url);
        setShareNotice('Member link copied. Only approved members can open this club.');
      }
    }catch(error:unknown){
      if(!(error instanceof Error)||error.name!=='AbortError')
        setShareNotice('Could not share the link from this device.');
    }
  };
  const goLive=()=>{if(next)router.push(live&&next.live_token
    ?'/games/live/'+encodeURIComponent(next.live_token)
    :'/games/'+encodeURIComponent(next.id));};

  const homeAttention=memberId?<HomeAttentionPanel showDeviceStatus={showDeviceStatus} layout={shared.layout} key={'attention:'+ledgerKey} scope={{roomId:room.id,memberId,role:'member'}} revision={paymentRefresh+gameRefresh} games={history} featured={next} onMyPayments={goPayments} onUpcomingGame={()=>next?goRsvp():goTab('games')} onRsvp={id=>router.push('/games/'+encodeURIComponent(id)+'/rsvp')} onPayment={target=>router.push(homePaymentQuery(room.id,target))} onInbox={()=>router.push('/dashboard?room='+encodeURIComponent(room.id)+'#my-invitations')} onChanged={()=>{setPaymentRefresh(v=>v+1);setGameRefresh(v=>v+1)}}/>:undefined;
 const insights=memberId?<DashboardInsightsPanel key={'insights:'+ledgerKey} scope={{roomId:room.id,memberId,role:'member'}} revision={paymentRefresh+gameRefresh} onPerformance={()=>router.push(profileHref(room.id,memberId))} onGame={id=>router.push('/games/'+encodeURIComponent(id))} onGames={()=>goTab('games')} onPayments={goPayments} onMembers={()=>goTab('members')} onClub={(id,target)=>router.push((target==='Payments'?'/payments?paymentsScope=mine&room=':'/dashboard?room=')+encodeURIComponent(id))}/>:undefined;
 const approvedHome=<PrivateClubPlayerHome attention={homeAttention} insights={insights} sharedLayout={shared.layout} room={room} next={next} liveSeats={liveSeats} liveBuyins={Number.isSafeInteger(liveBuyins)?fmt(liveBuyins as number):undefined} upcoming={upcoming.filter(g=>g.id!==next?.id&&!isLiveGame(g))} history={settled} onOpenRecord={id=>router.push('/games/'+encodeURIComponent(id))} paymentLabel={memberId&&ledger?outstandingAmount(owedCents):'—'} paymentCaption={ledgerError?'Records unavailable':!ledger?'Checking records…':paymentsIncomplete?'Partial history — review records':'Your outstanding payments'} loading={loadingGames} error={gameError||''} upcomingCount={upcoming.length}
      onGame={()=>next?openGame(next):goTab('games')} onLive={goLive} onRsvp={goRsvp}
      onCalendar={()=>router.push('/schedule?room='+encodeURIComponent(room.id))} onGames={()=>goTab('games')} onRefresh={()=>setGameRefresh(value=>value+1)}
      onResults={goResults} onPayments={goPayments} onMembers={()=>goTab('members')} personalAmounts={verifiedHomePaymentAmounts(ledger,room.id,memberId||'')} onPersonalPayment={(target:HomePaymentTarget)=>router.push(homePaymentQuery(room.id,target))}/>;
  if(focused&&!paymentsOnly)return <section data-testid="player-dashboard" aria-label="Player dashboard">{approvedHome}</section>;
  return <section className={'pkr-player-home pkr-game-night-player'+(paymentsOnly?' payments-only':'')}
    data-testid="player-dashboard" aria-label={paymentsOnly?'My payments':'Player dashboard'}>
    {!paymentsOnly&&approvedHome}

    {!paymentsOnly&&next&&['scheduled','lobby'].includes(next.status)&&<div id="pkr-player-rsvp">
      <PlayerGameNightAccess key={room.id+':'+next.id+':'+(memberId||'')} game={next} memberName={memberName||''}/>
    </div>}

    {!paymentsOnly&&next&&memberId&&<PlayerSessionCard key={room.id+':'+memberId+':'+next.id} game={next} roomId={room.id} memberId={memberId}/>}

    <section className="gn-player-payments gn-player-card" id="pkr-my-payments" aria-label="My settlement payments" aria-busy={loadingPayments}>
      <header className="gn-player-section-heading"><h3>My payments</h3>
        <button type="button" className="gn-player-text-button" onClick={goPayments}>View payments <span aria-hidden="true">›</span></button>
      </header>
      {!memberId?<p className="gn-player-muted">Sign in with your approved room account to see your payments.</p>:
        loadingPayments?<p className="gn-player-muted" role="status">Checking your recorded payments…</p>:
        ledgerError?<><p className="gn-player-warning" role="alert">{ledgerError}</p>
          <button type="button" className="gn-player-secondary" onClick={()=>setPaymentRefresh(value=>value+1)}>Retry payments</button></>:
        ledger?<>
          {paymentsIncomplete&&<p className="gn-player-warning" role="status">
            {!!ledger.unavailable.length&&'Some older game payments could not be checked. '}
            {legacyPayments>0&&legacyPayments+' historical '+(legacyPayments===1?'payment record needs':'payment records need')+' host review. '}
            Totals are withheld until historical payment evidence is verified.
          </p>}
          <div className="gn-player-balances">
            <button type="button" className="pkr-record-action" aria-label="View underlying records: To pay" onClick={()=>goPaymentGroup('pay')}><span>To pay</span><strong className={owedCents>0?'gn-player-loss':'gn-player-neutral'}>{outstandingAmount(owedCents)}</strong></button>
            <button type="button" className="pkr-record-action" aria-label="View underlying records: To receive" onClick={()=>goPaymentGroup('receive')}><span>To receive</span><strong className={receivingCents>0?'gn-player-gain':'gn-player-neutral'}>{outstandingAmount(receivingCents)}</strong></button>
          </div>
          <p>Awaiting confirmation: {outstandingAmount(confirmationCents)} · {confirmations.length} records. Reported non-receipt remains in amounts due.</p>
          {receiptsToConfirm>0&&<button type="button" className="gn-player-attention" onClick={()=>goPaymentGroup('receive','payer_claimed')}>
            <span>{receiptsToConfirm===1?'1 receipt needs your confirmation':receiptsToConfirm+' receipts need your confirmation'}</span><span aria-hidden="true">›</span>
          </button>}
          {visible.length?<div className="gn-player-payment-list">{visible.map(({game,transfer})=><button type="button"
            key={game.id+':'+transfer.id} onClick={()=>openResults(game)}>
            <span><strong>{transfer.from===memberId?'Pay '+transfer.to_name:'Receive from '+transfer.from_name}</strong>
              <small>{statusText(transfer.status,transfer.from===memberId)}</small><small>{transfer.from_name} → {transfer.to_name}</small>
              <small>{fmtDate(game.scheduled_at)}</small></span>
            <b className={transfer.amount===0||transfer.status==='paid'||transfer.status==='legacy'?'gn-player-neutral':transfer.from===memberId?'gn-player-loss':'gn-player-gain'}>{fmt(transfer.amount)}</b><span aria-hidden="true">›</span>
          </button>)}</div>:<p className="gn-player-muted">{paymentsIncomplete?'No outstanding payments found in the records checked.':
            showAllPayments?'No recorded payments are linked to your account.':'You have no outstanding payments.'}</p>}
          <div className="gn-player-payment-links">
            <button type="button" className="gn-player-text-button" onClick={goPaymentHistory}>My payment history</button>
            <button type="button" className="gn-player-text-button" disabled={loadingPayments} onClick={()=>setPaymentRefresh(value=>value+1)}>Refresh payments</button>
          </div>
          <p className="gn-player-payment-note">{!showAllPayments&&pending.length>visible.length?pending.length+' outstanding payments. ':''}
            Open a payment to mark it sent or confirm receipt when you are the verified payer or recipient. PKR does not transfer money.
          </p>
          {currentLedger?.updatedAt&&<p className="gn-player-updated">Updated {currentLedger.updatedAt.toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})}</p>}
        </>:null}
    </section>

    {!paymentsOnly&&<section className="gn-player-results gn-player-card" aria-label="My results">
      <header className="gn-player-section-heading"><h3>My results</h3>
        <button type="button" className="gn-player-text-button" onClick={goResults}>Standings <span aria-hidden="true">›</span></button>
      </header>
      {ownResult?<div className="gn-player-result-summary">
        <RecordMetric bare className="gn-player-result-record"
          request={{kind:'player',title:'My game history',roomId:room.id,playerId:memberId||undefined,playerName:ownResult.display_name}}>
          <strong className={ownResult.total_net>0?'gn-player-gain':ownResult.total_net<0?'gn-player-loss':'gn-player-neutral'}>{fmtSign(ownResult.total_net)}</strong>
          <span>Net across {ownResult.games_played} linked games</span>
        </RecordMetric>
        <RecordMetric bare className="gn-player-result-record gn-player-profitable-record"
          request={{kind:'player',title:'My profitable games',roomId:room.id,playerId:memberId||undefined,playerName:ownResult.display_name,filter:'profitable'}}>
          {ownResult.games_won} profitable games
        </RecordMetric>
      </div>:<p className="gn-player-muted">Your settled results will appear here once linked to your approved account.</p>}
      <div className="gn-player-recent">
        <h4>Recent completed games</h4>
        {settled.length?settled.slice(0,3).map(game=><button type="button" key={game.id} onClick={()=>openGame(game)}>
          <span>{fmtDate(game.scheduled_at)}</span><span>View results <span aria-hidden="true">›</span></span>
        </button>):<p className="gn-player-muted">Completed games will appear here.</p>}
        <button type="button" className="gn-player-text-button" onClick={()=>router.push('/results?room='+encodeURIComponent(room.id)+'&view=history')}>Game history</button>
      </div>
    </section>}

    {!paymentsOnly&&memberId&&ownResult&&<PlayerPerformance key={room.id+':'+memberId} roomId={room.id} memberId={memberId} leader={ownResult}/>}

    {!paymentsOnly&&<section className="gn-player-more" aria-label="Player tools and preferences">
      <h3>Quick links</h3>
      <div className="gn-player-more-list">
        {next&&!live&&<button type="button" onClick={()=>downloadCalendar(next,room)}><span>Add to calendar</span><span aria-hidden="true">›</span></button>}
        {next&&<button type="button" onClick={goRsvp}><span>Full RSVP board &amp; alert settings</span><span aria-hidden="true">›</span></button>}
        <button type="button" onClick={goProfile}><span>My profile</span><span aria-hidden="true">›</span></button>
        <button type="button" onClick={()=>void shareRoom()}><span>Share member link</span><span aria-hidden="true">›</span></button>
      </div>
      {shareNotice&&<p role="status" className="gn-player-muted">{shareNotice}</p>}
    </section>}
    {!paymentsOnly&&CLUB_TOOLS_AVAILABLE&&<section className="gn-player-club-tools" aria-label="Additional club tools">
      <button type="button" className="gn-player-club-toggle" aria-expanded={clubToolsOpen}
        aria-controls="pkr-player-club-extra-content" onClick={()=>setClubToolsOpen(open=>!open)}>
        <span><strong>Club planning &amp; extras</strong>
          <small>Vote on dates, check the waitlist, view league points and shared costs</small></span>
        <span aria-hidden="true">{clubToolsOpen?'−':'+'}</span>
      </button>
      {clubToolsOpen&&<div id="pkr-player-club-extra-content" className="gn-player-club-expanded">
        <ClubEngagementPanel eventId={room.id} game={next} isHost={false}/>
        <ClubExtrasPanel eventId={room.id} games={currentGames} isManager={false} isOwner={false} userId={memberId}/>
      </div>}
    </section>}
  </section>;
}
