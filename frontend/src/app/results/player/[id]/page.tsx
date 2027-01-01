'use client';
import SectionStrip from '@/components/SectionStrip';
import {directoryReturnHref} from '@/lib/directory-return';
import {gamePaymentHref} from '@/lib/payment-workspace-route';
import {Suspense,useEffect,useMemo,useState} from 'react';
import {useParams,useRouter,useSearchParams} from 'next/navigation';
import {fmt,fmtDate,fmtSign} from '@/lib/api';
import {loadPlayerProfile,loadProfilePayments,paymentTotals,profileTotals,profileMonths,playerMonth,type PlayerProfileData,type ProfilePayments,type ProfileRecord} from '@/lib/player-profile';
import {paymentLabel} from '@/lib/record-details';
import {resultSettlementNote} from '@/lib/player-financial-view';
import RoomPlayerAvatar,{useRoomPlayerAvatarSources} from '@/components/RoomPlayerAvatar';
import {WorkspaceAction,WorkspaceEmpty,WorkspaceSection} from '@/components/ProductWorkspace';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import PlayerTrend,{filterPeriod,PeriodControl,type Period} from '@/components/PlayerTrend';
import styles from '@/components/ProductWorkspace.module.css';
type View='overview'|'history'|'financials'|'settlements';
const money=(n:number|null,signed=false)=>n===null?'—':signed?fmtSign(n):fmt(n);
const tone=(n:number|null)=>n!==null&&n>0?'gain':n!==null&&n<0?'loss':'neutral';
function Metric({label,value,detail,tone:colour='neutral',onClick}:{label:string;value:string|number;detail?:string;tone?:string;onClick?:()=>void}){
 const inner=<><small>{label}</small><strong data-tone={colour}>{value}</strong>{detail&&<span>{detail}</span>}</>;
 return onClick?<button type="button" className="v5-profile-metric" onClick={onClick}>{inner}</button>:<div className="v5-profile-metric">{inner}</div>;
}
export default function Page(){return <Suspense fallback={<main className="pkr-primary-page"><p role="status">Loading player profile…</p></main>}><ProfileRoute/></Suspense>;}
function ProfileRoute(){
 const params=useParams(),query=useSearchParams(),router=useRouter();
 const id=typeof params.id==='string'?params.id:'',roomId=query.get('room')||'',back=query.get('from')==='account'?'/account?room='+encodeURIComponent(roomId)+'#settings-my-profile':query.get('from')==='players'?'/events/'+encodeURIComponent(roomId)+'?tab=members':'/results?room='+encodeURIComponent(roomId);
 const [data,setData]=useState<PlayerProfileData|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[view,setView]=useState<View>('overview');
 const [period,setPeriod]=useState<Period>('all'),[search,setSearch]=useState(''),[month,setMonth]=useState(''),[limit,setLimit]=useState(25);
 const [payments,setPayments]=useState<ProfilePayments|null>(null),[paymentError,setPaymentError]=useState(''),[paymentRetry,setPaymentRetry]=useState(0);
 const avatarSources=useRoomPlayerAvatarSources(data?.roomId===roomId?roomId:'');
 useEffect(()=>{
  const controller=new AbortController();setData(null);setError('');setPayments(null);setPaymentError('');setView(query.get('view')==='history'?'history':query.get('view')==='financials'?'financials':query.get('view')==='settlements'?'settlements':'overview');setPeriod(query.get('period')==='30'?'30':query.get('period')==='90'?'90':'all');setMonth(query.get('month')||'');setSearch('');setLimit(25);
  loadPlayerProfile(roomId,id,controller.signal).then(d=>{if(!controller.signal.aborted)setData(d)}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Player records unavailable.')});
  return()=>controller.abort();
 },[roomId,id,retry]);
 const current=data?.roomId===roomId&&(id==='me'?data.playerId===data.viewerId:data.playerId===id)?data:null;
 useEffect(()=>{if(current&&view==='settlements'&&!current.canReviewPayments)setView('overview')},[current,view]);
 useEffect(()=>{
  if(view!=='settlements'||!current?.canReviewPayments)return;
  const controller=new AbortController();setPayments(null);setPaymentError('');
  loadProfilePayments(current,controller.signal).then(v=>{if(!controller.signal.aborted)setPayments(v)}).catch(e=>{if(!controller.signal.aborted)setPaymentError(e instanceof Error?e.message:'Payments unavailable.')});
  return()=>controller.abort();
 },[current,view,paymentRetry]);
 const filtered=useMemo(()=>current?filterPeriod(current.rows,period):[],[current,period]);
 const totals=profileTotals(filtered,!!current?.complete);
 const history=filtered.filter(r=>(!month||playerMonth(r.game.scheduled_at)===month)&&(!search.trim()||[fmtDate(r.game.scheduled_at),r.game.location||'',fmtSign(r.net)].join(' ').toLowerCase().includes(search.trim().toLowerCase())));
 const pt=payments&&current?paymentTotals(payments,current.playerId):null;
 function changeView(next:View){setView(next);setMonth('');setSearch('');setLimit(25);}
 function openMonth(label:string){setMonth(label);setView('history');setLimit(25);}
 function openGame(row:ProfileRecord){router.push('/games/'+encodeURIComponent(row.game.id));}
 function exportRecords(){
  if(!current?.complete||!current.canExport)return;
  // Escape CSV formula prefixes even if a saved venue was user-entered.
  const quote=(v:unknown)=>{let s=String(v??'');if(/^[=+@\t\r-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const lines=[['Game ID','Date (Brisbane)','Venue','Buy-in count','Buy-ins (AUD)','Cash-out (AUD)','Net result (AUD)'],
   ...filtered.map(r=>[r.game.id,fmtDate(r.game.scheduled_at),r.game.location||'',r.buyInCount??'',r.buyIn===null?'':r.buyIn/100,r.cashOut===null?'':r.cashOut/100,r.net/100])];
  const url=URL.createObjectURL(new Blob([lines.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='PKR-player-records.csv';link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 }
 return <main className="pkr-primary-page v5-reference v5-player-profile" aria-label="Player profile"><div className={'pkr-primary-page-inner '+styles.root} data-workspace="player-profile">
  <div className={styles.actions}><WorkspaceAction kind="quiet" onClick={()=>{const origin=current&&query.get('from')==='players'?directoryReturnHref(current.viewerId,roomId,current.playerId):null;if(origin)router.push(origin,{scroll:false});else router.push(back)}}>‹ Back to {query.get('from')==='account'?'My profile':query.get('from')==='players'?'Players':'Results'}</WorkspaceAction></div>
  {!current?<div>{error?<div role="alert" className={styles.notice}><span>{error}</span><WorkspaceAction onClick={()=>setRetry(v=>v+1)}>Try again</WorkspaceAction></div>:<p role="status">Checking player and saved records…</p>}</div>:<>
   <header className="v5-owned-profile-banner profile-banner" data-pkr-v5-owned="profile-banner">
    <div className="profile-head"><RoomPlayerAvatar player={{user_id:current.playerId,display_name:current.name,identity_review_required:current.leader?.identity_review_required}} sources={avatarSources} className="profile-avatar"/>
     <div><span className="rank-pill"><PkrGlyph name="trophy" size={13}/> {current.rank===null?'Rank unavailable':'Rank #'+current.rank} · All time</span><h1>{current.name}</h1><p>{current.member?.role==='host'?'Host':current.member?.role==='cohost'?'Co-host':current.member?'Player':'Historical player'} · {current.roomName}</p></div>
    </div>
    <div className="profile-hero-net"><small>Recorded net result</small><strong data-tone={tone(totals.net)}>{money(totals.net,true)}</strong><span>{period==='all'?'All time':period+' days'} · {filtered.length} verified games</span></div>
   </header>
   <SectionStrip className="v5-owned-profile-tabs" data-pkr-v5-owned="profile-tabs" aria-label="Player profile sections">
    {(['overview','history','financials','settlements'] as View[]).filter(x=>x!=='settlements'||current.canReviewPayments).map(x=><button key={x} type="button" aria-current={view===x?'page':undefined} onClick={()=>changeView(x)}>{x==='overview'?'Overview':x==='history'?'Game history':x==='financials'?'Financials':'Settlements'}</button>)}
   </SectionStrip>
   {view!=='settlements'&&<div className="v5-owned-period-row" data-pkr-v5-owned="profile-period"><span>{period==='all'?'All time':period+' days'} · Linked saved records</span><PeriodControl period={period} onChange={p=>{setPeriod(p);setMonth('');setLimit(25)}}/></div>}
   {current.warning&&<p role="status" className={styles.notice}>{current.warning}</p>}
   {view==='overview'&&<>
    <div className="v5-owned-profile-metrics player-metric-grid" data-pkr-v5-owned="profile-metrics" aria-label="Saved player metrics">
     <Metric label="Games played" value={current.complete?filtered.length:'—'} detail="All saved games" onClick={()=>changeView('history')}/>
     <Metric label="Profitable games" value={totals.profitable===null||!filtered.length?'—':Math.round(totals.profitable/filtered.length*100)+'%'} detail={totals.profitable===null?'Unavailable':totals.profitable+' positive games'} onClick={()=>changeView('history')}/>
     <Metric label="Total buy-ins" value={money(totals.buyIn)} detail={totals.buyInCount===null?'Entries unavailable':totals.buyInCount+' entries'} onClick={()=>changeView('financials')}/>
     <Metric label="Total cash-outs" value={money(totals.cashOut)} detail="Saved cash-out records" onClick={()=>changeView('financials')}/>
     <Metric label="Average net / game" value={money(totals.average,true)} tone={tone(totals.average)} detail="Open game breakdown" onClick={()=>changeView('history')}/>
     <Metric label="Biggest win" value={money(totals.best,true)} tone={tone(totals.best)} detail="View saved games" onClick={()=>changeView('history')}/>
     <Metric label="Biggest loss" value={money(totals.worst,true)} tone={tone(totals.worst)} detail="View saved games" onClick={()=>changeView('history')}/>
     <Metric label="Break-even games" value={totals.even??'—'} detail="Open matching records" onClick={()=>changeView('history')}/>
    </div>
    <div className="v5-profile-columns">
     <PlayerTrend rows={current.rows} complete={current.complete} period={period} onChange={setPeriod} onMonth={openMonth} showPeriod={false}/>
     <section className="v5-owned-profile-activity" data-pkr-v5-owned="profile-activity"><header><h2>Player activity</h2><p>Linked club records</p></header><div className="profile-activity-list">
      <div><span>Club membership</span><strong>{current.member?.role==='host'?'Host':current.member?.role==='cohost'?'Co-host':current.member?'Player':'Historical player'}</strong></div>
      <div><span>Last played</span><strong>{current.leader?.last_played?fmtDate(current.leader.last_played):'No linked game'}</strong></div>
      <div><span>All-time games</span><strong>{current.complete?current.rows.length:'—'}</strong></div>
      <div><span>Profitable games</span><strong data-tone="gain">{totals.profitable??'—'}</strong></div>
      <div><span>Loss-making games</span><strong data-tone="loss">{totals.losses??'—'}</strong></div>
      <button type="button" onClick={()=>changeView('financials')}><span>Financial breakdown</span><PkrGlyph name="chevron-right" size={16}/></button>
      {current.canReviewPayments&&<button type="button" onClick={()=>changeView('settlements')}><span>Settlement records</span><PkrGlyph name="chevron-right" size={16}/></button>}
     </div></section>
    </div>
    <section className="v5-owned-profile-recent" data-pkr-v5-owned="profile-recent"><header><div><h2>Recent game records</h2><p>Select a session to inspect its saved figures</p></div><button type="button" className="link-action" onClick={()=>changeView('history')}>All history <PkrGlyph name="chevron-right" size={16}/></button></header>
     {filtered.slice().sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at).slice(0,4).map(row=><button type="button" key={row.game.id} className="profile-record" onClick={()=>openGame(row)}><span><strong>{fmtDate(row.game.scheduled_at)}</strong><small>{row.game.location||'Venue not recorded'}</small></span><span><small>Buy-ins</small><strong>{money(row.buyIn)}</strong></span><span><small>Cash-out</small><strong>{money(row.cashOut)}</strong></span><span><small>Net</small><strong data-tone={tone(row.net)}>{money(row.net,true)}</strong></span><PkrGlyph name="chevron-right" size={16}/></button>)}{!filtered.length&&<p>No saved records in this period.</p>}
    </section>
   </>}
   {view==='financials'&&<>
    <div className={styles.sectionHead}><h2 className={styles.sectionTitle}>Recorded game financials</h2></div>
    <div className="v5-owned-profile-metrics" data-pkr-v5-owned="profile-metrics">
     <Metric label="Total buy-ins" value={money(totals.buyIn)} onClick={()=>changeView('history')}/><Metric label="Cash-outs" value={money(totals.cashOut)} onClick={()=>changeView('history')}/>
     <Metric label="Net result" value={money(totals.net,true)} tone={tone(totals.net)} onClick={()=>changeView('history')}/><Metric label="Buy-in count" value={totals.buyInCount??'—'} onClick={()=>changeView('history')}/>
    </div>
    {filtered.some(r=>r.derivedBuyIn)&&<p className={styles.meta}>Some total buy-ins are derived exactly from saved cash-out less net. Individual deposit amounts are not estimated.</p>}
    <WorkspaceSection title="Monthly breakdown" detail="Select a month to view its games">
     {profileMonths(filtered).map(group=><button key={group.label} type="button" className={styles.financeRow} onClick={()=>openMonth(group.label)}>
       <span><strong>{group.label}</strong><small>{group.items.length} verified games</small></span><span><small>Buy-ins</small><strong>{money(group.totals.buyIn)}</strong></span><span><small>Cash-outs</small><strong>{money(group.totals.cashOut)}</strong></span><span><small>Recorded net</small><strong data-tone={tone(group.totals.net)}>{money(group.totals.net,true)}</strong></span><PkrGlyph name="chevron-right" size={17}/>
     </button>)}
     {!filtered.length&&<WorkspaceEmpty title="No saved financial records" description="Verified results will appear here after a linked game is settled."/>}
     {!current.complete&&<p className={styles.meta}>Monthly rows reflect available verified records only; they are not complete period totals.</p>}
    </WorkspaceSection>
   </>}
   {view==='history'&&<WorkspaceSection title="Individual game records" detail={history.length+' records'}>
    <div className={styles.profileFilters}><label>Find a saved game<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setLimit(25)}} placeholder="Date, venue or result"/></label>
     <label>Month<select value={month} onChange={e=>{setMonth(e.target.value);setLimit(25)}}><option value="">All months</option>{profileMonths(filtered).map(g=><option key={g.label}>{g.label}</option>)}</select></label>
     {current.canExport&&<WorkspaceAction disabled={!current.complete||!filtered.length} onClick={exportRecords}>Export selected period CSV</WorkspaceAction>}
    </div>
    {history.slice(0,limit).map(row=><button key={row.game.id} type="button" className={styles.financeRow} onClick={()=>openGame(row)}>
     <span><strong>{fmtDate(row.game.scheduled_at)}</strong><small>{row.game.location||'Venue not recorded'} · {row.buyInCount??'—'} buy-ins</small></span><span><small>Buy-ins</small><strong>{money(row.buyIn)}</strong></span><span><small>Cash-out</small><strong>{money(row.cashOut)}</strong></span><span><small>Net</small><strong data-tone={tone(row.net)}>{money(row.net,true)}</strong></span><PkrGlyph name="chevron-right" size={17}/>
    </button>)}
    {!history.length&&<WorkspaceEmpty title="No matching games" description="Try a different month or search."/>}
    {history.length>limit&&<WorkspaceAction onClick={()=>setLimit(x=>x+25)}>Show more games</WorkspaceAction>}
    <RecordMetric bare className={styles.quiet} request={{kind:'player',title:current.name+' — original game history',roomId:current.roomId,playerId:current.playerId,playerName:current.name}}>Open original underlying records</RecordMetric>
   </WorkspaceSection>}
   {view==='settlements'&&current.canReviewPayments&&<WorkspaceSection title="Settlement records" detail="Separate from poker results"><p className={styles.meta}>{resultSettlementNote}</p>
    {paymentError?<div role="alert" className={styles.notice}>{paymentError}<WorkspaceAction onClick={()=>setPaymentRetry(x=>x+1)}>Retry</WorkspaceAction></div>:!payments||!pt?<p role="status">Checking saved payment records…</p>:<>
     {payments.warning&&<p role="status" className={styles.notice}>{payments.warning} Complete totals are withheld.</p>}
     <div className="v5-owned-profile-metrics" data-pkr-v5-owned="profile-metrics">
      <Metric label="To pay" value={money(pt.toPay)}/><Metric label="To receive" value={money(pt.toReceive)}/><Metric label="Awaiting confirmation" value={money(pt.awaiting)}/><Metric label="Reported not received (included in due)" value={money(pt.disputed)}/><Metric label="Paid" value={money(pt.paid)}/><Metric label="Received" value={money(pt.received)}/>
     </div>
     {payments.rows.slice(0,limit).map(({game,transfer:t},i)=><button key={game.id+':'+(t.id||i)} type="button" className={styles.financeRow} onClick={()=>router.push(gamePaymentHref(roomId,game.id,current.viewerId!==current.playerId,t.id||undefined,current.playerId))}>
      <span><strong>{t.from===current.playerId?'To '+t.to_name:'From '+t.from_name}</strong><small>{fmtDate(game.scheduled_at)}</small><small>Game {game.id} · Transfer {t.id}</small></span><span><small>Payment status</small><strong>{paymentLabel(t)}</strong></span><span><small>Amount</small><strong data-tone={t.from===current.playerId?'loss':'gain'}>{fmt(t.amount)}</strong></span><PkrGlyph name="chevron-right" size={17}/>
     </button>)}
     {!payments.rows.length&&<WorkspaceEmpty title="No verified transfer records" description="Payments appear here only from the saved settlement ledger."/>}
     {payments.rows.length>limit&&<WorkspaceAction onClick={()=>setLimit(v=>v+25)}>Show more transfers</WorkspaceAction>}
     <WorkspaceAction onClick={()=>router.push(gamePaymentHref(roomId,'',current.viewerId!==current.playerId,undefined,current.playerId))}>Open payment workspace</WorkspaceAction>
    </>}
   </WorkspaceSection>}
   <p className={styles.meta}>{resultSettlementNote} Saved records only. No money moves through this profile. Missing values are not treated as zero.</p>
  </>}
 </div></main>;
}
