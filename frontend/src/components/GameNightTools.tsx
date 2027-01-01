'use client';

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import PkrGlyph from '@/components/PkrGlyph';
import RecordMetric from '@/components/RecordMetric';
import StartGameButton from '@/components/StartGameButton';
import {
  api,fmtDate,type EventDetail,type EventMember,type Game,type GameDetail,
  type RsvpBoardData,type ResultsData,type PrivateGroupContact,type Transfer
} from '@/lib/api';
import {liveNightStats,nightInviteText,nightStatusText,nightReminderText,nightLiveText} from '@/lib/game-night';
import {buildResultsShare,buildPrivatePayment,normaliseWhatsappPhone,whatsappUrl} from '@/lib/whatsapp-sharing';
import {createPkrResultsImage} from '@/lib/pkr-results-image';
import {isCurrentGame} from '@/lib/game-status';
import {rsvpChoiceLabel} from '@/lib/rsvp-choices';
import ClubEngagementPanel from './ClubEngagementPanel';
import ClubExtrasPanel from './ClubExtrasPanel';

type Props={event:EventDetail;games:Game[];scheduleLoading:boolean;scheduleError:string;onRetrySchedule:()=>void;isHost:boolean;isGroupOwner?:boolean;userId?:string|null;onMembers:()=>void;onSchedule:()=>void;onScheduleDate?:(ts:number)=>void};
type Data={game:GameDetail;board:RsvpBoardData|null;results:ResultsData|null;boardError:string;resultsError:string};
type ShareKind='invitation'|'update'|'live'|'results';
const money=(cents:number)=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(cents/100);
const errorMessage=(error:unknown)=>error instanceof Error?error.message:'Unable to load this information.';
const validTransfer=(value:Transfer)=>!!value.id&&value.amount>0&&Number.isSafeInteger(value.amount)&&
  ['owed','not_received','payer_claimed'].includes(value.status||'');

