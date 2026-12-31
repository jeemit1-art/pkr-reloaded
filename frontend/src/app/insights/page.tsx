'use client';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';

import {useEffect,useMemo,useState,useRef} from 'react';
import {useRouter,usePathname} from 'next/navigation';
import {api,fmt,fmtDate,fmtSign,type Event,type Game,type LeaderboardEntry,type Transfer} from '@/lib/api';
import {isCurrentGame,isUnfinishedGame} from '@/lib/game-status';
import {playerCountLabel} from '@/lib/game-player-count';
import {loadRoomTransfers} from '@/lib/room-payment-schedule';
import {samePaymentRecord} from '@/lib/payment-overview';
import {paymentStateLabel} from '@/lib/payment-state';
import {validCorrectionReason} from '@/lib/payment-history-contract';
import {paymentReview} from '@/lib/payment-review';
import {paymentAgeLabel} from '@/lib/payment-age';
import PaymentHistoryPanel from '@/lib/PaymentHistoryPanel';
import PlayerRoomDashboard from '@/components/PlayerRoomDashboard';
import {PokerClubStage} from '@/components/PokerClubStage';
import './settlement-filter.css';
import '../payments/payments.css';
import {buildPrivatePayment,normaliseWhatsappPhone,whatsappUrl,isShareablePayment} from '@/lib/whatsapp-sharing';
import {type PrivateGroupContact} from '@/lib/api';

type SettlementRow={game:Game;transfer:Transfer};
type SettlementView='transfers'|'balances'|'status';

