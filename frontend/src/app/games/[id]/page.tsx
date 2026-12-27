"use client";
import RecordMetric from '@/components/RecordMetric';
import AppDialog from '@/components/AppDialog';
import GroupResultsShareDialog from '@/components/GroupResultsShareDialog';
import GameRecap from '@/components/GameRecap';
import PkrGlyph from '@/components/PkrGlyph';
import StartGameButton from '@/components/StartGameButton';
import GameHubWorkspace,{type HubView} from '@/components/GameHubWorkspace';
import {hubTotals} from '@/lib/game-hub';
import {useGameHostRole} from '@/lib/use-game-host-role';

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api, fmtDate, fmt, fmtSign, type RsvpBoardData } from "@/lib/api";
import {rsvpChoiceLabel} from '@/lib/rsvp-choices';
import {loadRecordDetail,type RecordDetail,type RecordRequest} from '@/lib/record-details';
import {isUnfinishedGame,isLiveGame,gameStatusLabel} from '@/lib/game-status';

export default function GamePage() {
  const params = useParams();
  const router = useRouter();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) as string;

  const [game,    setGame]    = useState<any>(null);
  const {isHost,roleError,retryRole}=useGameHostRole(game?.id===id?game.event_id:undefined);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<'cancel'|'delete'|'unsettle'|null>(null);
  const [acting,  setActing]  = useState(false);
  const [settlementControl,setSettlementControl]=useState<{enabled:boolean;reminders_enabled:boolean;last_broadcast_at:number|null}|null>(null);
  const [reminderChoice,setReminderChoice]=useState(false);
  const [settlementNotice,setSettlementNotice]=useState('');
  const [sendingSettlement,setSendingSettlement]=useState(false);
  const [showResultsShare,setShowResultsShare]=useState(false);
  const [detailView,setDetailView]=useState<HubView>('overview');
  const [refreshing,setRefreshing]=useState(false),[refreshError,setRefreshError]=useState(''),[lastChecked,setLastChecked]=useState<number|null>(null);
  const pendingRefresh=useRef<AbortController|null>(null);
  const [attendance,setAttendance]=useState<RsvpBoardData|null>(null);
  const [attendanceError,setAttendanceError]=useState(false);
  const [attendanceRetry,setAttendanceRetry]=useState(0);
  const [settlementRecords,setSettlementRecords]=useState<{scope:string;records:RecordDetail}|null>(null);
  const [settlementRecordsError,setSettlementRecordsError]=useState('');
  const [settlementRetry,setSettlementRetry]=useState(0);
  const [viewer,setViewer]=useState<{gameId:string;roomId:string;id:string|null;error:boolean}|null>(null);
  const verifiedViewer=viewer?.gameId===id&&viewer?.roomId===game?.event_id?viewer:null;
  const viewerId=verifiedViewer?.id||undefined;
  const transferScope=game?.id===id&&viewerId?game.event_id+':'+id+':'+viewerId+':'+String(isHost):'';

  // Presentation-only verification. Preserve the existing, independently
  // authorised useGameHostRole implementation and protected release scope.
  useEffect(()=>{
    let active=true;setViewer(null);
    if(game?.id!==id||!game.event_id)return;
    const roomId=game.event_id;
    void Promise.all([api.auth.me(),api.events.get(roomId)]).then(([person,room])=>{
      if(!active)return;
      if(room.id!==roomId||!room.members.some(member=>member.id===person.id))throw Error('Membership not verified');
      setViewer({gameId:id,roomId,id:person.id,error:false});
    }).catch(()=>{if(active)setViewer({gameId:id,roomId,id:null,error:true})});
    return()=>{active=false};
  },[id,game?.id,game?.event_id]);

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    let active=true;setLoading(true);setGame(null);setDetailView('overview');setAttendance(null);setLastChecked(null);setRefreshError('');setRefreshing(false);
    api.games.get(id).then(g=>{if(active&&g.id===id){setGame(g);setLastChecked(Date.now())}})
      .catch(() => {if(active)router.push('/dashboard')})
      .finally(() => {if(active)setLoading(false)});
    return()=>{active=false};
  }, [id]);

  const refreshGame=useCallback(async()=>{
    if(!game?.event_id||game.id!==id||acting||confirm||pendingRefresh.current)return;
    const controller=new AbortController();pendingRefresh.current=controller;setRefreshing(true);
    try{const value=await api.games.get(id,{signal:controller.signal,cache:'no-store'});
      if(value.id!==id||value.event_id!==game.event_id||!Array.isArray(value.players))throw Error('Saved game identity mismatch');
      if(!controller.signal.aborted){setGame(value);setRefreshError('');setLastChecked(Date.now());if(value.status!==game.status)setDetailView('overview');}
    }catch{if(!controller.signal.aborted)setRefreshError('Could not refresh. Try again.');}
    finally{if(pendingRefresh.current===controller){pendingRefresh.current=null;if(!controller.signal.aborted)setRefreshing(false)}}
  },[id,game?.id,game?.event_id,game?.status,acting,confirm]);
  useEffect(()=>{
    if(game?.id!==id||!['scheduled','lobby','active'].includes(game.status)||acting||confirm)return;
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refreshGame()},15000);
    return()=>window.clearInterval(timer);
  },[id,game?.id,game?.status,acting,confirm,refreshGame]);
  useEffect(()=>()=>{pendingRefresh.current?.abort();pendingRefresh.current=null},[id]);
  useEffect(()=>{if(acting||confirm){pendingRefresh.current?.abort();pendingRefresh.current=null;setRefreshing(false)}},[acting,confirm]);

  useEffect(()=>{
    let active=true;setAttendance(null);setAttendanceError(false);
    if(game?.id!==id||!['scheduled','lobby'].includes(game.status))return;
    const roomId=game.event_id;
    const refresh=()=>api.games.rsvpBoard(id).then(board=>{
      if(board.game.id!==id||board.event.id!==roomId)throw Error('Attendance record mismatch');
      if(active){setAttendance(board);setAttendanceError(false)}
    }).catch(()=>{if(active){setAttendance(null);setAttendanceError(true)}});
    void refresh();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},15000);
    return()=>{active=false;window.clearInterval(timer)};
  },[id,game?.id,game?.event_id,game?.status,attendanceRetry]);

  useEffect(()=>{
    if(!isHost||game?.status!=='settled'||game?.historical_import)return;
    let active=true;
    api.games.settlementControl(id).then(value=>{
      if(active){setSettlementControl(value);setReminderChoice(value.reminders_enabled)}
    }).catch(e=>{
      if(active)setSettlementNotice(e?.message?.includes('503')
        ?'Settlement notification upgrades are not activated for this room yet.'
        :'Payment notification controls are currently unavailable.');
    });
    return()=>{active=false};
  },[isHost,game?.status,game?.historical_import,id]);

  useEffect(()=>{
    const controller=new AbortController();
    setSettlementRecords(null);setSettlementRecordsError('');
    if(!transferScope||detailView!=='settlements'||game?.status!=='settled'||!viewerId)return;
    const request:RecordRequest={kind:'transfers',title:isHost?'Saved game transfers':'My saved game transfers',roomId:game.event_id,gameIds:[id],...(isHost?{}:{playerId:viewerId})};
    void loadRecordDetail(request,controller.signal).then(records=>{
      if(!controller.signal.aborted)setSettlementRecords({scope:transferScope,records});
    }).catch(error=>{
      if(!controller.signal.aborted)setSettlementRecordsError(error instanceof Error?error.message:'Saved settlement records are unavailable.');
    });
    return()=>controller.abort();
  },[transferScope,detailView,game?.status,settlementRetry]);

  async function sendSettlementNotifications(){
    if(sendingSettlement)return;
    if(!window.confirm('Send individual payment and receipt instructions to verified players who have enabled PKR push notifications?'))return;
    setSendingSettlement(true);setSettlementNotice('');
    try{
      const result=await api.games.broadcastSettlement(id,reminderChoice);
      setSettlementControl({enabled:true,reminders_enabled:reminderChoice,last_broadcast_at:Math.floor(Date.now()/1000)});
      setSettlementNotice('Settlement notifications initiated for '+result.transfers+
        ' transfers. '+result.push_accepted+' device notification(s) accepted; '+
        result.recipients_without_accepted_push+
        ' recipient notification(s) had no confirmed push acceptance. Share their private results link directly.');
    }catch(e:any){setSettlementNotice(e?.message||'Notification request failed')}
    finally{setSendingSettlement(false)}
  }
  async function updateSettlementReminders(enabled:boolean){
    if(!settlementControl?.enabled){setReminderChoice(enabled);return}
    setSendingSettlement(true);
    try{
      await api.games.settlementReminders(id,enabled);
      setReminderChoice(enabled);
      setSettlementControl(x=>x?{...x,reminders_enabled:enabled}:x);
      setSettlementNotice(enabled?'24-hour reminders enabled for outstanding transfers.':'24-hour reminders paused.');
    }catch(e:any){setSettlementNotice(e?.message||'Could not change reminders')}
    finally{setSendingSettlement(false)}
  }

  async function doCancel() {
    setActing(true);
    try { await api.games.cancel(id); setGame((g:any)=>({...g,status:'cancelled'})); }
    catch(e:any) { alert(e.message); }
    finally { setActing(false); setConfirm(null); }
  }

  async function doDelete() {
    setActing(true);
    try { await api.games.delete(id); router.push(`/events/${game.event_id}`); }
    catch(e:any) { alert(e.message); setActing(false); setConfirm(null); }
  }

  async function doUnsettle() {
    setActing(true);
    try { await api.games.unsettle(id); setGame((g:any)=>({...g,status:'active'})); }
    catch(e:any) { alert(e.message); }
    finally { setActing(false); setConfirm(null); }
  }

  if (loading) return (
    <div style={{minHeight:'100vh',background:'var(--bg)',display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div className="display" style={{fontSize:48,color:'var(--gold)',opacity:0.6}}>PKR</div>
    </div>
  );
  if (!game||game.id!==id) return null;

  const unfinished=isUnfinishedGame(game);
  const live=isLiveGame(game);
  const lobbyUrl   = `${appUrl}/games/${game.id}/rsvp`;
  const resultsUrl = game.results_token ? `${appUrl}/games/results/${game.results_token}` : '';
  const statusColor: any = {
    scheduled:'var(--amber)', lobby:'var(--gold)',
    active:'var(--green)', settled:'var(--green)', cancelled:'var(--red)'
  };
  const yesRsvps   = (game.rsvps||[]).filter((r:any)=>r.status==='yes');
  const seated     = (game.players||[]).filter((p:any)=>p.buy_ins>0);
  const cashedOut  = (game.players||[]).filter((p:any)=>p.cashout!=null);
  const recordedTotal=(field:'buy_in_total'|'cashout'|'net')=>{const rows=game.players||[];if(!rows.length||rows.some((p:any)=>!Number.isSafeInteger(p[field])))return null;const value=rows.reduce((n:number,p:any)=>n+p[field],0);return Number.isSafeInteger(value)?value:null;};

  const saved=game.status==='settled';
  const scheduled=['scheduled','lobby'].includes(game.status);
  const board=attendance?.game.id===id&&attendance.event.id===game.event_id?attendance:null;
  const knownSeats=Number.isSafeInteger(game.seats)&&game.seats>0&&game.seats<=100?game.seats:0;
  const players=Array.isArray(game.players)?game.players:[];
  const confirmed=board?board.guests.filter(r=>r.status==='yes').length:null;
  const hubFinancials=hubTotals(players,saved);
  const cash=game.format==='cash'||!game.format;
  const dateText=new Date(game.scheduled_at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit'});
  const format=game.format==='cash'?'Cash game':game.format==='tournament'?'Tournament':game.format==='rebuy'?'Rebuy tournament':game.format==='freezeout'?'Freezeout':'Not recorded';
  const net=(amount:unknown)=>Number.isSafeInteger(amount)?fmtSign(amount as number):'—';
  const money=(amount:unknown)=>Number.isSafeInteger(amount)?fmt(amount as number):'—';
  const tone=(amount:unknown)=>typeof amount==='number'&&Number.isSafeInteger(amount)?amount>0?'gain':amount<0?'loss':'neutral':'neutral';
  const openRsvp=()=>router.push('/games/'+encodeURIComponent(id)+'/rsvp');
  const openNight=()=>router.push('/events/'+encodeURIComponent(game.event_id)+'?tab=night&game='+encodeURIComponent(id));
  const openPlayers=()=>router.push('/events/'+encodeURIComponent(game.event_id)+'?tab=members&inviteGame='+encodeURIComponent(id));
  const record=(label:string,value:string|number,detail:string,request:Parameters<typeof RecordMetric>[0]['request'],colour='neutral')=><RecordMetric key={label} bare className="stat" request={request}><span>{label}</span><strong data-tone={colour}>{value}</strong><small>{detail}</small></RecordMetric>;
  const openPlayer=(p:any)=>({kind:'player' as const,title:p.display_name+' — saved game record',roomId:game.event_id,gameIds:[id],playerId:p.user_id,playerName:p.display_name});
  const openTable=()=>{if(isHost)router.push('/games/'+encodeURIComponent(id)+'/play');else if(game.live_token)router.push('/games/live/'+encodeURIComponent(game.live_token))};
  const openSettings=()=>router.push('/games/'+encodeURIComponent(id)+'/rsvp?settings=1#pkr-rsvp-settings');
  const activeTabs:Array<[HubView|'attendance',string]>=saved?[['overview','Overview'],['players','Players'],['bank','Bank records'],['settlements','Settlements'],['activity','Activity'],['details','Details']]:scheduled?[['overview','Overview'],['attendance','Attendance'],['players','Players'],['activity','Activity'],['details','Details']]:[['overview','Overview'],['players','Players'],...(isHost&&cash&&game.status==='active'?[['bank','Bank records'] as [HubView,string]]:[]),['activity','Activity'],['details','Details']];
  return (
    <div className="pkr-app pkr-game-detail pkr-casino" style={{minHeight:'100vh',paddingBottom:80}}>
      <main className="pkr-content pkr-game-detail-shell v5-game-detail-frame">
       <div className="v5-owned-game-detail" data-pkr-v5-owned="game-detail" data-testid="v5-game-detail">
        <button className="v5-back" aria-label="Back to poker room" type="button" onClick={()=>router.push('/events/'+encodeURIComponent(game.event_id)+'?tab=games'+(saved?'&gamesView=history':''))}><span aria-hidden="true">‹</span> Back to Games</button>
        <header className="page-head"><div><div className="eyebrow">{saved?'Saved game · Settled':scheduled?'Scheduled session':gameStatusLabel(game)} · {game.event_name||'Private club'}</div><h1>{game.location?.trim()||game.event_name||'Game details'}</h1><p>{dateText}{game.location&&game.event_name?' · '+game.event_name:''}</p></div><div className="head-actions">
          {scheduled&&isHost&&<StartGameButton key={id} gameId={id} status={game.status} canManage={isHost} className="btn primary"/>}
          {scheduled&&!isHost&&<button type="button" className="btn primary" onClick={openRsvp}><PkrGlyph name="table" size={17}/> RSVP &amp; Choose Your Seat</button>}
          {game.status==='active'&&isHost&&<button className="btn primary" type="button" onClick={()=>router.push('/games/'+encodeURIComponent(id)+'/play')}><PkrGlyph name="cards" size={17}/>{unfinished?'Resume / Review Table':'Open Table'}</button>}
          {game.status==='active'&&!isHost&&game.live_token&&<button type="button" className="btn primary" onClick={()=>router.push('/games/live/'+encodeURIComponent(game.live_token))}><PkrGlyph name="broadcast" size={17}/>{unfinished?'View Saved Table':'Watch Live Scores'}</button>}
          {saved&&resultsUrl&&<button type="button" className="btn" onClick={()=>router.push('/games/results/'+encodeURIComponent(game.results_token))}><PkrGlyph name="insights" size={17}/> View Results</button>}
          {saved&&isHost&&resultsUrl&&<button type="button" className="btn" onClick={()=>setShowResultsShare(true)}><PkrGlyph name="share" size={17}/> Share group-safe results</button>}
        </div></header>
        {unfinished&&<div className="detail-notice" role="status"><strong>Past game requires review</strong><p>The scheduled date has passed, but the saved status is still {game.status}. Review this game before making changes. Existing player and financial records are preserved.</p></div>}
        {roleError&&<p role="alert" className="detail-notice">Host permissions could not be verified. <button type="button" className="btn" onClick={retryRole}>Retry permissions</button></p>}
        <div className="summary-strip pkr-game-metrics" aria-label={saved?'Saved financial totals':'Saved session details'}>
          {saved?<>{record('Players',players.length,'Recorded attendance',{kind:'players',title:'All game players',gameId:id})}{record('Buy-ins',money(recordedTotal('buy_in_total')),'Recorded in',{kind:'players',title:'Recorded buy-ins',gameId:id,measure:'buyins'})}{record('Cash-outs',money(recordedTotal('cashout')),'Recorded out',{kind:'players',title:'Recorded cash-outs',gameId:id,measure:'cashouts'})}<button type="button" className="stat" onClick={()=>setDetailView('bank')}><span>Bank variance</span><strong data-tone={Number.isSafeInteger(game.variance)?game.variance===0?'gain':'loss':'neutral'}>{net(game.variance)}</strong><small>{Number.isSafeInteger(game.variance)?game.variance===0?'Saved variance is zero':'Review required':'Not recorded'}</small></button></>:scheduled?<>{record('Format',format,'Saved game type',{kind:'game',title:'Saved game configuration',gameId:id})}<button className="stat" type="button" onClick={openRsvp}><span>Confirmed</span><strong>{confirmed===null?'—':confirmed+' / '+(knownSeats||'—')}</strong><small>RSVP responses</small></button>{record('Seats',knownSeats||'—','Configured capacity',{kind:'seats',title:'Table seats',gameId:id})}{record('Entry',Number.isSafeInteger(game.buy_in)&&game.buy_in>=0?fmt(game.buy_in):'—','Configured buy-in',{kind:'game',title:'Configured buy-in',gameId:id})}</>:game.status==='active'?<>{record(cash?'Bought in':'Entered',hubFinancials.participants,'Saved participant records',{kind:'players',title:'Recorded participants',gameId:id,filter:'bought-in'})}{record('Seats',knownSeats||'—','Configured capacity',{kind:'seats',title:'Table seats',gameId:id})}{cash&&isHost?record('Recorded in',money(hubFinancials.totalIn),'Saved buy-ins',{kind:'players',title:'Recorded buy-ins',gameId:id,measure:'buyins'}):record('Format',format,'Saved game type',{kind:'game',title:'Saved game configuration',gameId:id})}{cash&&isHost?record('Cashed out',hubFinancials.cashouts,'Saved cash-out records',{kind:'players',title:'Recorded cash-outs',gameId:id,filter:'cashed-out'}):record('Players',players.length,'Saved player records',{kind:'players',title:'All game players',gameId:id})}</>:<>{record('Format',format,'Saved game type',{kind:'game',title:'Saved game configuration',gameId:id})}{record('Players',players.length,'Saved player records',{kind:'players',title:'All game players',gameId:id})}{record('Seats',knownSeats||'—','Configured capacity',{kind:'seats',title:'Table seats',gameId:id})}{record('Entry',money(game.buy_in),'Configured entry',{kind:'game',title:'Configured buy-in',gameId:id})}</>}
        </div>
        <nav className="detail-tabs hub-tabs" aria-label={saved?'Game record sections':scheduled?'Scheduled game sections':'Live game sections'}>
         {activeTabs.map(([key,label])=><button type="button" key={key} aria-current={detailView===key?'page':undefined} onClick={()=>key==='attendance'?openRsvp():setDetailView(key)}>{label}</button>)}
        </nav>
        <GameHubWorkspace key={id} game={game} board={board} isHost={isHost} viewerId={viewerId} attendanceError={attendanceError} retryAttendance={()=>setAttendanceRetry(n=>n+1)} view={detailView} setView={setDetailView} openRsvp={openRsvp} openNight={openNight} openPlayers={openPlayers} openTable={openTable} openSettings={openSettings} shareResults={()=>setShowResultsShare(true)} refresh={()=>void refreshGame()} refreshing={refreshing} refreshError={refreshError} lastChecked={lastChecked}/>
        {(saved||game.status==='active'&&isHost&&cash)&&detailView==='bank'&&<section aria-label="Recorded player bank amounts"><header className="section-heading"><div><h2>Buy-ins and cash-outs</h2><p>Saved totals by player. Individual deposits are not inferred.</p></div></header><div className="v5-bank-head"><span>Player</span><span>Entries</span><span>Buy-ins</span><span>Cash-out</span><span>Net</span></div>{players.map((p:any,i:number)=><RecordMetric key={p.user_id+':'+i} bare className="v5-bank-row" request={saved?openPlayer(p):{kind:'players',title:'Saved game buy-ins',gameId:id,measure:'buyins'}}><span><strong>{p.display_name}</strong><small>Seat {p.seat_number??'—'}</small></span><span>{Number.isSafeInteger(p.buy_ins)?p.buy_ins:'—'}</span><span>{money(p.buy_in_total)}</span><span>{money(p.cashout)}</span><strong data-tone={tone(p.net)}>{net(p.net)}</strong></RecordMetric>)}{!players.length&&<p className="empty">No verified player records available.</p>}</section>}
        {saved&&detailView==='settlements'&&<section aria-label="Settlement records"><header className="section-heading"><div><h2>Settlement records</h2><p>{isHost?'Club transfers linked to this game':'Your authorised transfers for this game'}</p></div></header>
          {!viewerId?<p role={verifiedViewer?.error?'alert':'status'} className="empty">{verifiedViewer?.error?'Club access could not be verified. Return to the game after checking your sign-in.':'Verifying club access before displaying private settlement records.'}</p>:settlementRecordsError?<div role="alert" className="detail-notice">{settlementRecordsError}<button type="button" className="btn" onClick={()=>setSettlementRetry(n=>n+1)}>Retry</button></div>:settlementRecords?.scope===transferScope?<>
            {settlementRecords.records.warning&&<p className="detail-notice" role="status">{settlementRecords.records.warning}</p>}
            <div className="saved-transfer-list">{settlementRecords.records.rows.map((row,i)=><RecordMetric key={row.id+':'+i} bare className="saved-transfer-row" request={{kind:'transfers',title:isHost?'Saved game transfers':'My saved game transfers',roomId:game.event_id,gameIds:[id],...(isHost?{}:{playerId:viewerId})}}><span><strong>{row.label}</strong><small>{row.detail}</small></span><strong data-tone={row.moneyTone==='positive'?'gain':row.moneyTone==='negative'?'loss':'neutral'}>{row.value||'—'}</strong><PkrGlyph name="chevron-right" size={16}/></RecordMetric>)}{!settlementRecords.records.rows.length&&<p className="empty">No visible transfer records for this game.</p>}</div>
          </>:<p role="status" className="empty">Checking saved settlement records…</p>}
          <p className="form-note">A settled result is not proof that payments have been made.</p>
          <button type="button" className="btn" onClick={()=>router.push('/payments?room='+encodeURIComponent(game.event_id)+(isHost?'':'&paymentsScope=mine'))}>Open payment workspace</button>
        </section>}
       </div>
       {saved&&detailView==='activity'&&<GameRecap key={game.id} game={game} isHost={isHost} viewerId={viewerId} onShare={()=>setShowResultsShare(true)}/>}
       {saved&&detailView==='settlements'&&<>
        {isHost&&game.status==='settled'&&!game.historical_import&&(
          <section className="card" aria-label="Settlement notification centre"
            style={{padding:'16px',marginBottom:16,border:'1px solid var(--gold-dim)'}}>
            <h3 style={{fontSize:16,margin:'0 0 8px'}}>Settlement notifications</h3>
            <p style={{fontSize:12,color:'var(--muted)',lineHeight:1.6,marginBottom:12}}>
              Saved results are final. Notify each verified payer and recipient of their respective transfer amounts.
              PKR does not handle the money. Players who have not enabled notifications must be contacted separately.
            </p>
            <label style={{display:'flex',alignItems:'center',gap:9,fontSize:12,marginBottom:12}}>
              <input type="checkbox" checked={reminderChoice} disabled={sendingSettlement}
                onChange={e=>void updateSettlementReminders(e.target.checked)}/>
              Repeat outstanding-payment reminders every 24 hours
            </label>
            <button className="btn btn-primary" style={{width:'100%',fontSize:13,padding:12}}
              type="button" disabled={sendingSettlement||(!settlementControl&&!!settlementNotice)}
              onClick={()=>void sendSettlementNotifications()}>
              {sendingSettlement?'Sending…':settlementControl?.enabled?'Send settlement notices again':'Send settlement notifications'}
            </button>
            {settlementNotice&&<p role="status" style={{marginTop:10,fontSize:12,lineHeight:1.5,color:'var(--muted)'}}>{settlementNotice}</p>}
            {settlementControl?.last_broadcast_at&&
              <p style={{fontSize:11,color:'var(--muted)',marginTop:8}}>
                Previous notification request: {new Date(settlementControl.last_broadcast_at*1000).toLocaleString('en-AU')}
              </p>}
          </section>
        )}

       </>}
        {/* Preserve guarded mutations and their existing confirmation dialogs.
            They are deliberately separate from everyday Game Hub actions. */}
        {isHost && game.status!=='cancelled' && !game.historical_import && (
          <details className="v5-owned-game-detail hub-management" data-pkr-v5-owned="game-detail" data-testid="hub-management">
            <summary>Additional host actions</summary>
            <p className="form-note">These actions affect saved session records. Review carefully before proceeding.</p>
            <div className="head-actions">
              {game.status==='settled'&&<button className="btn hub-danger" type="button" onClick={()=>setConfirm('unsettle')}>↩ Unsettle</button>}
              {game.status!=='settled'&&<button className="btn hub-danger" type="button" onClick={()=>setConfirm('cancel')}>Cancel Game</button>}
              <button className="btn hub-danger" type="button" onClick={()=>setConfirm('delete')}>Delete Game</button>
            </div>
          </details>
        )}

      </main>

      {showResultsShare&&isHost&&game.status==='settled'&&game.results_token&&
        <GroupResultsShareDialog key={id} gameId={id} token={game.results_token}
          onClose={()=>setShowResultsShare(false)}/>}
      {/* Confirm modal */}
      {confirm && (
        <AppDialog className="modal-overlay" onClick={()=>!acting&&setConfirm(null)}>
          <div className="modal animate-up" onClick={(e:any)=>e.stopPropagation()} style={{maxWidth:360}}>
            <div style={{padding:'24px 24px 0'}}>
              <div style={{fontSize:16,color:'var(--white)',fontFamily:'var(--font-display),serif',fontWeight:500,marginBottom:8}}>
                {confirm==='cancel'?'Cancel Game?':confirm==='delete'?'Delete Game?':'Unsettle Game?'}
              </div>
              <div style={{fontSize:13,color:'var(--muted)',lineHeight:1.7,fontFamily:'var(--font-body),sans-serif'}}>
                {confirm==='cancel' && "Marks the game as cancelled. It stays in history but won't appear in active games or affect the leaderboard."}
                {confirm==='delete' && 'Permanently removes the game and all player data. The leaderboard will be recalculated. This cannot be undone.'}
                {confirm==='unsettle' && 'Reopens the game as active so results can be corrected. Settle again when done.'}
              </div>
            </div>
            <div style={{padding:'20px 24px',display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button className="btn btn-ghost" style={{fontSize:12}} onClick={()=>setConfirm(null)} disabled={acting}>Keep it</button>
              <button className={confirm==='unsettle'?'btn btn-primary':'btn btn-danger'}
                style={{fontSize:12}} disabled={acting}
                onClick={confirm==='cancel'?doCancel:confirm==='delete'?doDelete:doUnsettle}>
                {acting?'Working…':confirm==='cancel'?'Cancel game':confirm==='delete'?'Delete permanently':'Yes, Unsettle'}
              </button>
            </div>
          </div>
        </AppDialog>
      )}
    </div>
  );
}
