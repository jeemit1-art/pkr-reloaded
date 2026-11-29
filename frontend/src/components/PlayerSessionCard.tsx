'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {api,fmt,type Game,type GameDetail,type ClubMemberRequests,type ClubMemberRequestKind} from '@/lib/api';
import {personalPlayer} from '@/lib/smart-host';
import {isLiveGame} from '@/lib/game-status';
import RecordMetric from '@/components/RecordMetric';
const enabled=process.env.NEXT_PUBLIC_PKR_CLUB_PLANNING_V1==='1';
const kinds:[ClubMemberRequestKind,string][]=[['buyin','Buy-in / chips'],['cashout','Cash-out'],['tournament_rebuy','Tournament rebuy'],['addon','Add-on']];
export default function PlayerSessionCard({game,memberId,roomId}:{game:Game;memberId:string;roomId:string}){
 const router=useRouter(),[data,setData]=useState<GameDetail|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 const [requests,setRequests]=useState<ClubMemberRequests|null>(null),[requestError,setRequestError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const current=data?.id===game.id?data:null,live=isLiveGame(current||game),player=current?personalPlayer(current,memberId):null;
 useEffect(()=>{
  let active=true;setData(null);setError('');setRequests(null);setRequestError('');setNotice('');
  const load=()=>{
   api.games.get(game.id).then(g=>{if(active&&g.id===game.id&&g.event_id===roomId){setData(g);setError('');}}).catch(()=>{if(active){setData(null);setError('Could not verify your saved game records.')}})
   if(enabled&&isLiveGame(game))api.club.memberRequests(game.id).then(r=>{if(active){setRequests(r);setRequestError('')}}).catch(()=>{if(active){setRequests(null);setRequestError('Player requests are unavailable. Speak to the host.')}});
  };load();const onFocus=()=>{if(document.visibilityState==='visible')load()};
  window.addEventListener('focus',onFocus);const timer=window.setInterval(onFocus,30000);return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',onFocus)};
 },[game.id,game.status,roomId,memberId,refresh]);
 async function send(kind:ClubMemberRequestKind){
  if(busy||!requests||requests.can_manage||requests.game_status!=='active'||!live||requests.requests.some(r=>r.user_id===memberId&&r.kind===kind&&['pending','approved'].includes(r.status)))return;
  setBusy(true);setNotice('');setRequestError('');
  try{await api.club.createRequest(game.id,{kind});setNotice('Request sent. No financial record has changed.');setRequests(await api.club.memberRequests(game.id));}
  catch{setRequestError('Could not confirm the request. Refresh and check existing requests before trying again.');setRequests(null);}
  finally{setBusy(false)}
 }
 return <section className="pkr-smart" aria-label="My session record" data-testid="my-session-record">
  <header className="pkr-smart-heading"><div><span className="pkr-smart-kicker">YOUR TABLE</span><h2>My session</h2><p>Personal information from the saved player record.</p></div><button type="button" className="pkr-smart-button" onClick={()=>setRefresh(v=>v+1)}>Refresh</button></header>
  {error?<p role="alert">{error}</p>:!current?<p role="status">Checking your seat and records…</p>:player?<><div className="pkr-smart-stat-row">
   <div><span>Assigned seat</span><strong>{player.seat_number??'—'}</strong></div><div><span>Recorded buy-ins</span><strong>{Number.isSafeInteger(player.buy_in_total)?fmt(player.buy_in_total!):'—'}</strong></div><div><span>Cash-out</span><strong>{Number.isSafeInteger(player.cashout)?fmt(player.cashout!):'—'}</strong></div></div>
   <RecordMetric bare className="pkr-smart-button" request={{kind:'player',title:'My saved game history',roomId,playerId:memberId}}>My saved game history</RecordMetric></>:<p>No game player record is linked to your account yet. If the host seated you as a guest, ask them to confirm your identity. Your RSVP may still be recorded.</p>}
  <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" onClick={()=>router.push('/games/'+encodeURIComponent(game.id)+'/rsvp')}>My RSVP & seats</button><button type="button" className="pkr-smart-button" onClick={()=>router.push('/games/'+encodeURIComponent(game.id))}>Game details</button></div>
  {live&&requests&&!requests.can_manage&&requests.game_status==='active'&&<div className="pkr-smart-review"><h3>Ask the host</h3><p>Requests are not transactions. Only the host records an approved change.</p><div className="pkr-smart-actions">{kinds.filter(([k])=>k==='buyin'||k==='cashout'||(current as any)?.format==='tournament').map(([k,label])=><button className="pkr-smart-button" type="button" key={k} disabled={busy||requests.requests.some(r=>r.user_id===memberId&&r.kind===k&&['pending','approved'].includes(r.status))} onClick={()=>void send(k)}>{label}</button>)}</div>
   <div className="pkr-smart-records">{requests.requests.filter(r=>r.user_id===memberId).slice(0,8).map(r=><div key={r.id}><span>{kinds.find(k=>k[0]===r.kind)?.[1]||r.kind}</span><strong>{r.status}</strong></div>)}</div></div>}
  {requestError&&<p role="alert">{requestError}</p>}{notice&&<p role="status">{notice}</p>}
 </section>
}