export default function InsightsPage(){
 const router=useRouter();
 const paymentsFocus=usePathname()==='/payments';
 const [rooms,setRooms]=useState<Event[]>([]);
 const [myUserId,setMyUserId]=useState<string|null>(null);
 const [selected,setSelected]=useState('');
 const [loadingRooms,setLoadingRooms]=useState(true);
 const [loadingDetails,setLoadingDetails]=useState(false);
 const [error,setError]=useState('');
 const [games,setGames]=useState<Game[]>([]);
 const [leaders,setLeaders]=useState<LeaderboardEntry[]>([]);
 const [transfers,setTransfers]=useState<SettlementRow[]>([]);
 const [unavailableGames,setUnavailableGames]=useState<Game[]>([]);
 const [refreshLedger,setRefreshLedger]=useState(0);
 const [settlementView,setSettlementView]=useState<SettlementView>('transfers');
 const [paymentBusy,setPaymentBusy]=useState<string|null>(null);
 const [selectedTransfers,setSelectedTransfers]=useState<string[]>([]);
 const [paymentNotice,setPaymentNotice]=useState('');
 const paymentLock=useRef(false),paymentScope=useRef('');paymentScope.current=(myUserId||'')+':'+selected;
 const [contacts,setContacts]=useState<PrivateGroupContact[]>([]);
 const [transferPage,setTransferPage]=useState(0);
 const [period,setPeriod]=useState<'all'|'90d'>('all');
 const [paymentFilter,setPaymentFilter]=useState<'all'|'outstanding'|'paid'>('all');

 useEffect(()=>{let live=true;api.auth.me().then(user=>{if(live)setMyUserId(user.id);}).catch(()=>{});return()=>{live=false};},[]);
 useEffect(()=>{
  let live=true;
  api.events.list().then(r=>{if(!live)return;setRooms(r);
    let last='';try{last=localStorage.getItem('pkr_preferred_room')||''}catch{}
    const params=new URLSearchParams(window.location.search);
    const requestedRoom=params.get('room')||'';
    const requestedPayments=params.get('payments')||'all';
    setPaymentFilter(requestedPayments==='outstanding'||requestedPayments==='paid'?requestedPayments:'all');
    setSelected(r.find(x=>x.id===requestedRoom)?.id||
      r.find(x=>x.id===last)?.id||r.find(x=>x.status!=='ended')?.id||r[0]?.id||'');
  })
   .catch(e=>{if(live)setError(e.message||'Could not load rooms')})
   .finally(()=>{if(live)setLoadingRooms(false)});
  return()=>{live=false};
 },[]);

 useEffect(()=>{
  if(!selected)return;
  let live=true;
  setPaymentNotice('');setPaymentBusy(null);setTransferPage(0);setPeriod('all');setSelectedTransfers([]);
  setLoadingDetails(true);setError('');setGames([]);setLeaders([]);setTransfers([]);setUnavailableGames([]);setSettlementView('transfers');
  Promise.all([api.games.list(selected),api.events.leaderboard(selected)]).then(async ([g,l])=>{
   if(!live)return;
   setGames(g);setLeaders(l);
   // Same recorded transfers as the event dashboard; historic games without
   // a public results link are read through their saved authenticated record.
   const ledger=await loadRoomTransfers(selected,g);
   if(!live)return;
   setTransfers(ledger.records);
   setUnavailableGames(ledger.unavailable);
  }).catch(e=>{if(live)setError(e.message||'Could not load room insights')})
   .finally(()=>{if(live)setLoadingDetails(false)});
  return()=>{live=false};
 },[selected,refreshLedger]);

 const room=rooms.find(x=>x.id===selected);
 const canManagePayments=room?.role==='host'||room?.role==='cohost';
 useEffect(()=>{
   if(!selected||!paymentsFocus||!canManagePayments){setContacts([]);return}
   let live=true;
   api.events.phoneContacts(selected).then(result=>{if(live)setContacts(result.contacts||[])})
    .catch(()=>{if(live)setContacts([])});
   return()=>{live=false};
 },[selected,paymentsFocus,canManagePayments]);
 const played=games.filter(g=>g.status==='settled');
 const upcoming=games.filter(g=>isCurrentGame(g));
 const unfinished=games.filter(g=>isUnfinishedGame(g));
 const recent=played.slice().sort((a,b)=>b.scheduled_at-a.scheduled_at);
 const leadersByNet=leaders.slice().sort((a,b)=>b.total_net-a.total_net);
 const best=leadersByNet.find(p=>p.total_net>0);
 const maxNet=Math.max(1,...leaders.map(p=>Math.abs(p.total_net)));
 const filteredTransfers=period==='all'?transfers:transfers.filter(x=>x.game.scheduled_at>=Math.floor(Date.now()/1000)-90*86400);
 // Current outstanding counts exclude statuses not recorded as owed or paid.
 // Unreviewed statuses are still blocked from financial edits by the API.
 const outstanding=filteredTransfers.filter(t=>t.transfer.status!=='paid'&&t.transfer.status!=='legacy');
 const paid=filteredTransfers.filter(t=>t.transfer.status==='paid');
 const visibleTransfers=paymentFilter==='outstanding'
   ?outstanding:paymentFilter==='paid'?paid:filteredTransfers;
 const perPage=20;
 const pageCount=Math.max(1,Math.ceil(visibleTransfers.length/perPage));
 const page=Math.min(transferPage,pageCount-1);
 const pageTransfers=visibleTransfers.slice(page*perPage,(page+1)*perPage);
 const totalPending=outstanding.reduce((sum,row)=>sum+row.transfer.amount,0);
 const unresolvedForPeriod=unavailableGames.filter(game=>period==='all'||
   game.scheduled_at>=Math.floor(Date.now()/1000)-90*86400);
 const amountsIncomplete=unresolvedForPeriod.length>0||filteredTransfers.some(r=>r.transfer.status==='legacy');
 const pendingTotalText=amountsIncomplete?'—':fmt(totalPending);
 const peopleOwing=new Set(outstanding.map(t=>t.transfer.from)).size;
 const peopleReceiving=new Set(outstanding.map(t=>t.transfer.to)).size;
 const selectionKey=(row:SettlementRow)=>row.game.id+':'+row.transfer.id;
 const selectable=pageTransfers.filter(row=>row.transfer.id&&row.transfer.status!=='legacy');
 const selectedHere=selectable.filter(row=>selectedTransfers.includes(selectionKey(row)));
 async function checkCorrectionScope(scope:string,club:string){
  const [me,approved]=await Promise.all([api.auth.me(),api.events.list()]);
  if(paymentScope.current!==scope||scope!==me.id+':'+club||!approved.some(r=>r.id===club&&(r.role==='host'||r.role==='cohost')))throw Error('The verified account or club changed. Refresh and review.');
 }
 async function freshCorrectionRows(expected:SettlementRow[],club:string,scope:string){
  await checkCorrectionScope(scope,club);
  const ledger=await loadRoomTransfers(club);
  await checkCorrectionScope(scope,club);
  for(const row of expected)if(!ledger.records.some(r=>samePaymentRecord(row,r)))throw Error('A saved transfer changed. Refresh and review.');
  return ledger;
 }
 async function confirmSavedCorrections(expected:SettlementRow[],club:string,scope:string,status:'paid'|'owed'|'not_received'){
  await checkCorrectionScope(scope,club);
  const saved=await loadRoomTransfers(club);
  await checkCorrectionScope(scope,club);
  if(expected.some(row=>!saved.records.some(r=>samePaymentRecord({...row,transfer:{...row.transfer,status}},r)&&(status==='paid'?typeof r.transfer.paid_at==='number'&&r.transfer.paid_at>0:r.transfer.paid_at==null))))throw Error('The saved correction could not be verified.');
  setTransfers(saved.records);setUnavailableGames(saved.unavailable);
 }
 async function bulkPaymentStatus(status:'paid'|'owed'){
   if(!canManagePayments||paymentBusy||paymentLock.current||!selectedTransfers.length)return;
   const rows=transfers.filter(row=>row.transfer.id&&selectedTransfers.includes(selectionKey(row))&&row.transfer.status!=='legacy');
   if(rows.length!==selectedTransfers.length){setPaymentNotice('Selection changed. Refresh the settlement list and try again.');return}
   const expected=rows.filter(r=>r.transfer.status!==status);
   if(!expected.length)return;
   const reason=window.prompt('Administrative correction of '+expected.length+' original records to '+paymentStateLabel(status)+'. Enter the verified reason (no sensitive information).');
   if(!validCorrectionReason(reason))return;
   if(!window.confirm(expected.map(r=>r.transfer.from_name+' → '+r.transfer.to_name+' '+fmt(r.transfer.amount)+': '+paymentStateLabel(r.transfer.status)+' → '+paymentStateLabel(status)).join('\n')+'\nReason: '+reason.trim()+'\nThis changes records only. Confirm?'))return;
   const club=selected,scope=paymentScope.current;paymentLock.current=true;setPaymentBusy('bulk');setPaymentNotice('');
   try{
     await freshCorrectionRows(expected,club,scope);
     const groups=new Map<string,SettlementRow[]>();for(const row of expected)groups.set(row.game.id,[...(groups.get(row.game.id)||[]),row]);
     for(const [gameId,group] of groups)for(let start=0;start<group.length;start+=100){
       const batch=group.slice(start,start+100);await freshCorrectionRows(batch,club,scope);
       const result=await api.games.bulkTransferStatus(gameId,batch.map(r=>r.transfer.id!),status,reason.trim(),batch.map(r=>paymentReview(r.game,r.transfer)));
       if(!result.ok||result.updated!==batch.length||result.status!==status)throw Error('Bulk correction may be incomplete.');
     }
     await confirmSavedCorrections(expected,club,scope,status);setPaymentNotice(expected.length+' saved corrections verified.');setSelectedTransfers([]);
   }catch(e){if(paymentScope.current===scope){setPaymentNotice((e instanceof Error?e.message:'Correction could not be verified.')+' Review latest saved records before retrying.');setTransfers([]);setSelectedTransfers([]);setRefreshLedger(n=>n+1)}}
   finally{paymentLock.current=false;if(paymentScope.current===scope)setPaymentBusy(null)}
 }
 const balances=useMemo(()=>{
  const map=new Map<string,{name:string;net:number}>();
  for(const {transfer} of filteredTransfers){
   if(transfer.status==='paid'||transfer.status==='legacy')continue;
   const from=map.get(transfer.from)||{name:transfer.from_name,net:0};
   from.net-=transfer.amount;map.set(transfer.from,from);
   const to=map.get(transfer.to)||{name:transfer.to_name,net:0};
   to.net+=transfer.amount;map.set(transfer.to,to);
  }
  return [...map.entries()].map(([id,value])=>({id,...value})).filter(x=>x.net!==0).sort((a,b)=>b.net-a.net);
 },[filteredTransfers]);
 const months=useMemo(()=>{
  const today=new Date(),dates=Array.from({length:6},(_,i)=>{
   const d=new Date(today.getFullYear(),today.getMonth()-5+i,1);
   return {key:d.getFullYear()+'-'+d.getMonth(),label:d.toLocaleDateString('en-AU',{month:'short'}),count:0};
  });
  const index=new Map(dates.map((d,i)=>[d.key,i]));
  games.filter(g=>g.status==='settled').forEach(g=>{
   const d=new Date(g.scheduled_at*1000),i=index.get(d.getFullYear()+'-'+d.getMonth());
   if(i!==undefined)dates[i].count++;
  });
  return dates;
 },[games]);
 const maxMonth=Math.max(1,...months.map(x=>x.count));
 const roomUrl=(tab:string)=>'/events/'+encodeURIComponent(selected)+'?tab='+tab;
 useEffect(()=>{
   if(loadingRooms||loadingDetails||!rooms.length)return;
   if(window.location.hash==='#pkr-settlement'){
     const timeout=window.setTimeout(()=>document.getElementById('pkr-settlement')?.scrollIntoView({block:'start'}),100);
     return()=>window.clearTimeout(timeout);
   }
 },[loadingRooms,loadingDetails,rooms.length,selected]);
 async function setPaymentStatus(row:SettlementRow,status:'owed'|'paid'|'not_received'){
   if(!canManagePayments||paymentBusy||paymentLock.current||!row.transfer.id||row.game.status!=='settled'||row.transfer.status==='legacy'||row.transfer.status===status)return;
   const reason=window.prompt('Administrative correction: '+row.transfer.from_name+' → '+row.transfer.to_name+' ('+fmt(row.transfer.amount)+'). Current: '+paymentStateLabel(row.transfer.status)+' → Proposed: '+paymentStateLabel(status)+'. Enter verified reason (no sensitive information).');
   if(!validCorrectionReason(reason)||!window.confirm('Confirm saved administrative correction? '+paymentStateLabel(row.transfer.status)+' → '+paymentStateLabel(status)+'\nReason: '+reason.trim()+'\nNo money is transferred.'))return;
   const club=selected,scope=paymentScope.current;paymentLock.current=true;setPaymentBusy(selectionKey(row));setPaymentNotice('');
   try{
     await freshCorrectionRows([row],club,scope);
     const result=await api.games.setTransferStatus(row.game.id,row.transfer.id,status,reason.trim(),paymentReview(row.game,row.transfer));
     if(!result.ok)throw Error('Correction not acknowledged.');
     await confirmSavedCorrections([row],club,scope,status);setPaymentNotice('Verified saved administrative correction.');
   }catch(e){if(paymentScope.current===scope){setPaymentNotice((e instanceof Error?e.message:'Correction could not be verified.')+' Review latest saved records before retrying.');setTransfers([]);setRefreshLedger(n=>n+1)}}
   finally{paymentLock.current=false;if(paymentScope.current===scope)setPaymentBusy(null)}
 }
 async function sendPrivateReminder(row:SettlementRow){
   if(!paymentsFocus||!canManagePayments||!row.transfer.id||!row.game.results_token||!isShareablePayment(row.transfer.status)||
      row.game.status!=='settled'||paymentBusy)return;
   const targetId=row.transfer.status==='payer_claimed'?row.transfer.to:row.transfer.from;
   const contact=contacts.find(x=>x.status==='joined'&&x.user_id===targetId);
   const phone=normaliseWhatsappPhone(contact?.phone);
   const popup=phone?window.open('about:blank','_blank'):null;
   if(phone&&!popup){setPaymentNotice('Allow pop-ups or contact the player privately from the game results.');return}
   const key='reminder:'+row.game.id+':'+row.transfer.id;
   setPaymentBusy(key);setPaymentNotice('');
   try{
     const data=await api.games.results(row.game.results_token);
     const saved=data.transfers?.find(t=>t.id===row.transfer.id);
     if(data.game.status!=='settled'||data.game.event_id!==selected||data.game.variance!==0||
        !saved||saved.amount!==row.transfer.amount||saved.status!==row.transfer.status||
        !isShareablePayment(saved.status)){
       popup?.close();
       setPaymentNotice('Payment details have changed or are not reconciled. Refresh Payments before reminding.');
       setRefreshLedger(n=>n+1);return;
     }
     const link=window.location.origin+'/games/results/'+encodeURIComponent(row.game.results_token);
     const message=buildPrivatePayment({room:room?.name||'PKR poker room',
        date:fmtDate(data.game.scheduled_at),transfer:saved,gameUrl:link});
     if(popup&&phone){
       popup.location.replace(whatsappUrl(message,phone));
       setPaymentNotice('Private WhatsApp draft opened. Check the recipient and tap Send.');
     }else{
       await navigator.clipboard.writeText(message);
       setPaymentNotice('Private payment reminder copied. Send only to the intended payer or recipient.');
     }
   }catch(e){
     popup?.close();
     setPaymentNotice('Nothing was sent. '+(e instanceof Error?e.message:'Unable to verify this payment.'));
   }finally{setPaymentBusy(null)}
 }
 function openPaymentReminders(){
   setPaymentFilter('outstanding');setSettlementView('transfers');setTransferPage(0);
   const url=new URL(window.location.href);url.searchParams.set('payments','outstanding');
   window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
   window.requestAnimationFrame(()=>document.getElementById('pkr-settlement')?.scrollIntoView({behavior:'smooth',block:'start'}));
 }
 const reminderGame=outstanding[0]?.game||played[0]||null;
 return <main className={"pkr-vnext-insights pkr-casino pkr-insights-refresh"+(paymentsFocus?" pkr-payments-focus":"")} aria-label={paymentsFocus?"Payments and settlements":"Insights and settlement"}>
  {paymentsFocus&&<div className="pkr-payments-stage">
    <PokerClubStage kind="payments" title="Payments" subtitle={room?.role==='member'?
      'Your personal transfers, confirmations and outstanding payments.':
      'Every transfer accounted for. Every player settled.'}
      club={room?.name||'Your private club'}
      metrics={room?.role==='member'?[
        {label:'Settled games',value:played.length,request:{kind:'games',title:'Settled games',roomId:selected,filter:'settled'}},
        {label:'Your payment records',value:'Private ledger',onClick:()=>router.push('/payments?room='+encodeURIComponent(selected)+'&paymentsScope=mine&payments=all')}
      ]:[
        {label:'Outstanding recorded',value:pendingTotalText,request:{kind:'transfers',title:'Outstanding payments',roomId:selected,filter:'outstanding',period}},
        {label:'Awaiting payment',value:outstanding.length,request:{kind:'transfers',title:'Outstanding transfers',roomId:selected,filter:'outstanding',period}},
        {label:'Marked paid',value:paid.length,request:{kind:'transfers',title:'Paid transfers',roomId:selected,filter:'paid',period}}
      ]} />
  </div>}
  <header className={"pkr-vnext-insights-top"+(paymentsFocus?" pkr-payments-controls":"")}>
   {!paymentsFocus&&<div className="pkr-insights-intro"><span className="pkr-eyebrow"><PkrGlyph name="insights"/> Club reports</span>
     <h1>Detailed club reports</h1>
     <p>Review saved balances, game activity and player performance.</p>
   </div>}
   {paymentsFocus&&<div className="pkr-payments-controls-links">
     <span>PRIVATE CLUB LEDGER</span>
     <button type="button" className="pkr-primary-outline"
       onClick={()=>router.push('/results?room='+encodeURIComponent(selected))}>Results & history ↗</button>
   </div>}
   <div className="pkr-insights-selector"><label htmlFor="pkr-insights-room">Poker room</label>
    <select id="pkr-insights-room" value={selected} onChange={e=>{
      const next=e.target.value;setSelected(next);
      try{localStorage.setItem('pkr_preferred_room',next)}catch{}
      window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:next}));
      const url=new URL(window.location.href);url.searchParams.set('room',next);
      window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
    }} disabled={loadingRooms||!rooms.length}>
     {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
   </div>
  </header>
  {paymentsFocus&&canManagePayments&&<section className="pkr-payments-reminder-tools" aria-label="Payment reminder controls">
    <div><strong>Payment reminders</strong>
      <p>{outstanding.length?outstanding.length+' outstanding transfer'+(outstanding.length===1?'':'s')+' to follow up.':'No outstanding transfers recorded.'} WhatsApp reminders open as private drafts for you to send.</p>
    </div>
    <div className="pkr-payments-reminder-buttons">
      <button type="button" disabled={!outstanding.length||loadingDetails} onClick={openPaymentReminders}>
        Send private reminders ↗</button>
      <button type="button" disabled={!reminderGame||loadingDetails}
        title={reminderGame?'Open this settled game to manage automatic outstanding-payment reminders.':'Available after the first settled game is recorded.'}
        onClick={()=>{if(reminderGame)router.push('/games/'+encodeURIComponent(reminderGame.id));}}>
        Automatic 24-hour reminders ↗</button>
    </div>
  </section>}
  {error&&<p role="alert" className="pkr-insights-alert">{error}</p>}
  {loadingRooms?<p className="pkr-insights-loader" role="status">Loading your poker rooms…</p>:rooms.length===0?
   <section className="pkr-vnext-card"><h2>No poker rooms yet</h2><p>Create a room to start recording games and results.</p><button onClick={()=>router.push('/dashboard')}>Go to dashboard →</button></section>:
  <>
   {room?.role==='member' ? <PlayerRoomDashboard room={room} games={games} history={games}
      leaders={leaders} memberId={myUserId} showAllPayments paymentsOnly={paymentsFocus}/> : <>
   <section className="pkr-vnext-insights-stats pkr-insights-kpis" aria-label="Recorded poker room statistics">
    {!paymentsFocus&&<><div className="pkr-insights-kpi"><RecordMetric request={{kind:'games',title:"Games recorded",roomId:selected}}><span className="pkr-insights-kpi-icon"><PkrGlyph name="games" size={24}/></span><span className="pkr-insights-kpi-copy"><small>Games recorded</small><strong>{games.length}</strong><em>All game statuses</em></span></RecordMetric></div>
    <div className="pkr-insights-kpi"><RecordMetric request={{kind:'games',title:"Settled games",roomId:selected,filter:'settled'}}><span className="pkr-insights-kpi-icon gold"><PkrGlyph name="check" size={24}/></span><span className="pkr-insights-kpi-copy"><small>Settled games</small><strong>{played.length}</strong><em>Finalised results</em></span></RecordMetric></div>
    <div className="pkr-insights-kpi"><RecordMetric request={{kind:'members',title:"Room members",roomId:selected}}><span className="pkr-insights-kpi-icon"><PkrGlyph name="members" size={24}/></span><span className="pkr-insights-kpi-copy"><small>Room members</small><strong>{room?.member_count||0}</strong><em>In selected poker room</em></span></RecordMetric></div>
    <div className="pkr-insights-kpi"><RecordMetric request={best?{kind:'player',title:best.display_name+' — game history',roomId:selected,playerId:best.user_id,playerName:best.display_name}:{kind:'leaders',title:"Player results",roomId:selected}}><span className="pkr-insights-kpi-icon gold"><PkrGlyph name="trophy" size={24}/></span><span className="pkr-insights-kpi-copy"><small>Top net winner</small><strong className="pkr-insights-kpi-winner">{best?best.display_name:'—'}</strong><em>{best?fmtSign(best.total_net):'No positive net result yet'}</em></span></RecordMetric></div></>}
    <div className="pkr-insights-kpi"><RecordMetric request={{kind:'transfers',title:"Outstanding payments",roomId:selected,filter:'outstanding',period}}><span className="pkr-insights-kpi-icon"><PkrGlyph name="settle" size={24}/></span><span className="pkr-insights-kpi-copy"><small>Recorded outstanding</small><strong data-testid="current-outstanding">{pendingTotalText}</strong><em>{amountsIncomplete?'Total unverified':period==='all'?'All settled games':'Last 90 days'}</em></span></RecordMetric></div>
   </section>
   {loadingDetails&&<p className="pkr-insights-loader" role="status">Updating the recorded results and settlement information…</p>}
   <div className="pkr-insights-activity-grid">
    <section className="pkr-vnext-card pkr-insights-settlement" id="pkr-settlement">
     <div className="pkr-vnext-card-heading"><div><h2><PkrGlyph name="settle"/> Settlement Centre</h2><p>Review outstanding transfers and their recorded status.</p></div>
       <label style={{display:'grid',gap:5,color:'var(--ivory)',fontSize:12}}>Period
        <select aria-label="Settlement reporting period" value={period} onChange={e=>{setPeriod(e.target.value as 'all'|'90d');setTransferPage(0)}}
          style={{background:'var(--pkr-personal-accent-surface)',border:'1px solid var(--pkr-personal-accent-line)',color:'var(--pkr-personal-accent)',borderRadius:8,padding:'8px 11px'}}>
          <option value="all">All time</option><option value="90d">Last 90 days</option>
        </select></label>
      </div>
     <div className="pkr-settlement-record-filters" role="group" aria-label="Filter settlement payment schedule">
       {([
         ['outstanding','Outstanding',outstanding.length],
         ['all','All payments',filteredTransfers.length],
         ['paid','Paid',paid.length],
       ] as const).map(([value,label,count])=>(
         <button type="button" key={value}
           aria-pressed={paymentFilter===value}
           className={paymentFilter===value?'active':''}
           onClick={()=>{
             setPaymentFilter(value);setTransferPage(0);setSelectedTransfers([]);
             const url=new URL(window.location.href);url.searchParams.set('payments',value);
             window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
           }}>{label} <span>{count}</span></button>
       ))}
     </div>
     <div className="pkr-insights-settle-tabs" role="tablist" aria-label="Settlement views">
      {([['transfers','Who Pays Who'],['balances','Player Balances'],['status','Payment Status']] as const).map(([key,label])=>
       <button type="button" key={key} role="tab" aria-selected={settlementView===key} className={settlementView===key?'active':''} onClick={()=>setSettlementView(key)}>{label}</button>)}
     </div>
     
     {unresolvedForPeriod.length>0&&
       <details className="pkr-settlement-incomplete" data-testid="settlement-partial-note">
         <summary>
           <PkrGlyph name="warning"/> {unresolvedForPeriod.length} older settled game{unresolvedForPeriod.length===1?'':'s'} could not be checked.
           {paymentFilter==='paid'?' The Paid list may be incomplete.':' Payment totals may be incomplete.'}
           <span className="pkr-settlement-review-hint">Review records</span>
         </summary>
         <div className="pkr-settlement-incomplete-detail">
           <p>The saved settlement for these games was unavailable. PKR has not changed any payment status or assumed that a payment is outstanding.</p>
           <div className="pkr-settlement-incomplete-games">
             {unresolvedForPeriod.slice(0,6).map(game=>(
               <button type="button" key={game.id}
                 onClick={()=>router.push('/games/'+encodeURIComponent(game.id))}>
                 Review game · {fmtDate(game.scheduled_at)} →
               </button>
             ))}
             {unresolvedForPeriod.length>6&&<span>+{unresolvedForPeriod.length-6} more games</span>}
           </div>
           <button type="button" className="pkr-settlement-incomplete-retry"
             disabled={loadingDetails} onClick={()=>setRefreshLedger(n=>n+1)}>Retry loading saved records</button>
         </div>
       </details>}
     {paymentNotice&&<p className="pkr-insights-payment-notice" role="status">{paymentNotice}</p>}
     <p className="pkr-insights-payment-help">{canManagePayments?'Host / co-host: select a payment status below after checking the transfer.':'Payment status is read-only for members; ask the host or co-host to confirm receipt.'} PKR does not send or receive money.</p>
     {settlementView==='transfers'&&canManagePayments&&visibleTransfers.length>0&&
       <div className="pkr-insights-bulk-actions" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',margin:'12px 0'}}>
         <span style={{fontSize:12}}>{selectedTransfers.length} selected</span>
         <button type="button" className="btn btn-primary" disabled={paymentBusy!==null||!selectedTransfers.length}
           onClick={()=>void bulkPaymentStatus('paid')}>Mark selected paid</button>
         <button type="button" className="btn btn-outline" disabled={paymentBusy!==null||!selectedTransfers.length}
           onClick={()=>void bulkPaymentStatus('owed')}>Mark selected unpaid</button>
         <button type="button" disabled={paymentBusy!==null||!selectedTransfers.length}
           onClick={()=>setSelectedTransfers([])}>Clear selection</button>
       </div>}
     {settlementView==='transfers'&&
      (visibleTransfers.length?<div className="pkr-vnext-table-scroll"><table className="pkr-vnext-data-table"><thead><tr>
       {canManagePayments&&<th><input type="checkbox" aria-label="Select all visible settlement transfers"
          disabled={paymentBusy!==null||!selectable.length} checked={!!selectable.length&&selectedHere.length===selectable.length}
          onChange={e=>{
            const keys=selectable.map(selectionKey);
            setSelectedTransfers(prev=>e.target.checked?[...new Set([...prev,...keys])]:prev.filter(k=>!keys.includes(k)));
          }}/></th>}
       <th>From</th><th>To</th><th>Amount</th><th>Status</th><th>Action</th>
      </tr></thead><tbody>
       {pageTransfers.map((item,i)=><tr key={item.game.id+':'+(item.transfer.id||i)}>
        {canManagePayments&&<td>{item.transfer.id&&item.transfer.status!=='legacy'&&
          <input type="checkbox" aria-label={'Select settlement '+item.transfer.from_name+' to '+item.transfer.to_name}
            disabled={paymentBusy!==null}
            checked={selectedTransfers.includes(selectionKey(item))}
            onChange={e=>setSelectedTransfers(prev=>e.target.checked
              ?[...new Set([...prev,selectionKey(item)])]:prev.filter(k=>k!==selectionKey(item)))}/>}</td>}
        <td>{item.transfer.from_name}</td><td>{item.transfer.to_name}</td><td>{fmt(item.transfer.amount)}</td>
        <td>
          {canManagePayments&&item.transfer.id&&item.transfer.status!=='legacy'?
           <select className={'pkr-payment-status-select '+(item.transfer.status==='paid'?'paid':item.transfer.status==='not_received'?'not-received':'pending')}
             aria-label={'Payment status for '+item.transfer.from_name+' to '+item.transfer.to_name}
             value={item.transfer.status==='paid'?'paid':item.transfer.status==='not_received'?'not_received':item.transfer.status==='payer_claimed'?'payer_claimed':'owed'}
             disabled={paymentBusy!==null||loadingDetails}
             onChange={e=>void setPaymentStatus(item,e.target.value as 'owed'|'paid'|'not_received')}>
             <option value="owed">Pending</option><option value="paid">Paid</option><option value="not_received">Not received</option>
             <option value="payer_claimed" disabled>Sent · awaiting receipt</option>
           </select>
           :<span className={'pkr-vnext-status '+(item.transfer.status==='paid'?'paid':'pending')}>
             {item.transfer.status==='paid'?'Paid':item.transfer.status==='not_received'?'Not received':item.transfer.status==='payer_claimed'?'Sent · awaiting receipt':item.transfer.status==='legacy'?'Needs review':'Pending'}
           </span>}
          {paymentAgeLabel(item.game,item.transfer)&&<small style={{display:'block'}} data-testid="payment-age">{paymentAgeLabel(item.game,item.transfer)}</small>}
         </td>
        <td className="pkr-payment-row-actions"><button type="button" onClick={()=>router.push(item.game.results_token?'/games/results/'+encodeURIComponent(item.game.results_token):'/games/'+item.game.id)}>View results →</button>
         {item.transfer.id&&myUserId&&(canManagePayments||item.transfer.from===myUserId||item.transfer.to===myUserId)&&<PaymentHistoryPanel key={selected+':'+myUserId+':'+item.game.id+':'+item.transfer.id+':'+item.transfer.status} roomId={selected} memberId={myUserId} gameId={item.game.id} transferId={item.transfer.id}/>}
         {paymentsFocus&&canManagePayments&&!!item.transfer.id&&!!item.game.results_token&&item.game.status==='settled'&&isShareablePayment(item.transfer.status)&&
          <button type="button" disabled={paymentBusy!==null} onClick={()=>void sendPrivateReminder(item)}>
           {paymentBusy==='reminder:'+item.game.id+':'+item.transfer.id?'Verifying…':'Private reminder ↗'}
          </button>}</td>
       </tr>)}
      </tbody></table>
       {pageCount>1&&<div className="pkr-insights-pagination">
         <button type="button" disabled={page===0} onClick={()=>setTransferPage(n=>Math.max(0,n-1))}>Previous</button>
         <span>Page {page+1} of {pageCount} · {visibleTransfers.length} transfers</span>
         <button type="button" disabled={page===pageCount-1} onClick={()=>setTransferPage(n=>Math.min(pageCount-1,n+1))}>Next</button>
       </div>}
       </div>:<p className="pkr-vnext-empty">{paymentFilter==='outstanding'
         ?'No outstanding payments recorded for this room.':paymentFilter==='paid'
           ?'No paid transfers recorded for this period.':'No transfers recorded for this period.'}</p>)}
     {settlementView==='balances'&&
      (balances.length?<div className="pkr-insights-balance-list">{balances.map(p=><RecordMetric className="pkr-insights-balance-row" key={p.id} bare request={{kind:'transfers',title:p.name+' - outstanding transfers',roomId:selected,filter:'outstanding',playerId:p.id,period}}>
       <span className="pkr-insights-avatar">{p.name.slice(0,1).toUpperCase()}</span><strong>{p.name}</strong><small>{p.net<0?'To pay':'To receive'}</small>
       <b className={p.net<0?'pkr-vnext-negative':'pkr-vnext-positive'}>{fmt(Math.abs(p.net))}</b>
      </RecordMetric>)}</div>:<p className="pkr-vnext-empty">No outstanding player balances in the recorded transfers.</p>)}
     {settlementView==='status'&&<div className="pkr-insights-payment-summary">
      <div><RecordMetric request={{kind:'transfers',title:"Paid transfers",roomId:selected,filter:'paid',period}}><strong>{paid.length}</strong><span>Recorded as paid</span></RecordMetric></div>
      <div><RecordMetric request={{kind:'transfers',title:"Outstanding transfers",roomId:selected,filter:'outstanding',period}}><strong>{outstanding.length}</strong><span>Still outstanding</span></RecordMetric></div>
      <div><RecordMetric request={{kind:'transfers',title:"Outstanding amount",roomId:selected,filter:'outstanding',period}}><strong>{pendingTotalText}</strong><span>Current outstanding{amountsIncomplete?' · incomplete':''}</span></RecordMetric></div>
      
      <p>Payment statuses reflect the room's records. PKR does not send or receive money.</p>
     </div>}
    </section>
   </div>
   <details className="pkr-ledger-report-details" open={!paymentsFocus?true:undefined}>
    <summary><span><strong>{paymentsFocus?'Balance breakdown':'Club reports & performance'}</strong><small>{paymentsFocus?'Recorded payments and outstanding balances':'Balance summary, game trends, recent games and player results'}</small></span><PkrGlyph name="chevron-right" size={20}/></summary>
    <div className="pkr-ledger-report-content">
   <div className="pkr-insights-overview-grid">
    <section className="pkr-vnext-card pkr-insights-balance-summary">
     <div className="pkr-vnext-card-heading"><div><h2><PkrGlyph name="settle"/> Balance summary</h2><p>Recorded outstanding transfers across {period==='all'?'all settled games':'the last 90 days'}.</p></div>
      <button type="button" onClick={()=>document.getElementById('pkr-settlement')?.scrollIntoView({behavior:'smooth'})}>View details →</button>
     </div>
     <div className="pkr-insights-balance-tiles">
      <div><RecordMetric request={{kind:'transfers',title:"Players who owe",roomId:selected,filter:'owing',period}}><strong>{peopleOwing}</strong><span>Players owe</span><small>{pendingTotalText} outstanding recorded</small></RecordMetric></div>
      <div><RecordMetric request={{kind:'transfers',title:"Players to receive",roomId:selected,filter:'receiving',period}}><strong>{peopleReceiving}</strong><span>To receive</span><small>{pendingTotalText} due recorded</small></RecordMetric></div>
      <div><RecordMetric request={{kind:'transfers',title:"Paid transfers",roomId:selected,filter:'paid',period}}><strong>{paid.length}</strong><span>Transfers paid</span><small>Recorded as paid</small></RecordMetric></div>
      <div><RecordMetric request={{kind:'transfers',title:"Outstanding transfers",roomId:selected,filter:'outstanding',period}}><strong>{outstanding.length}</strong><span>Transfers pending</span><small>{outstanding.length?'To be followed up':amountsIncomplete?'Incomplete records':'No pending transfers'}</small></RecordMetric></div>
     </div>
    </section>
    {!paymentsFocus&&<section className="pkr-vnext-card pkr-insights-trend">
     <div className="pkr-vnext-card-heading"><div><h2><PkrGlyph name="insights"/> Game activity</h2><p>Settled games in the last six calendar months.</p></div><span>Last 6 months</span></div>
     <div className="pkr-vnext-bar-chart" role="group" aria-label="Settled games by month for the last six months">
      {months.map(month=><RecordMetric key={month.key} className="pkr-vnext-bar-column" bare request={{kind:'games',title:'Settled games - '+month.label,roomId:selected,filter:'settled',month:month.key}}><strong>{month.count}</strong><div><i style={{height:(month.count/maxMonth*100)+'%'}}/></div><span>{month.label}</span></RecordMetric>)}
     </div>
    </section>}
   </div>
   {!paymentsFocus&&<><div className="pkr-insights-activity-grid pkr-ledger-recent-grid">
    <section className="pkr-vnext-card pkr-insights-recent">
     <div className="pkr-vnext-card-heading"><h2><PkrGlyph name="history"/> Recent settled games</h2><button type="button" onClick={()=>router.push(roomUrl('history'))}>View all →</button></div>
     {recent.length?recent.slice(0,6).map(g=><button className="pkr-vnext-game-row" key={g.id} onClick={()=>router.push('/games/'+g.id)}>
      <span><strong>{fmtDate(g.scheduled_at)}</strong><small>{g.location||room?.name||'Poker game'} · {playerCountLabel(g.player_count)}</small></span>
      <span className="pkr-vnext-status paid"><PkrGlyph name="check" size={14}/> Settled</span>
     </button>):<p className="pkr-vnext-empty">No completed settlements yet.</p>}
    </section>
   </div>
   <div className="pkr-insights-players-grid">
    <section className="pkr-vnext-card pkr-insights-players">
     <div className="pkr-vnext-card-heading"><div><h2>▥ Player performance</h2><p>All {leaders.length} players with settled results in this room. Members without a settled game are not ranked.</p></div><button type="button" onClick={()=>router.push(roomUrl('leaderboard'))}>All players →</button></div>
     {leaders.length?<><div className="pkr-vnext-table-scroll"><table className="pkr-vnext-data-table"><thead><tr><th>Player</th><th>Games</th><th>Profitable</th><th>Profitable %</th><th>Net result</th></tr></thead>
      <tbody>{leadersByNet.map((p,i)=><tr key={p.user_id}><td><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}><span className="pkr-insights-player-name"><span className="pkr-insights-rank">{i+1}</span>{p.display_name}</span></RecordMetric></td>
       <td><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}>{p.games_played}</RecordMetric></td><td><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name,filter:'profitable'}}>{p.games_won}</RecordMetric></td><td><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}>{p.games_played?Math.round(p.games_won/p.games_played*100)+'%':'—'}</RecordMetric></td>
       <td className={p.total_net>=0?'pkr-vnext-positive':'pkr-vnext-negative'}><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}>{fmtSign(p.total_net)}</RecordMetric></td></tr>)}</tbody>
     </table></div>
       <div className="pkr-insights-player-mobile-list" role="list" aria-label="All recorded player performance">
        {leadersByNet.map((p,i)=><div role="listitem" className="pkr-insights-player-mobile-row" key={p.user_id||p.display_name}><RecordMetric request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}>
         <span className="pkr-insights-rank" aria-label={'Rank '+(i+1)}>{i+1}</span>
         <span className="pkr-insights-player-mobile-info"><strong>{p.display_name}</strong><small>{p.games_played} games · {p.games_won} profitable · {p.games_played?Math.round(p.games_won/p.games_played*100):0}%</small><em className="pkr-insights-history-hint">View game history ›</em></span>
         <strong className={p.total_net>=0?'pkr-vnext-positive':'pkr-vnext-negative'}>{fmtSign(p.total_net)}</strong>
        </RecordMetric></div>)}
       </div></>:<p className="pkr-vnext-empty">Player results appear after a game is settled.</p>}
    </section>
    <section className="pkr-vnext-card pkr-insights-results">
     <div className="pkr-vnext-card-heading"><h2><PkrGlyph name="insights"/> Player net results</h2><span>All {leaders.length} recorded players · lifetime in this room</span></div>
     {leaders.length?<div className="pkr-vnext-performance">{leadersByNet.map(p=><RecordMetric className="pkr-vnext-performance-row" key={p.user_id} bare request={{kind:'player',title:p.display_name+' — game history',roomId:selected,playerId:p.user_id,playerName:p.display_name}}>
      <span>{p.display_name}</span><div><i className={p.total_net<0?'loss':'gain'} style={{width:(Math.max(3,Math.abs(p.total_net)/maxNet*100))+'%'}}/></div>
      <strong className={p.total_net>=0?'pkr-vnext-positive':'pkr-vnext-negative'}>{fmtSign(p.total_net)}</strong>
     </RecordMetric>)}</div>:<p className="pkr-vnext-empty">No settled player results recorded yet.</p>}
    </section>
   </div></>}
    </div>
   </details>
   {!paymentsFocus&&(upcoming.length>0||unfinished.length>0)&&<p className="pkr-insights-upcoming-note">
     {upcoming.length} upcoming/live and {unfinished.length} unfinished game{unfinished.length===1?'':'s'} are excluded from settled results.
    </p>}
  </>}
  </>}
 </main>;
}