export default function GameNightTools({event,games,scheduleLoading,scheduleError,onRetrySchedule,isHost,isGroupOwner=false,userId,onMembers,onSchedule,onScheduleDate}:Props){
  const router=useRouter();
  const availableGames=useMemo(()=>{
    const future=games.filter(g=>isCurrentGame(g))
      .sort((a,b)=>(a.status==='active'?-1:0)-(b.status==='active'?-1:0)||a.scheduled_at-b.scheduled_at);
    return future;
  },[games]);
  const [selectedId,setSelectedId]=useState('');
  const unmatchedRowsRef=useRef<HTMLDivElement>(null);
  const currentGameRef=useRef('');
  const latestLoad=useRef(0);
  const [state,setState]=useState<Data|null>(null);
  const [contacts,setContacts]=useState<PrivateGroupContact[]>([]);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [notice,setNotice]=useState('');
  const [includeAmounts,setIncludeAmounts]=useState(false);
  const [imageBusy,setImageBusy]=useState(false);
  const [paymentBusy,setPaymentBusy]=useState('');
  const [checkedAt,setCheckedAt]=useState<number|null>(null);

  const scheduleReady=!scheduleLoading&&!scheduleError;
  const selectedAvailable=scheduleReady&&availableGames.some(game=>game.id===selectedId);
  const requested=typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('game')||'';
  useEffect(()=>{
    // A pending or failed schedule refresh is not evidence of an empty club.
    // Keep the selected ID while the replacement schedule is being verified.
    if(!scheduleReady)return;
    if(availableGames.length===0){setSelectedId('');return}
    setSelectedId(old=>{
      if(requested&&availableGames.some(g=>g.id===requested))return requested;
      if(old&&availableGames.some(g=>g.id===old))return old;
      return availableGames[0].id;
    });
  },[availableGames,requested,scheduleReady]);

  const fetchSelected=useCallback(async(id:string,quiet=false)=>{
    if(!id)return;
    currentGameRef.current=id;
    const loadId=++latestLoad.current;
    if(!quiet)setLoading(true);
    else setRefreshing(true);
    try{
      const next=await api.games.get(id);
      if(currentGameRef.current!==id||latestLoad.current!==loadId)return;
      if(next.id!==id||next.event_id!==event.id)throw Error('Game information could not be verified for this club.');
      const open=['scheduled','lobby'].includes(next.status);
      const [boardResult,resultsResult]=await Promise.allSettled([
        open?api.games.rsvpBoard(id):Promise.resolve(null),
        next.status==='settled'&&next.results_token
          ?api.games.results(next.results_token):Promise.resolve(null)
      ]);
      if(currentGameRef.current!==id||latestLoad.current!==loadId)return;
      setState({
        game:next,
        board:boardResult.status==='fulfilled'?boardResult.value:null,
        boardError:open&&boardResult.status==='rejected'?errorMessage(boardResult.reason):'',
        results:resultsResult.status==='fulfilled'?resultsResult.value:null,
        resultsError:next.status==='settled'&&resultsResult.status==='rejected'?errorMessage(resultsResult.reason):''
      });
      setCheckedAt(Date.now());
      if(!quiet)setNotice('');
    }catch(e){
      if(currentGameRef.current!==id||latestLoad.current!==loadId)return;
      setState(null);setCheckedAt(null);
      if(!quiet)setNotice(errorMessage(e));
    }finally{if(currentGameRef.current===id&&latestLoad.current===loadId){setLoading(false);setRefreshing(false)}}
  },[event.id]);
  useEffect(()=>{
    if(!selectedAvailable){
      currentGameRef.current='';latestLoad.current++;
      setState(null);setCheckedAt(null);setLoading(true);setRefreshing(false);
      return;
    }
    let live=true;
    void fetchSelected(selectedId);
    const poll=window.setInterval(()=>{
      if(live&&document.visibilityState==='visible')void fetchSelected(selectedId,true);
    },15000);
    const onFocus=()=>{if(live&&document.visibilityState==='visible')void fetchSelected(selectedId,true)};
    document.addEventListener('visibilitychange',onFocus);
    return()=>{live=false;latestLoad.current++;currentGameRef.current='';window.clearInterval(poll);document.removeEventListener('visibilitychange',onFocus)};
  },[selectedId,selectedAvailable,fetchSelected]);
  useEffect(()=>{
    if(!isHost)return;
    let live=true;
    api.events.phoneContacts(event.id).then(r=>{if(live)setContacts(r.contacts)}).catch(()=>setContacts([]));
    return()=>{live=false};
  },[event.id,isHost]);

  const selectedState=selectedAvailable&&state?.game.id===selectedId?state:null;
  const board=selectedState?.board;
  const current=selectedState?.game;
  const finished=selectedState?.results;
  const date=current?fmtDate(current.scheduled_at):'';
  const origin=typeof window==='undefined'?'https://mypkr.app':window.location.origin;
  const gameUrl=origin+'/games/'+encodeURIComponent(selectedId);
  const rsvpUrl=gameUrl+'/rsvp';
  const memberList=event.members||[];
  const stats=board?liveNightStats(board,memberList):null;
  const canRsvp=!!board&&!!current&&['scheduled','lobby'].includes(current.status);
  const canPublish=!!finished&&current?.status==='settled'&&current.variance===0;
  const outstanding=canPublish?finished.transfers.filter(validTransfer):[];
  const shareAvailability=canRsvp&&stats?stats.available:0;

  function setGame(id:string){
    currentGameRef.current=id;latestLoad.current++;setState(null);setLoading(true);setSelectedId(id);setNotice('');setIncludeAmounts(false);
    const url=new URL(window.location.href);
    url.searchParams.set('tab','night');url.searchParams.set('game',id);
    window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
  }
  function openRsvp(){if(selectedId)router.push('/games/'+encodeURIComponent(selectedId)+'/rsvp')}
  function openRsvpSettings(){if(selectedId)router.push('/games/'+encodeURIComponent(selectedId)+'/rsvp?settings=1#pkr-rsvp-settings')}
  function openResults(){if(current?.results_token)router.push('/games/results/'+encodeURIComponent(current.results_token))}
  async function copied(value:string,what:string){
    try{await navigator.clipboard.writeText(value);setNotice(what+' copied. Paste it into the intended WhatsApp chat.')}
    catch{setNotice('Copy was blocked by your browser. Use Open WhatsApp on your device instead.')}
  }

  function draft(kind:ShareKind,sourceBoard:RsvpBoardData|null,sourceResults:ResultsData|null):string{
    if(!current)return '';
    if(kind==='results'){
      if(!sourceResults||sourceResults.game.variance!==0||sourceResults.game.status!=='settled')return '';
      return buildResultsShare({room:event.name,date,players:sourceResults.players,includeAmounts});
    }
    if(kind==='live'){
      if(current.status!=='active')return '';
      return nightLiveText({room:event.name,date,url:current.live_token?
        origin+'/games/live/'+encodeURIComponent(current.live_token):gameUrl});
    }
    if(!sourceBoard||!['scheduled','lobby'].includes(sourceBoard.game.status))return '';
    const counts=liveNightStats(sourceBoard,memberList);
    if(kind==='invitation')return nightInviteText({
      room:event.name,date,location:current.location,link:rsvpUrl,
      available:counts.available,seats:counts.totalSeats
    });
    return nightStatusText({
      room:event.name,date,link:rsvpUrl,confirmed:counts.confirmed,
      available:counts.available,seats:counts.totalSeats,interested:counts.interested
    });
  }

  async function refreshedDraft(kind:ShareKind):Promise<string>{
    if(!current)return '';
    if(kind==='live'){
      const latest=await api.games.get(current.id);
      if(latest.status!=='active')throw new Error('This game is no longer live. Refresh PKR.');
      return nightLiveText({room:event.name,date:fmtDate(latest.scheduled_at),
        url:latest.live_token?origin+'/games/live/'+encodeURIComponent(latest.live_token):gameUrl});
    }
    if(kind==='results'){
      if(!current.results_token)throw new Error('No saved results available.');
      const latest=await api.games.results(current.results_token);
      if(latest.game.status!=='settled'||latest.game.variance!==0)
        throw new Error('The saved result is not reconciled.');
      return buildResultsShare({room:event.name,date:fmtDate(latest.game.scheduled_at),
        players:latest.players,includeAmounts});
    }
    const latest=await api.games.rsvpBoard(current.id);
    if(!['scheduled','lobby'].includes(latest.game.status))
      throw new Error('RSVPs are closed for this game.');
    const counts=liveNightStats(latest,memberList);
    const freshDate=fmtDate(latest.game.scheduled_at);
    if(kind==='invitation')return nightInviteText({
      room:event.name,date:freshDate,location:latest.game.location,link:rsvpUrl,
      available:counts.available,seats:counts.totalSeats});
    return nightStatusText({
      room:event.name,date:freshDate,link:rsvpUrl,confirmed:counts.confirmed,
      available:counts.available,seats:counts.totalSeats,interested:counts.interested});
  }

  async function shareWhatsapp(kind:ShareKind){
    // Open a blank tab in the direct user gesture before the verified API request.
    const popup=window.open('about:blank','_blank');
    if(!popup){setNotice('Allow pop-ups in your browser, or use Copy instead.');return}
    try{
      const text=await refreshedDraft(kind);
      if(!text){popup.close();setNotice('The current game does not have shareable details.');return}
      popup.location.replace(whatsappUrl(text));
      setNotice('WhatsApp opened with the latest PKR information. Choose the correct chat and tap Send.');
    }catch(e){popup.close();setNotice(errorMessage(e))}
  }
  async function copyDraft(kind:ShareKind){
    try{const text=await refreshedDraft(kind);if(text)await copied(text,'Current game update');}
    catch(e){setNotice(errorMessage(e))}
  }
  async function nativeShare(kind:ShareKind){
    if(!navigator.share){await shareWhatsapp(kind);return}
    try{const text=await refreshedDraft(kind);
      if(!text)return;
      await navigator.share({title:'PKR · '+event.name,text});
      setNotice('Share sheet closed. PKR cannot confirm whether a message was sent.');
    }catch(e){if((e as Error)?.name!=='AbortError')setNotice(errorMessage(e))}
  }

  function targetContact(member:EventMember){
    return contacts.find(c=>c.status==='joined'&&c.user_id===member.id);
  }
  function reminderFor(member:EventMember){
    return nightReminderText({name:member.name,room:event.name,date,link:rsvpUrl});
  }
  function remind(member:EventMember){
    const phone=normaliseWhatsappPhone(targetContact(member)?.phone);
    if(!phone){setNotice('This member has no linked WhatsApp number. Copy the reminder and send it to the right person manually.');return}
    window.open(whatsappUrl(reminderFor(member),phone),'_blank','noopener,noreferrer');
    setNotice('Private WhatsApp draft opened for '+member.name+'. Check the recipient and tap Send.');
  }

  async function paymentReminder(transfer:Transfer,action:'whatsapp'|'copy'){
    if(!current?.results_token||!canPublish||!transfer.id||paymentBusy)return;
    const tab=action==='whatsapp'?window.open('about:blank','_blank'):null;
    if(action==='whatsapp'&&!tab){setNotice('Allow pop-ups or copy this reminder.');return}
    setPaymentBusy(transfer.id);
    try{
      const latest=await api.games.results(current.results_token);
      const saved=latest.transfers.find(t=>t.id===transfer.id);
      if(latest.game.status!=='settled'||latest.game.variance!==0||
         !saved||!validTransfer(saved)||saved.status!==transfer.status||saved.amount!==transfer.amount){
        tab?.close();setNotice('Payment details have changed. Refresh before sending.');void fetchSelected(selectedId,true);return;
      }
      const personId=saved.status==='payer_claimed'?saved.to:saved.from;
      const contact=contacts.find(c=>c.status==='joined'&&c.user_id===personId);
      const number=normaliseWhatsappPhone(contact?.phone);
      const message=buildPrivatePayment({
        room:event.name,date:fmtDate(latest.game.scheduled_at),transfer:saved,
        gameUrl:origin+'/games/results/'+encodeURIComponent(current.results_token)
      });
      if(action==='whatsapp'){
        if(!number){tab?.close();setNotice('No securely linked number for the intended player. Use Copy and send it only to their private chat.');return}
        tab?.location.replace(whatsappUrl(message,number));
        setNotice('Private payment draft ready. Verify the player and tap Send.');
      }else await copied(message,'Verified private reminder');
    }catch(e){tab?.close();setNotice('Nothing was shared. '+errorMessage(e))}
    finally{setPaymentBusy('')}
  }
  async function shareResultsImage(){
    if(!current?.results_token||!canPublish||imageBusy)return;
    setImageBusy(true);
    try{
      const fresh=await api.games.results(current.results_token);
      if(fresh.game.variance!==0||fresh.game.status!=='settled')
        throw new Error('Reconciled results are required before sharing.');
      const blob=await createPkrResultsImage({
        room:event.name,date:fmtDate(fresh.game.scheduled_at),players:fresh.players,includeAmounts
      });
      const file=new File([blob],'PKR-results.png',{type:'image/png'});
      if(navigator.share&&navigator.canShare?.({files:[file]})){
        try{await navigator.share({files:[file],title:'PKR game results'});setNotice('Image share sheet closed.');return}
        catch(e){if((e as Error)?.name==='AbortError')return}
      }
      const url=URL.createObjectURL(blob);const link=document.createElement('a');
      link.href=url;link.download='PKR-results.png';link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),4000);
      setNotice('Results card saved. Attach it to your WhatsApp group.');
    }catch(e){setNotice(errorMessage(e))}
    finally{setImageBusy(false)}
  }


  const moreClubTools=<details className="pkr-invite-more">
    <summary><PkrGlyph name="settings" size={19}/><span>Club planning &amp; administration</span><PkrGlyph name="chevron-right" size={18}/></summary>
    <div className="pkr-invite-more-content">
      <section className="pkr-invite-card" aria-label="Approved player access">
        <span className="pkr-invite-eyebrow">MEMBER ACCESS</span>
        <h3>Approved member access</h3>
        <p>Members sign in with their existing PKR account to view games, respond to invitations and review their records.</p>
        <div className="pkr-invite-buttons">
          <button type="button" onClick={()=>router.push('/dashboard?room='+encodeURIComponent(event.id))}><PkrGlyph name="users"/> Open player view</button>
          <button type="button" onClick={()=>void copied(
            window.location.origin+'/dashboard?room='+encodeURIComponent(event.id),
            'Approved-member dashboard link')}><PkrGlyph name="copy"/> Copy member link</button>
        </div>
      </section>
      <ClubEngagementPanel eventId={event.id} game={current} isHost={isHost} onScheduleDate={onScheduleDate}/>
      <ClubExtrasPanel eventId={event.id} games={games} isManager={isHost}
        isOwner={isGroupOwner} userId={userId}/>
      <button type="button" className="pkr-invite-settings-link" onClick={()=>router.push('/account')}><PkrGlyph name="bell"/> Notification preferences <PkrGlyph name="chevron-right"/></button>
    </div>
  </details>;

  // Fail closed during a schedule read. Do not offer an empty-state schedule
  // action or stale RSVP/share controls until the current club list is known.
  if(!scheduleReady)return <section className="pkr-invite-workflow" aria-label="RSVP and sharing" data-testid="game-night-hub">
    <header className="pkr-invite-title">
      <span className="pkr-invite-eyebrow">GAMES / RSVP &amp; SHARING</span>
      <h1>RSVPs &amp; sharing</h1>
      <p>Choose a game to manage invitations, attendance and WhatsApp updates.</p>
    </header>
    {scheduleLoading?<div className="pkr-invite-loading" role="status">Checking the saved club schedule…</div>:
      <div className="pkr-invite-loading" role="alert"><p>{scheduleError}</p>
        <button type="button" onClick={onRetrySchedule}><PkrGlyph name="refresh"/> Retry schedule</button>
      </div>}
  </section>;

  if(!availableGames.length)return <section className="pkr-invite-workflow" aria-label="RSVP and sharing" data-testid="game-night-hub">
    <header className="pkr-invite-title">
      <span className="pkr-invite-eyebrow">GAMES / RSVP &amp; SHARING</span>
      <h1>RSVPs &amp; sharing</h1>
      <p>Send invitations and review responses for a selected game.</p>
    </header>
    <section className="pkr-invite-empty-hero" aria-label="Schedule your next night">
      <div className="pkr-invite-empty-mark" aria-hidden="true"><PkrGlyph name="spade" size={29}/></div>
      <div className="pkr-invite-empty-content">
        <span className="pkr-invite-eyebrow">NO UPCOMING GAME</span>
        <h2>{isHost?'Schedule your next game':'No game scheduled'}</h2>
        <p>{isHost?'Schedule a session to create a live RSVP link. Share it with your WhatsApp group and let PKR track replies.':'Your host has not scheduled a new game. Once they do, your RSVP and seat options will appear here.'}</p>
        <div className="pkr-invite-buttons">
          {isHost&&<button type="button" className="pkr-invite-primary" onClick={onSchedule}><PkrGlyph name="schedule" size={19}/> Schedule a game <PkrGlyph name="chevron-right" size={18}/></button>}
          <button type="button" onClick={()=>router.push('/results?room='+encodeURIComponent(event.id)+'&view=history')}><PkrGlyph name="history" size={19}/> Past game nights</button>
        </div>
      </div>
    </section>
    <details className="pkr-workspace-disclosure"><summary>How invitations work <PkrGlyph name="chevron-right" size={18}/></summary>
    <section className="pkr-invite-how" aria-label="How your game night works">
      <h2>Invitation workflow</h2>
      <div className="pkr-invite-how-grid">
        <div><span className="pkr-invite-how-number">01</span><div><strong><PkrGlyph name="schedule" size={23}/> Set the night</strong><p>Confirm the date, location and player limit.</p></div></div>
        <div><span className="pkr-invite-how-number">02</span><div><strong><PkrGlyph name="share" size={23}/> Invite the crew</strong><p>Send a prefilled WhatsApp invitation with one live RSVP link.</p></div></div>
        <div><span className="pkr-invite-how-number">03</span><div><strong><PkrGlyph name="users" size={23}/> Manage replies</strong><p>Watch real responses, seat availability and private reminders.</p></div></div>
      </div>
    </section>
    </details>
    {notice&&<p className="pkr-invite-message" role="status">{notice}</p>}
    {moreClubTools}
    <footer className="pkr-invite-disclaimer">WhatsApp opens a draft for you to send. PKR does not read your chats or send messages automatically.</footer>
  </section>;

  return <section className="pkr-invite-workflow" aria-label="RSVP and sharing" data-testid="game-night-hub">
    <header className="pkr-invite-title pkr-invite-title--session">
      <div>
        <span className="pkr-invite-eyebrow">GAMES / RSVP &amp; SHARING</span>
        <h1>RSVPs &amp; sharing</h1>
        <p>Choose a game to manage invitations, attendance and WhatsApp updates.</p>
      </div>
      <label className="pkr-invite-game-select">GAME NIGHT
        <select aria-label="Choose game night" value={selectedId} onChange={e=>setGame(e.target.value)}>
          {availableGames.map(g=><option key={g.id} value={g.id}>{fmtDate(g.scheduled_at)} · {g.status==='active'?'Live':'Upcoming'}</option>)}
        </select>
      </label>
    </header>
    {notice&&<p className="pkr-invite-message" role="status">{notice}</p>}
    {loading||!selectedAvailable?<div className="pkr-invite-loading" role="status">Checking the latest game information…</div>:
    !selectedState?<div className="pkr-invite-loading" role="alert">
      <p>Game information could not be loaded. {notice}</p>
      <button type="button" onClick={()=>void fetchSelected(selectedId)}><PkrGlyph name="refresh"/> Try again</button>
    </div>:<>
      <section className="pkr-invite-session" aria-label="Selected game">
        <div className="pkr-invite-session-info">
          <span className="pkr-invite-eyebrow">{current?.status==='active'?'LIVE GAME':'UPCOMING GAME NIGHT'}</span>
          <h2>{date}</h2>
          <p><PkrGlyph name="map-pin" size={17}/> {current?.location||'Venue to be confirmed'}</p>
          <span className="pkr-invite-session-state">{current?.status==='active'?'● Table in play':'● RSVPs open'}</span>
        </div>
        <div className="pkr-invite-session-actions">
          {current&&<StartGameButton key={current.id} gameId={current.id} status={current.status} canManage={isHost} className="pkr-invite-primary"/>}
          <button type="button" className="pkr-invite-primary" onClick={()=>current?.status==='active'?router.push('/games/'+encodeURIComponent(selectedId)):openRsvp()}>
            <PkrGlyph name={current?.status==='active'?'table':'users'} size={19}/>
            {current?.status==='active'?'Open the game':'Open live RSVP board'}
            <PkrGlyph name="chevron-right" size={18}/>
          </button>
          <button type="button" onClick={()=>void fetchSelected(selectedId,true)} disabled={refreshing}>
            <PkrGlyph name="refresh" size={17}/> {refreshing?'Refreshing…':'Refresh live numbers'}
          </button>
          <small>{checkedAt?'Updated '+new Date(checkedAt).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'}):'Not yet checked'}</small>
        </div>
      </section>
      {canRsvp&&stats&&<>
        <div className="pkr-invite-stats" aria-label="Live RSVP totals">
          <RecordMetric bare request={{kind:'rsvps',title:'Confirmed RSVPs',gameId:selectedId,filter:'yes'}}><span>Confirmed</span><strong>{stats.confirmed}</strong><small>Going</small></RecordMetric>
          <button type="button" onClick={openRsvp}><span>Seats free</span><strong>{stats.available}</strong><small>of {stats.totalSeats} available</small></button>
          <RecordMetric bare request={{kind:'rsvps',title:'Interested RSVPs',gameId:selectedId,filter:'maybe'}}><span>Interested</span><strong>{stats.interested}</strong><small>Maybe</small></RecordMetric>
          <RecordMetric bare request={{kind:'rsvps',title:'Declined RSVPs',gameId:selectedId,filter:'no'}}><span>Not coming</span><strong>{stats.declined}</strong><small>Declined</small></RecordMetric>
        </div>
        <div className="pkr-invite-workflow-grid">
          <section className="pkr-invite-card pkr-invite-invite" aria-label="Invitation and live link">
            <div className="pkr-invite-card-heading">
              <span className="pkr-invite-step">01</span>
              <div><span className="pkr-invite-eyebrow">THE INVITATION</span><h3>Game invitation</h3></div>
              <PkrGlyph name="share" size={23}/>
            </div>
            <p>Share your game details with the group. Players RSVP on the live board, so you don't have to count replies in a WhatsApp chat.</p>
            <div className="pkr-invite-link-box"><PkrGlyph name="link" size={18}/><span title={rsvpUrl}>{rsvpUrl}</span>
              <button type="button" onClick={()=>void copied(rsvpUrl,'Live RSVP link')} aria-label="Copy live RSVP link"><PkrGlyph name="copy" size={18}/> Copy</button>
            </div>
            <div className="pkr-invite-buttons">
              {isHost&&<button type="button" className="pkr-invite-primary" onClick={()=>void shareWhatsapp('invitation')}><PkrGlyph name="share"/> WhatsApp invitation</button>}
              {isHost&&<button type="button" onClick={()=>void nativeShare('invitation')}><PkrGlyph name="phone"/> Phone share</button>}
              {isHost&&<button type="button" onClick={()=>void copyDraft('invitation')}><PkrGlyph name="copy"/> Copy invitation</button>}
              {!isHost&&<button type="button" className="pkr-invite-primary" onClick={openRsvp}><PkrGlyph name="check"/> My RSVP &amp; seat</button>}
            </div>
            <p className="pkr-invite-helper"><PkrGlyph name="shield-check" size={16}/> Invitations contain only the session details and RSVP link. Choose your WhatsApp group before tapping Send.</p>
          </section>
          <section className="pkr-invite-card pkr-invite-updates" aria-label="Attendance update">
            <div className="pkr-invite-card-heading"><span className="pkr-invite-step">02</span>
              <div><span className="pkr-invite-eyebrow">ATTENDANCE</span><h3>Attendance updates</h3></div>
              <PkrGlyph name="broadcast" size={23}/>
            </div>
            <p>The current attendance numbers are verified again before sharing. No phone numbers, financial details or member lists go to the group.</p>
            <div className="pkr-invite-update-preview" aria-label="Current attendance snapshot">
              <span><PkrGlyph name="users" size={16}/> RSVP STATUS</span>
              <strong>{stats.confirmed} confirmed <i>·</i> {stats.available} seats free</strong>
              <small>{stats.interested} interested · {stats.totalSeats} seats in total</small>
            </div>
            <div className="pkr-invite-buttons">
              {isHost&&<button type="button" className="pkr-invite-primary" onClick={()=>void shareWhatsapp('update')}><PkrGlyph name="share"/> WhatsApp update</button>}
              {isHost&&<button type="button" onClick={()=>void nativeShare('update')}><PkrGlyph name="phone"/> Phone share</button>}
              {isHost&&<button type="button" onClick={()=>void copyDraft('update')}><PkrGlyph name="copy"/> Copy update</button>}
              {!isHost&&<button type="button" onClick={openRsvp}><PkrGlyph name="users"/> See all responses</button>}
            </div>
            {stats.unassignedConfirmed>0&&<p className="pkr-invite-alert"><PkrGlyph name="warning" size={17}/> {stats.unassignedConfirmed} confirmed player{stats.unassignedConfirmed===1?' has':'s have'} no numbered seat. <button type="button" onClick={openRsvp}>Assign seats</button></p>}
            {shareAvailability===0&&<p className="pkr-invite-helper">The table is currently full. Your live RSVP link will show players when places become available.</p>}
          </section>
        </div>
        <section className="pkr-invite-card pkr-invite-roster" aria-label="Current responses">
          <div className="pkr-invite-card-heading">
            <span className="pkr-invite-step">03</span>
            <div><span className="pkr-invite-eyebrow">THE PLAYER LIST</span><h3>Player responses</h3></div>
            <span className="pkr-invite-pulse">● Live · 15s refresh</span>
          </div>
          <p>Response and seat information comes from your saved game night, not a WhatsApp announcement.</p>
          {board!.guests.length?
          <div className="pkr-invite-people">
            {board!.guests.map(person=><div key={person.id} className="pkr-invite-person">
              <span className="pkr-invite-avatar">{person.display_name.slice(0,1).toUpperCase()}</span>
              <div><strong>{person.display_name}</strong><small>{board?rsvpChoiceLabel(board,person.arrival_option):person.arrival_option}</small></div>
              <span className={'pkr-invite-person-status'+(person.status==='yes'?' is-confirmed':'')}>
                {person.status==='yes'?person.seat_number?'Seat '+person.seat_number:'Confirmed · no seat':person.status==='maybe'?'Maybe':'Not coming'}
              </span>
            </div>)}
          </div>:<div className="pkr-invite-nobody"><PkrGlyph name="users" size={25}/><strong>No responses just yet</strong><p>Send the invitation above to start collecting RSVPs.</p></div>}
          <div className="pkr-invite-roster-footer">
            <button type="button" onClick={openRsvp}><PkrGlyph name="arrow-up-right"/> Manage all RSVPs &amp; seats</button>
            {isHost&&<button type="button" onClick={openRsvpSettings}><PkrGlyph name="settings"/> RSVP settings</button>}
          </div>
        </section>
        {isHost&&<details className="pkr-invite-followup">
          <summary><div><PkrGlyph name="bell" size={21}/><span><strong>Private RSVP reminders</strong><small>{stats.unmatchedMembers.length} member{stats.unmatchedMembers.length===1?'':'s'} without a matching response</small></span></div><PkrGlyph name="chevron-right" size={19}/></summary>
          <div className="pkr-invite-followup-body">
            <p>PKR matches RSVP display names against the club roster. Different screen names may be incorrectly flagged, so confirm each person before you send a private reminder. PKR does not send bulk WhatsApp messages.</p>
            <div ref={unmatchedRowsRef} tabIndex={-1} aria-label="Members without a matching RSVP">
              {!stats.unmatchedMembers.length?<p>All listed club members currently have matching RSVP display names.</p>:stats.unmatchedMembers.map(member=>{
                const phone=normaliseWhatsappPhone(targetContact(member)?.phone);
                return <div className="pkr-invite-followup-person" key={member.id}>
                  <span><strong>{member.name}</strong><small>{phone?'Linked private WhatsApp':'No linked number'}</small></span>
                  <button type="button" onClick={()=>phone?remind(member):void copied(reminderFor(member),'Private reminder for '+member.name)}>
                    <PkrGlyph name={phone?'share':'copy'} size={17}/>{phone?'Remind privately':'Copy reminder'}
                  </button>
                </div>;
              })}
            </div>
            <button type="button" className="pkr-invite-settings-link" onClick={onMembers}><PkrGlyph name="users"/> Manage members &amp; approvals <PkrGlyph name="chevron-right"/></button>
          </div>
        </details>}
      </>}
      {current&&['scheduled','lobby'].includes(current.status)&&!board&&
       <div className="pkr-invite-message" role="alert">
        RSVP information isn't available{selectedState?.boardError?': '+selectedState.boardError:''}. Sharing live attendance counts is disabled until the board loads.
        <button type="button" onClick={()=>void fetchSelected(selectedId)}><PkrGlyph name="refresh"/> Retry</button>
       </div>}
      {current?.status==='active'&&<section className="pkr-invite-card pkr-invite-invite" aria-label="Live table sharing">
        <span className="pkr-invite-eyebrow">GAME IS LIVE</span><h3>The table is in play.</h3>
        <p>RSVPs are closed for this session. Share the live viewing link with authorised members or return to the game.</p>
        <div className="pkr-invite-buttons">
          <button type="button" className="pkr-invite-primary" onClick={()=>router.push('/games/'+encodeURIComponent(selectedId))}><PkrGlyph name="table"/> Open game</button>
          {isHost&&<button type="button" onClick={()=>void shareWhatsapp('live')}><PkrGlyph name="share"/> Share live link</button>}
          {isHost&&<button type="button" onClick={()=>void copyDraft('live')}><PkrGlyph name="copy"/> Copy live link</button>}
        </div>
      </section>}
    </>}
    {moreClubTools}
    <footer className="pkr-invite-disclaimer">WhatsApp opens a prefilled draft, not an automatic message. You choose the recipient and press Send. PKR never reads messages or moves money.</footer>
  </section>;
}
