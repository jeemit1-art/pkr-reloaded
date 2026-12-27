'use client';
import {useState} from 'react';
import {api,fmt,type GameDetail} from '@/lib/api';
import {recap,savedActivity,transferReview} from '@/lib/smart-host';
import RecordMetric from '@/components/RecordMetric';
import PkrGlyph from '@/components/PkrGlyph';
import GameChangeHistory from '@/components/GameChangeHistory';
const date=(s:number)=>new Date(s*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
export default function GameRecap({game,isHost,onShare,viewerId}:{game:GameDetail;isHost:boolean;onShare:()=>void;viewerId?:string}){
 const totals=recap(game),[showActivity,setShowActivity]=useState(false),[showHands,setShowHands]=useState(false);
 const [hands,setHands]=useState<{id:string;hand_no:number;created_at:number;voided?:number}[]|null>(null),[handsError,setHandsError]=useState(''),[loading,setLoading]=useState(false);
 const [activityPage,setActivityPage]=useState(0);
 const activity=savedActivity(game);
 const payment=transferReview(game.transfers);
 const handCount=hands?.filter(h=>!h.voided).length;
 async function loadHands(){
  setShowHands(true);setLoading(true);setHandsError('');setHands(null);
  try{const result=await api.games.hands(game.id);if(!Array.isArray(result)||result.some(h=>typeof h.id!=='string'||!Number.isSafeInteger(h.hand_no)))throw Error('Invalid hand record response');setHands(result);}
  catch{setHandsError('Recorded hands could not be verified.');}
  finally{setLoading(false)}
 }
 return <section className="pkr-smart pkr-smart-recap" aria-label="Saved game night recap" data-testid="game-night-recap">
  <header className="pkr-smart-heading"><div><span className="pkr-smart-kicker">THE NIGHT IN REVIEW</span><h2>Game night recap</h2><p>{date(game.scheduled_at)} · {game.location||'Venue not recorded'}</p></div>
   {isHost&&totals.reconciled&&game.results_token&&<button type="button" className="pkr-smart-button" onClick={onShare}><PkrGlyph name="share"/> Share results</button>}</header>
  {game.historical_import&&<div className="pkr-smart-review"><h3>Reviewed historical import</h3><p>Official saved player results from an owner-reviewed source. Payment evidence was not imported and the settlement time is unknown. Routine financial changes are locked.</p>{game.historical_imported_at&&<small>Imported {date(game.historical_imported_at)}</small>}</div>}
  <p data-tone={totals.reconciled?'gain':'warning'}>{totals.reconciled?'Saved results are reconciled.':'Saved results require verification. A balanced game is not assumed.'}</p>
  <div className="pkr-smart-stat-row">
   <RecordMetric bare request={{kind:'players',title:'Recorded participating players',gameId:game.id,filter:'bought-in'}}><span>Players bought in</span><strong>{totals.players}</strong></RecordMetric>
   <RecordMetric bare request={{kind:'players',title:'Recorded cash-outs',gameId:game.id,filter:'bought-in',measure:'cashouts'}}><span>Players cashed out</span><strong>{totals.cashouts}</strong></RecordMetric>
   <RecordMetric bare request={{kind:'players',title:'Recorded buy-ins',gameId:game.id,filter:'bought-in',measure:'buyins'}}><span>Total recorded in</span><strong>{totals.buyIns===null?'—':fmt(totals.buyIns)}</strong></RecordMetric>
   <RecordMetric bare request={{kind:'players',title:'Recorded cash-outs',gameId:game.id,filter:'bought-in',measure:'cashouts'}}><span>Total recorded out</span><strong>{totals.cashOuts===null?'—':fmt(totals.cashOuts)}</strong></RecordMetric>
  </div>
  <div className="pkr-smart-actions">
   <RecordMetric bare className="pkr-smart-button" request={{kind:'players',title:'Saved player results',gameId:game.id}}>Player results</RecordMetric>
   {game.historical_import?<span className="pkr-smart-muted">Historical payment evidence unavailable</span>:(isHost||viewerId)?<RecordMetric bare className="pkr-smart-button" request={{kind:'transfers',title:isHost?'Saved game transfers':'My saved game transfers',gameId:game.id,roomId:game.event_id,gameIds:[game.id],...(isHost?{}:{playerId:viewerId})}}>Settlement records{isHost&&totals.transfers!==null?' ('+totals.transfers+')':''}</RecordMetric>:<span className="pkr-smart-muted">Verifying settlement access</span>}
   <button type="button" className="pkr-smart-button" aria-expanded={showHands} onClick={()=>showHands?setShowHands(false):void loadHands()}>Hand records{handCount===undefined?'':' ('+handCount+')'}</button>
   <button type="button" className="pkr-smart-button" aria-expanded={showActivity} onClick={()=>setShowActivity(v=>!v)}>Recorded activity</button>
  </div>
  {isHost&&game.status==='settled'&&<div className="pkr-smart-review" aria-label="Saved transfer status review">
   <h3>Payment status</h3>
   {!payment.available?<p role="alert">Saved transfer records are unavailable. Payment status has not been verified.</p>:payment.count===0?<p>No saved transfer instructions in this record. This does not confirm that payments were received.</p>:<>
    <div className="pkr-smart-stat-row">
     <div><span>Marked paid</span><strong>{payment.paid}</strong></div>
     <div><span>Owed</span><strong>{payment.owed}</strong></div>
     <div><span>Awaiting confirmation</span><strong>{payment.claimed}</strong></div>
     <div><span>Reported not received</span><strong>{payment.disputed}</strong></div>
    </div>
    {payment.unverified>0&&<p role="alert">{payment.unverified} transfer record{payment.unverified===1?' requires':'s require'} review (legacy, missing or invalid data).</p>}
    <p>Payment statuses are separate from balanced player results. PKR does not verify receipt of funds.</p>
   </>}
  </div>}
  {showHands&&<div className="pkr-smart-review"><h3>Hand records</h3>{loading?<p role="status">Loading saved hands…</p>:handsError?<><p role="alert">{handsError}</p><button type="button" className="pkr-smart-button" onClick={()=>void loadHands()}>Retry</button></>:hands?<><p>{handCount} non-voided hand records · {hands.length-(handCount||0)} voided. Only recorded hands are counted.</p>
   <div className="pkr-smart-records">{hands.slice(0,12).map(h=><div key={h.id}><span><strong>Hand {h.hand_no}</strong><small>{h.created_at?date(h.created_at):'Time unavailable'}</small></span><span>{h.voided?'Voided':'Recorded'}</span></div>)}</div>{hands.length>12&&<p>Showing the latest 12 saved hand entries.</p>}</>:null}</div>}
  {showActivity&&<div className="pkr-smart-review"><h3>Recorded activity</h3><p>This timeline uses timestamps present in saved game, RSVP, result and payment records. It is not a complete edit or actor audit trail.</p>
   <div className="pkr-smart-records">{activity.slice(activityPage*10,(activityPage+1)*10).map(r=><div key={r.id}><span><strong>{r.label}</strong><small>{r.detail}</small></span><small>{date(r.at)}</small></div>)}</div>
   {activity.length===0&&<p>No timestamped activity available.</p>}
   <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={activityPage===0} onClick={()=>setActivityPage(v=>v-1)}>Previous</button><button type="button" className="pkr-smart-button" disabled={(activityPage+1)*10>=activity.length} onClick={()=>setActivityPage(v=>v+1)}>Next</button></div></div>}
  {isHost&&<GameChangeHistory key={game.id} gameId={game.id}/>}
  <p className="pkr-smart-muted">Duration and hand totals are not estimated. Missing amounts remain unknown.</p>
 </section>
}
