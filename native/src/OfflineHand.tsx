import {handRecoveryCache as cache,clockRecoveryCache,withOfflineRecordLock,captureSharedRecords,restoreSharedRecords,notifyOfflineRecords} from './offline-session-store';
import {auxCashGame,putSharedDraft,dropSharedDraft,changeSharedClock} from './offline-session-aux';
import {prepareClock,projectClock} from './offline-clock';
import {beginLivePrimary,advanceLivePrimary,primaryReady,liveTargets,liveFullyAcknowledged,retireLivePrimary,liveFrame,acknowledgeLivePrimary,readLiveCheckpoint,emergencyPromote,confirmLiveRelease,removeLiveObserver,beginLiveDetach,confirmDetachedPrimary} from './peer-live-replication';
import {standbyQueue,retireQueue,outgoingCheckpoint,receiveCheckpoint,readPair,privateAddress} from './peer-hand-transfer';
import {newPeerPair,sendCheckpoint,receiveEncryptedCheckpoint,peerLanAvailable} from './peer-lan';
import {readHandStage,advanceHandStage,type StageStamp} from './hand-stage.ts';
import {receiptRows,receiptsBeforeLocalEntries,readEntryPolicy,type ObservedTournamentEntry,type TournamentEntryPolicy} from './tournament-entry-observations.ts';
import type {TournamentReview} from './api';
import type {LiveDetail} from './host-records';
import type {ObservedElimination} from './tournament-hand-transition.ts';
import {readBlindTerms} from './poker/hand-blind-terms.ts';

import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Text,TextInput,View} from 'react-native';
import * as Crypto from 'expo-crypto';
import {useTheme} from './theme';
import {Action,Panel} from './NativeWorkspace';
import {getOfflineScope,getMe,getRoomDetail,getLiveGame,getHands,getStackBaseline,getTournament,syncOfflineStart,syncOfflineResult,syncOfflineTournamentFinish,syncObservedAction,syncObservedBoard,nativeEnvironment} from './api';
import {verifyLive,parseCount,parseCents} from './host-records';
import {parseBoard} from './game-tools-logic';
import {offlineLifetime} from './offline-cache';
import {actionFingerprint,handRoster,cashHandSnapshot,rosterFingerprint,journalRosterFingerprint,tournamentEntryRevision,tournamentRegistrationAvailable,checkCashHand,prepareHand,prepareNextHand,startLocalHand,confirmExpiredBoundary,pendingBoundary,recordLocalResult,recordTournamentFinish,terminalReadback,clearLocalResult,readHandJournal,pendingHand,addObservation,setObservedBoard,observedPot,handPrefix,observedContext,observedStreets,observedActions,type HandJournal,type Observation} from './offline-hand';

import {localLayout,withVerifiedStacks,localAccounting,localCompletion,resultAccounting,confirmedEvidence,resultMatches,type LocalOpening} from './offline-hand-accounting';

import {singleHandQueue,readHandQueue,queueTail,pendingQueue,replaceQueueTail,appendLocalHand,addPreparedGuest,addPreparedTournamentGuest,removeConfirmedHand,entryPolicyForStage,offlineHandLimit,type HandQueue} from './offline-hand-queue';

import {originalCashRows,removeCashGuests,readTournamentGuestTerms,type ObservedGuest,type ObservedRebuy,type SeatMove} from './cash-hand-transition';

// Pending observations must not be evicted merely because the offline lease
// expired. They remain available for authenticated online reconciliation.
export const clearOfflineHands=()=>cache.clear();
const digest=(s:string)=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,s);
const receipts=(t:TournamentReview)=>receiptRows(t.rebuys.map(r=>[r.id,r.player_name,r.type,r.chips,r.amount_paid,r.created_at]));
const entryPrefix=(r:HandJournal,before=false)=>{const rows=r.tournamentEntryPrefix??[];return before?rows.slice(0,rows.length-(r.start?.continuation?.entries?.length??0)):rows};
async function verifyEntryReceipts(g:LiveDetail,r:HandJournal,before=false,review?:TournamentReview){
 if(!r.tournamentEntryPolicy)return g;
 const t=review??await getTournament(g.id),rows=receipts(t);
 if(t.state?.game_id!==g.id||await digest(JSON.stringify(rows))!==g.tournament_entries_revision||await digest(JSON.stringify(receiptsBeforeLocalEntries(rows,entryPrefix(r,before),g.players)))!==r.tournamentEntriesRevision)throw Error('Saved additional entry receipts changed. Retain the local journal.');
 return {...g,tournament_entries_revision:r.tournamentEntriesRevision};
}
export function OfflineHand({gameId,roomId,memberId,connected,disabled=false,onBlocked,onChanged}:{gameId?:string;roomId?:string;memberId?:string;connected:boolean;disabled?:boolean;onBlocked?:(v:boolean)=>void;onChanged?:()=>void}){
 const {palette}=useTheme(),[records,setRecords]=useState<HandQueue[]>([]),[selected,setSelected]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0),[tick,setTick]=useState(Date.now());
 const [seat,setSeat]=useState<number|null>(null),[street,setStreet]=useState<Observation['street']>('pre'),[action,setAction]=useState<Observation['action']>('check'),[chips,setChips]=useState('0'),[board,setBoard]=useState('');
 const [dealer,setDealer]=useState<number|null>(null),[straddle,setStraddle]=useState(false),[smallBlind,setSmallBlind]=useState(''),[bigBlind,setBigBlind]=useState(''),[ante,setAnte]=useState('0'),[bbAnte,setBbAnte]=useState(false),[stageChoice,setStageChoice]=useState<number|null>(null),[counts,setCounts]=useState<Record<number,string>>({}),[choices,setChoices]=useState<Record<number,number[]>>({}),[loaded,setLoaded]=useState(false);
 const [rebuyChips,setRebuyChips]=useState<Record<number,string>>({}),[rebuyCash,setRebuyCash]=useState<Record<number,string>>({}),[seatMoves,setSeatMoves]=useState<Record<number,string>>({}),[eliminatedSeats,setEliminatedSeats]=useState<number[]>([]),[entryKinds,setEntryKinds]=useState<Record<number,'rebuy'|'addon'>>({}),[entryCash,setEntryCash]=useState<Record<number,string>>({});
 const [guestName,setGuestName]=useState(''),[guestSeat,setGuestSeat]=useState(''),[guestChips,setGuestChips]=useState(''),[guestCash,setGuestCash]=useState('');
 const [peerAddress,setPeerAddress]=useState(''),[peerCode,setPeerCode]=useState(''),[localAddress,setLocalAddress]=useState(''),[observerCodes,setObserverCodes]=useState(''),[listening,setListening]=useState(false);
 const listenFlag=useRef(false);
 const [auxSeat,setAuxSeat]=useState(''),[auxCount,setAuxCount]=useState(''),[auxIn,setAuxIn]=useState(''),[auxOut,setAuxOut]=useState('');
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{
  let live=true;active.current=true;onBlocked?.(true);setLoaded(false);
  async function load(){
   try{
    const scope=await getOfflineScope();
    if(!scope){if(live){setRecords([]);onBlocked?.(false);setLoaded(true)}return}
    const result=await cache.list(scope,Date.now(),true),rows:HandQueue[]=[];let damaged=result.damaged;
    for(const row of result.rows){try{const r=readHandQueue(row.raw,scope,Date.now(),true);if((!gameId||r.id===gameId)&&(!roomId||r.room===roomId)&&(!memberId||r.owner===memberId))rows.push(r)}catch{damaged++}}
    if(!live||await getOfflineScope()!==scope||!live)return;
    setRecords(rows);setSelected(old=>rows.some(r=>r.id===old)?old:rows[0]?.id||'');setTick(Date.now());
    onBlocked?.(damaged>0||rows.some(pendingQueue));setLoaded(damaged===0);
    if(damaged)setNote('Some local hand records could not be opened. Review them before finalising.');
   }catch{if(live){setRecords([]);onBlocked?.(true);setNote('Local hand recovery unavailable. Reconnect before closing the game.');}}
  }
  const sub=AppState.addEventListener('change',state=>{if(state==='active')setAttempt(n=>n+1);else{live=false;active.current=false;listenFlag.current=false;setListening(false);setRecords([]);setSeat(null);onBlocked?.(true);}});
  if((AppState.currentState??'active')==='active')void load();
  return()=>{live=false;active.current=false;listenFlag.current=false;sub.remove()};
 },[gameId,roomId,memberId,connected,attempt]);
 useEffect(()=>{if(!records.length)return;const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer)},[records.length]);
 const q=records.find(x=>x.id===selected),r=q?queueTail(q):undefined,expired=!!r&&(tick<r.at||tick-r.at>=offlineLifetime);
 useEffect(()=>{setSeat(null);setDealer(r?.start?.dealer_hint??null);setStraddle(false);const prior=q?.hands[q.hands.length-2]?.stack?.layout;const level=r?.stage?.levels[r.stage.after[1]-1];setStageChoice(r?.stage?.after[1]??null);setSmallBlind(level?String(level[1]):prior?.nominal_small_blind?String(prior.nominal_small_blind):'');setBigBlind(level?String(level[2]):prior?.nominal_big_blind?String(prior.nominal_big_blind):'');setAnte(String(level?.[3]??prior?.nominal_ante??0));setBbAnte(prior?.nominal_ante_mode==='big_blind_first');setRebuyChips({});setRebuyCash({});setSeatMoves({});setEliminatedSeats([]);setEntryKinds({});setEntryCash({});setCounts(Object.fromEntries((r?.start?.continuation?.opening??[]).map(p=>[p[0],String(p[1])])));setChoices({});setStreet(r?.actions[r.actions.length-1]?.street??r?.base.street??'pre');setAction('check');setChips('0');setBoard(r?.board.join(' ')||'');},[selected,r?.hand]);
 async function run(work:()=>Promise<void>){if(lock.current||!active.current||disabled)return;lock.current=true;setBusy(true);setNote('');try{await work()}catch(e){if(active.current)setNote(e instanceof Error?e.message:'Hand record not confirmed.')}finally{lock.current=false;if(active.current)setBusy(false)}}
 async function verified(game:string,room:string,owner:string){
  const [person,club,g,hs]=await Promise.all([getMe(),getRoomDetail(room),getLiveGame(game),getHands(game)]);
  if(person.id!==owner||club.id!==room||!club.members.some(m=>m.id===owner&&(m.role==='host'||m.role==='cohost')))throw Error('Verified host access is required.');
  verifyLive(g,room,game);
  const open=hs.filter(h=>!h.voided&&!h.result&&h.game_id===game);
  if(g.status!=='active'||g.historical_import||open.length>1)throw Error('Review the active game and its unfinished hand.');
  return {g,hs,open};
 }
 async function prepare(){
  if(!connected||!gameId||!roomId||!memberId)return;
  if(q&&pendingQueue(q))throw Error('Resolve the existing local hand queue before replacing its recovery record.');
  const {g,hs,open}=await verified(gameId,roomId,memberId),scope=await getOfflineScope(true);
  if(!scope||(await getMe()).id!==memberId||await getOfflineScope()!==scope||!active.current)throw Error('Sign-in changed.');
  const saved=await cache.list(scope,Date.now(),true);
  if(saved.damaged||saved.rows.some(row=>row.id===gameId&&pendingQueue(readHandQueue(row.raw,scope,Date.now(),true))))throw Error('Resolve the existing local hand before preparing another.');
  const cash=cashHandSnapshot(g),rosterHash=await digest(rosterFingerprint(g,!!cash,cash?2:undefined,tournamentEntryRevision(g)));
  let next:HandJournal;
  if(open.length){
   const h=open[0];
   next=prepareHand(g,h,memberId,scope,await digest(actionFingerprint(h.actions)),rosterHash);
   if(h.mode==='full')next=withVerifiedStacks(next,g,h,await getStackBaseline(g.id,h.id));
  }else{
   const previous=g.current_hand_no??0;
   if(hs.length?Math.max(...hs.map(h=>h.hand_no))!==previous:previous!==0)throw Error('Saved hand counter and history disagree. Refresh the game.');
   next=prepareNextHand(g,memberId,scope,'native-hand-'+Crypto.randomUUID(),await digest('[]'),rosterHash);
  }
  if(!active.current||await getOfflineScope()!==scope)throw Error('Sign-in changed.');
  if(cash)next=readHandJournal(JSON.stringify({...next,cash,cashIdentityVersion:2}),scope);
  if(next.tournamentEntriesRevision){
   const t=await getTournament(g.id),state=t.state,level=t.levels.find(l=>l.level_num===state?.current_level);
   if(state?.status==='running'||state?.status==='paused')await withOfflineRecordLock(g.id,async()=>{const saved=await clockRecoveryCache.list(scope,Date.now(),true);if(saved.damaged)throw Error('Review damaged local clock records.');if(!saved.rows.some(x=>x.id===g.id)){const clock=prepareClock(g,t,memberId,scope);await clockRecoveryCache.save(scope,g.id,clock.at,JSON.stringify(clock));notifyOfflineRecords(g.id);}});
   if(await digest(JSON.stringify(receipts(t)))!==next.tournamentEntriesRevision)throw Error('Tournament receipts changed during preparation. Refresh.');
   if(g.offline_guests_enabled&&(next.start?.previous===0||g.hand_stage_enabled&&g.hand_terms_enabled)&&state?.game_id===g.id&&state.status==='running'&&(next.start?.previous===0?state.current_level===1:state.current_level<=(t.late_registration_cutoff??1))&&level?.is_break===0&&t.rebuys.length===0&&t.eliminations.length===0&&g.players.filter(p=>p.buy_ins>0).every(p=>p.buy_ins===1&&p.buy_in_total===state.buy_in_amount&&p.seat_number!==null)&&state.total_chips_in_play===g.players.filter(p=>p.buy_ins>0).length*state.starting_chips){
    next=readHandJournal(JSON.stringify({...next,tournamentGuestTerms:readTournamentGuestTerms([state.starting_chips,state.buy_in_amount]),...(t.late_registration_cutoff!==undefined?{tournamentGuestCutoff:t.late_registration_cutoff}:{})}),scope);
   }
   if(state?.game_id===g.id&&g.hand_stage_enabled&&g.hand_terms_enabled&&next.mode==='full'&&(state.status==='running'||state.status==='paused')&&state.level_started_at!==null){
    const stamp:StageStamp=[state.status,state.current_level,state.level_started_at,state.paused_elapsed],stage=readHandStage({levels:t.levels.map(l=>[l.level_num,l.small_blind,l.big_blind,l.ante??0,l.duration_secs,l.is_break??0]),before:stamp,after:stamp});
    const policy=readEntryPolicy([state.current_level,state.starting_chips,state.rebuy_allowed,state.rebuy_levels,state.addon_allowed,state.addon_chips]);
    if(stage.levels.some(l=>!l[5]&&l[3]>0)&&!next.anteCapable)throw Error('Enable verified ante terms before preparing this tournament schedule.');
    next=readHandJournal(JSON.stringify({...next,stage,tournamentEntryPolicy:policy}),scope);
   }else if(state?.game_id===g.id&&state.status==='running'&&level?.is_break===0&&((state.rebuy_allowed===1&&state.current_level<=state.rebuy_levels)||state.addon_allowed===1)){
    const policy=readEntryPolicy([state.current_level,state.starting_chips,state.rebuy_allowed,state.rebuy_levels,state.addon_allowed,state.addon_chips]);
    next=readHandJournal(JSON.stringify({...next,tournamentEntryPolicy:policy}),scope);
   }
  }
  if(!active.current||await getOfflineScope()!==scope)throw Error('Sign-in changed.');
  await cache.save(scope,next.id,next.at,JSON.stringify(singleHandQueue(next)));
  if(active.current){setNote(open.length?'Unfinished hand prepared for offline observation.':'Next hand prepared. Select dealer and count physical opening chips before starting.');setAttempt(n=>n+1);}
 }
 async function assertQueue(saved:HandQueue){
  if(!active.current||await getOfflineScope()!==saved.session)throw Error('Sign-in changed.');
  const snapshot=await cache.list(saved.session,Date.now(),true);
  if(snapshot.damaged)throw Error('Some recovery records cannot be opened. Review them before modifying this queue.');
  const old=snapshot.rows.find(x=>x.id===saved.id);
  if(!old||JSON.stringify(readHandQueue(old.raw,saved.session,Date.now(),true))!==JSON.stringify(saved))throw Error('Local hand queue changed. Reload before editing.');
 }
 async function storeQueue(expected:HandQueue,next:HandQueue|null){
  const authority=queueTail(expected).peer;
  if(!next&&queueTail(expected).aux)throw Error('Restore shared cash or clock records before discarding the journal.');
  if(authority){
   if(!next||!primaryReady(expected))throw Error('This device has no recording authority, or its latest backup has not acknowledged the checkpoint.');
   next=advanceLivePrimary(expected,next);
  }
  await assertQueue(expected);
  if(next)await cache.save(next.session,next.id,next.at,JSON.stringify(next),JSON.stringify(expected));
  else await cache.forget(expected.session,expected.id,JSON.stringify(expected));
  if(active.current){
   const remaining=records.filter(x=>x.id!==expected.id);
   if(next)remaining.push(next);
   setRecords(rows=>next?rows.map(x=>x.id===next.id?next:x):rows.filter(x=>x.id!==expected.id));
   onBlocked?.(remaining.some(pendingQueue));
  }
  notifyOfflineRecords(expected.id);
  if(next&&authority?.role==='primary')await replicateLive(next);
 }
 async function storePeer(expected:HandQueue,next:HandQueue){
  await assertQueue(expected);
  await cache.save(next.session,next.id,next.at,JSON.stringify(next),JSON.stringify(expected));
  if(active.current){setRecords(rows=>rows.map(x=>x.id===next.id?next:x));onBlocked?.(true);}
  notifyOfflineRecords(next.id);
 }
 async function replicateLive(queue:HandQueue){
  const peer=queueTail(queue).peer;
  if(!peer?.live||!['primary','retired','closing'].includes(peer.role))throw Error('No live primary authority.');
  let current=queue;
  try{
   for(const target of liveTargets(queue)){
    if(target.acknowledged===peer.live.sequence)continue;
    const raw=liveFrame(current,Date.now(),target.pair),hash=await digest(JSON.stringify(JSON.parse(raw)));
    await sendCheckpoint(target.target,raw,target);
    const reply=await receiveEncryptedCheckpoint(peer.live.source,target,12000);
    const next=acknowledgeLivePrimary(current,reply,hash,Date.now(),target.pair);
    await storePeer(current,next);current=next;
   }
  }catch{
   throw Error('Saved locally, but the standby did not acknowledge this exact checkpoint. Recording is paused. Keep both devices and retry the saved checkpoint.');
  }
 }
 async function startLive(queue:HandQueue){
  if(!peerLanAvailable)throw Error('A native PKR local-network build is required.');
  const observers=observerCodes.trim()?observerCodes.trim().split(/\r?\n/).map(line=>{const [target,code,...rest]=line.trim().split(/\s+/);if(!target||!code||rest.length)throw Error('Enter one observer IP and pairing code per line.');return {...readPair(code),target:privateAddress(target)};}):[];
  const next=await withOfflineRecordLock(queue.id,async()=>{const withAux=await captureSharedRecords(queue);const paired=beginLivePrimary(withAux,readPair(peerCode),localAddress,peerAddress,Date.now(),observers);await storePeer(queue,paired);return paired;});
  await replicateLive(next);
  setNote('Live standby confirmed. Every new local hand change must be acknowledged before recording continues.');
 }
 async function releaseLive(queue:HandQueue){
  const next=retireLivePrimary(queue);await storePeer(queue,next);await replicateLive(next);
  setNote('Standby confirmed the transfer. This source remains fenced.');
 }
 async function listenLive(queue:HandQueue){
  const local=privateAddress(queueTail(queue).peer?.live?.target??peerAddress);
  listenFlag.current=true;setListening(true);
  let current=queue;
  try{
   while(listenFlag.current&&active.current){
    const peer=queueTail(current).peer;
    if(!peer||!['standby','replica','released','observer','detached'].includes(peer.role))break;
    let raw:string;
    try{raw=await receiveEncryptedCheckpoint(local,peer,5000)}catch{continue;}
    if(!listenFlag.current||!active.current)break;
    let packet:ReturnType<typeof readLiveCheckpoint>;
    try{packet=readLiveCheckpoint(current,raw,local);}
    catch(e){setNote(e instanceof Error?e.message:'Checkpoint rejected.');continue;}
    await storePeer(current,packet.next);current=packet.next;
    const hash=await digest(JSON.stringify(JSON.parse(raw)));
    const ack=JSON.stringify({v:2,kind:'ack',pair:packet.pair,sequence:packet.sequence,hash});
    let sent=false;
    for(let i=0;i<3&&!sent&&active.current;i++){
     await new Promise<void>(resolve=>setTimeout(resolve,350));
     try{await sendCheckpoint(packet.source,ack,peer);sent=true;}catch{/* sender can retry the same saved sequence */}
    }
    setNote(packet.detached?'Standby durably fenced. '+(sent?'Closure acknowledged to primary. Keep this copy read-only.':'Acknowledgement not delivered; continue listening for the same closure.'):packet.released?'Release saved. '+(sent?'Acknowledgement sent. Stop listening and confirm resume when ready.':'Acknowledgement not delivered; keep listening for the same release.'):'Backup checkpoint '+packet.sequence+' saved locally'+(sent?' and acknowledgement sent.':'; acknowledgement could not be delivered.'));
    // Retain release receipt and listen for the same release if the ACK is lost.
   }
  }finally{listenFlag.current=false;if(active.current)setListening(false);}
 }
 async function takeOver(queue:HandQueue){
  await storePeer(queue,emergencyPromote(queue,true));
  setNote('Emergency takeover from the last saved checkpoint. Verify physical play and any unreplicated change before recording. Keep the failed source disabled.');
 }
 async function makeStandby(queue:HandQueue){
  if(!peerLanAvailable)throw Error('A native PKR local-network build is required.');
  const pair=await newPeerPair();
  await withOfflineRecordLock(queue.id,async()=>{await captureSharedRecords(queue,true);await storePeer(queue,standbyQueue(queue,pair));});
  setNote('Standby reserved. Share its pairing code in person with the source host.');
 }
 async function sendPeer(queue:HandQueue){
  if(!peerLanAvailable)throw Error('A native PKR local-network build is required.');
  const ip=privateAddress(peerAddress),pair=readPair(peerCode),retired=await withOfflineRecordLock(queue.id,async()=>{const withAux=await captureSharedRecords(queue);const next=retireQueue(withAux,pair);await storePeer(queue,next);return next;});
  await sendCheckpoint(ip,outgoingCheckpoint(retired),pair);
  setNote('Encrypted checkpoint sent. This source remains fenced; check that the standby has confirmed import.');
 }
 async function receivePeer(queue:HandQueue){
  const pair=queueTail(queue).peer;if(pair?.role!=='standby')throw Error('Prepare this device as standby first.');
  const raw=await receiveEncryptedCheckpoint(peerAddress,pair);
  const next=receiveCheckpoint(queue,raw);
  await storePeer(queue,next);setAttempt(n=>n+1);setNote('Checkpoint imported. This device now holds the transferred hand-recording authority.');
 }
 async function persist(record:HandJournal,next:HandJournal,allowExpired=false){
  if(!q)throw Error('Local hand queue unavailable.');
  await storeQueue(q,replaceQueueTail(q,record,next,Date.now(),allowExpired));
 }
 async function confirmPreparedCounts(record:HandJournal){
  if(dealer===null||!q)return;
  const opening:LocalOpening[]=record.roster.map(p=>[p[1],parseCount(counts[p[1]]??'',1,1000000000)]);
  const level=record.stage?.levels[record.stage.after[1]-1],anteAmount=level?.[3]??(record.anteCapable?parseCount(ante,0,500000000):0);
  const terms=record.termsCapable?{nominal_small_blind:level?.[1]??parseCount(smallBlind,1,500000000),nominal_big_blind:level?.[2]??parseCount(bigBlind,2,500000000),...(record.anteCapable?{nominal_ante:anteAmount,...(bbAnte&&anteAmount>0?{nominal_ante_mode:'big_blind_first' as const}:{})}:{})}:undefined;
  const selectedStraddle=straddle&&record.roster.length>2?1:0;
  if(Date.now()-record.at<offlineLifetime){await persist(record,startLocalHand(record,dealer,opening,Date.now(),selectedStraddle,terms));setNote('Local full hand started.');return;}
  if(!connected||q.hands.length!==1||!record.start?.continuation||!pendingBoundary(record))throw Error('Reconcile the earlier hands online before reviewing the expired boundary.');
  await assertQueue(q);
  const saved=await verified(record.id,record.room,record.owner),g=await verifyEntryReceipts(saved.g,record,true),c=record.start.continuation;
  if(saved.open.length||g.current_hand_no!==record.start.previous||g.seats!==record.start.capacity||!saved.hs.some(h=>h.id===c.hand&&h.hand_no===record.start!.previous&&!h.voided&&h.result?.id===c.result)||await digest(journalRosterFingerprint(g,record,true))!==record.rosterHash)throw Error('The previous saved result, active table or roster changed. Retain the observations for review.');
  checkCashHand(g,record,true);
  if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
  await persist(record,confirmExpiredBoundary(record,dealer,opening,Date.now(),selectedStraddle,terms),true);
  setNote('Expired boundary reviewed online. Synchronise this confirmed hand start before recording further play.');
 }
 function selectedEliminations(record:HandJournal):ObservedElimination[]{
  return eliminatedSeats.map(seat=>{const p=record.roster.find(x=>x[1]===seat);if(!p)throw Error('Elimination seat changed.');return [p[0],seat,'native-elimination-'+Crypto.randomUUID()];});
 }
 async function prepareFollowing(queue:HandQueue){
  const rebuys:ObservedRebuy[]=queueTail(queue).roster.flatMap(p=>{
   const chips=(rebuyChips[p[1]]??'').trim(),cash=(rebuyCash[p[1]]??'').trim();
   if(!chips&&!cash)return [];
   return [[p[1],parseCount(chips,1,1000000000),parseCents(cash)] as ObservedRebuy];
  });
  const moves:SeatMove[]=queueTail(queue).roster.flatMap(p=>{
   const value=(seatMoves[p[1]]??'').trim();
   if(!value)return [];
   const next=parseCount(value,1,queueTail(queue).stack?.layout.capacity??15);
   return next===p[1]?[]:[[p[1],next] as SeatMove];
  });
  const eliminated=selectedEliminations(queueTail(queue));
  const tail=queueTail(queue),stage=tail.stage?advanceHandStage(tail.stage,stageChoice??tail.stage.after[1]):undefined,policy=entryPolicyForStage(tail,stage);
  const entries:ObservedTournamentEntry[]=tail.roster.flatMap(p=>{const kind=entryKinds[p[1]];if(!kind)return [];if(!policy)throw Error('Prepare the saved tournament level before observing an additional entry.');return [['native-entry-'+Crypto.randomUUID(),p[0],p[1],kind,kind==='rebuy'?policy[1]:policy[5],parseCents(entryCash[p[1]]??''),policy[0]] as ObservedTournamentEntry];});
  const next=appendLocalHand(queue,'native-hand-'+Crypto.randomUUID(),await digest('[]'),Date.now(),rebuys,moves,eliminated,entries,stage);
  await storeQueue(queue,next);setNote('Next hand prepared with reviewed between-hand changes. Confirm physical stacks and dealer.');
 }
 async function add(record:HandJournal){
  const player=record.roster.find(p=>p[1]===seat);if(!player)throw Error('Select a recorded seat.');
  const a:Observation={id:'native-observed-'+Crypto.randomUUID(),user:player[0],seat:player[1],street,action,chips:['fold','check'].includes(action)?0:parseCount(chips,1,1000000000)};
  await persist(record,addObservation(record,a));setChips('0');setChoices({});setNote('Observed action saved on this device. Server rules and stack audit will run on review.');
 }
 async function reconcile(record:HandJournal){
  if(!connected)throw Error('Reconnect before synchronising hand observations.');
  const openingRows=():[string,number,number][]=>record.roster.map(p=>[p[0],p[1],record.stack!.opening.find(o=>o[0]===p[1])![1]]);
  const ensureScope=async()=>{if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');};
  await ensureScope();
  const confirmedTerminal=async()=>{
   if(!record.terminal)return false;
   const {g,hs}=await verified(record.id,record.room,record.owner);
   const t=await getTournament(record.id);
   if(!record.terminal.eliminations.some(e=>t.eliminations.some(x=>x.id===e[2]||x.player_name===g.players.find(p=>p.user_id===e[0])?.display_name)))return false;
   const original=terminalReadback(record,await verifyEntryReceipts(g,record,false,t),t.eliminations);
   if(!original)return false;
   const h=hs.find(x=>x.id===record.hand);
   if(!h||!h.result)throw Error('The exact final hand is missing.');
   const state=handPrefix(record,original,h,await digest(actionFingerprint(h.actions.slice(0,record.base.count))),await digest(journalRosterFingerprint(original,record)));
   confirmedEvidence(record,original,h,await getStackBaseline(g.id,h.id));
   if(!state.done||!resultMatches(record,original,h))throw Error('The saved terminal hand does not match the observed result.');
   return true;
  };
  if(await confirmedTerminal())return;
  if(record.start){
   if(!record.stack)throw Error('Confirm local opening counts first.');
   const saved=await verified(record.id,record.room,record.owner),{hs,open}=saved;
   const g=await verifyEntryReceipts(saved.g,record,!hs.some(h=>h.id===record.hand));
   const roster=handRoster(g),l=record.stack.layout;
   if(await digest(journalRosterFingerprint(g,record,!hs.some(h=>h.id===record.hand)))!==record.rosterHash||g.seats!==l.capacity)throw Error('The original table roster or capacity changed.');
   if(!hs.some(h=>h.id===record.hand)){
    checkCashHand(g,record,true);
    if(open.length||(g.current_hand_no??0)!==record.start.previous)throw Error('Another device started or changed the hand. Retain the local journal.');
    await ensureScope();
    const started=await syncOfflineStart(g.id,{client_hand_id:record.hand,expected_hand_no:record.start.previous,expected_capacity:l.capacity,expected_roster:record.cash||record.tournamentEntriesRevision?record.roster.map(p=>{const identity=g.players.find(x=>x.user_id===p[0]),guest=(record.start?.guests??record.start?.tournamentGuests)?.find(x=>x[0]===p[0]);if(!identity&&!guest)throw Error('Recorded participant identity changed.');return [p[0],p[1],p[2],identity?.display_name??guest![2]] as ReturnType<typeof handRoster>[number];}):roster,dealer_seat:l.dealer_seat,sb_seat:l.sb_seat,bb_seat:l.bb_seat,straddle:l.straddle,...(readBlindTerms(l)??{}),opening_stacks:openingRows(),...(record.start.tournamentGuests?.length?{tournament_guests:record.start.tournamentGuests,tournament_guest_terms:record.tournamentGuestTerms,...(record.start.lateRegistration?{tournament_late_registration:true as const,tournament_guest_cutoff:record.tournamentGuestCutoff??1}:{})}:{}),...(record.stage?{tournament_hand_stage:record.stage}:{}),...(record.tournamentEntriesRevision?{expected_tournament_entries_revision:record.tournamentEntriesRevision,tournament_eliminations:record.start.continuation?.eliminations??[],...(record.tournamentEntryPolicy?{tournament_entry_policy:record.tournamentEntryPolicy,tournament_entry_prefix:entryPrefix(record,true),tournament_entries:record.start.continuation?.entries??[]}: {})}:{}),...(record.start.continuation?{previous_hand_id:record.start.continuation.hand,previous_result_id:record.start.continuation.result}:{}),...(record.cash?{cash_before:originalCashRows(removeCashGuests(record.cash,record.start.guests??[],l.capacity),record.start.continuation?.rebuys??[],record.start.continuation?.moves??[],l.capacity),cash_rebuys:record.start.continuation?.rebuys??[],cash_seat_moves:record.start.continuation?.moves??[],...(record.start.guests?.length?{cash_guests:record.start.guests}:{})}:{})});
    if(!started.ok||started.hand_id!==record.hand)throw Error('Local hand start was not confirmed. Recheck saved hand IDs.');
   }
  }
  const checked=async()=>{
   const saved=await verified(record.id,record.room,record.owner),{hs}=saved;
   const g=await verifyEntryReceipts(saved.g,record);
   const h=hs.find(h=>h.id===record.hand);
   if(!h)throw Error('The exact saved hand was not found.');
   if(record.start?.continuation?.eliminations?.length){
    const tournament=await getTournament(record.id);
    const rows=record.start.continuation.eliminations;
    if(!rows.every((e,i)=>tournament.eliminations.some(x=>x.id===e[2]&&x.player_name===g.players.find(p=>p.user_id===e[0])?.display_name&&x.finishing_position===record.roster.length+rows.length-i)))throw Error('Saved elimination receipts differ from the observed finishing order.');
   }
   const state=handPrefix(record,g,h,await digest(actionFingerprint(h.actions.slice(0,record.base.count))),await digest(journalRosterFingerprint(g,record)));
   if(record.stack)confirmedEvidence(record,g,h,await getStackBaseline(g.id,h.id));
   if(h.result&&!resultMatches(record,g,h))throw Error('The saved result differs from the observed result.');
   return {g,h,state};
  };
  let current=await checked();
  // One explicitly reviewed batch. Every individual append uses a unique
  // durable ID and fresh server preconditions. Stop on the first uncertainty;
  // a later explicit review can recognise its already-confirmed prefix.
  while(current.state.count<record.actions.length){
   if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
   const d=record.actions[current.state.count],p=current.g.players.find(p=>p.user_id===d.user);
   if(!p||p.seat_number!==d.seat)throw Error('Recorded seat changed.');
   const count=current.state.count;
   const result=await syncObservedAction(record.id,record.hand,{client_action_id:d.id,user_id:d.user,display_name:p.display_name,street:d.street,action:d.action,chips:d.chips,...observedContext(current.g,current.h)});
   if(!result.ok)throw Error('Observed action not confirmed.');
   current=await checked();
   if(current.state.count!==count+1)throw Error('Saved action sequence changed. Review before continuing.');
  }
  if(!current.state.boardMatched){
   if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
   const result=await syncObservedBoard(record.id,record.hand,{board:record.board,...observedContext(current.g,current.h)});
   if(!result.ok)throw Error('Board change not confirmed.');
   current=await checked();
  }
  if(!current.state.done)throw Error('The observed hand could not be confirmed. Retain the local record.');
  if(record.result&&!current.h.result){
   if(!record.stack)throw Error('Verified opening chips are missing.');
   await ensureScope();
   const l=record.stack.layout;
   const confirmed=await syncOfflineResult(record.id,record.hand,{...observedContext(current.g,current.h),client_result_id:record.result.id,expected_capacity:l.capacity,expected_dealer:l.dealer_seat,expected_sb:l.sb_seat,expected_bb:l.bb_seat,expected_straddle:l.straddle,...(readBlindTerms(l)??{}),opening_stacks:openingRows(),winner_choices:record.result.choices.map(row=>row.map(seat=>record.roster.find(p=>p[1]===seat)![0]))});
   if(!confirmed.ok||confirmed.result_id!==record.result.id)throw Error('Result was not confirmed. Recheck the saved result ID.');
   current=await checked();
  }
  if(record.result&&!resultMatches(record,current.g,current.h))throw Error('The exact observed result was not confirmed.');
  if(record.terminal){
   if(!record.result||!record.stack||!record.tournamentEntriesRevision)throw Error('Final hand evidence missing.');
   await ensureScope();
   const saved=await syncOfflineTournamentFinish(record.id,record.hand,{expected_hand_no:record.number,expected_capacity:record.stack.layout.capacity,expected_result_id:record.result.id,expected_tournament_entries_revision:record.tournamentEntriesRevision,expected_roster:handRoster(current.g),survivor_user_id:record.terminal.survivor,tournament_eliminations:record.terminal.eliminations,...(record.tournamentEntryPolicy?{tournament_entry_prefix:entryPrefix(record)}:{})});
   if(!saved.ok||saved.result_id!==record.result.id||saved.survivor_user_id!==record.terminal.survivor||JSON.stringify(saved.elimination_ids)!==JSON.stringify(record.terminal.eliminations.map(e=>e[2]))||!await confirmedTerminal())throw Error('Final observations were not confirmed. Retain the journal.');
  }
  }
 async function review(queue:HandQueue){
  let remaining:HandQueue|null=queue,confirmed=0;
  while(remaining&&pendingHand(remaining.hands[0])){
   const current:HandQueue=remaining,hand=current.hands[0];
   if(queueTail(current).peer)throw Error('Recording authority is reserved or transferred to another device.');
   if(queueTail(current).aux)throw Error('Restore shared cash or clock records before reviewing the queued hands.');
   await assertQueue(current);
   await reconcile(hand);
   const next=removeConfirmedHand(current,hand.hand);
   await storeQueue(current,next);
   remaining=next;confirmed++;
   if(active.current)onChanged?.();
  }
  if(active.current){setNote(confirmed+' local hand(s) confirmed by PKR in sequence. Any unstarted preparation and observed boundary changes remain on this device. Confirm opening counts before synchronising the next hand.');setAttempt(n=>n+1);}
 }
 const field=(label:string,value:string,onChangeText:(s:string)=>void)=><View style={{gap:4}}><Text style={{color:palette.muted}}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} autoCapitalize="none" style={{minHeight:48,padding:10,color:palette.ink,backgroundColor:palette.field}}/></View>;
 let auxClock:ReturnType<typeof projectClock>|undefined;
 try{if(r?.aux?.clock)auxClock=projectClock(r.aux.clock.record,tick);}catch{/* retain expired shared clock */}
 const off=busy||disabled||!loaded||!!r?.peer&&!primaryReady(q);
 const peerOff=busy||disabled||!loaded||expired||!peerLanAvailable;
 const recoveryOff=busy||disabled||!loaded||!peerLanAvailable;
 const accounting=r?.stack?localAccounting(r):null;
 const closed=r?.result?resultAccounting(r,r.result.choices):null;
 const completion=r?.stack?localCompletion(r):null;
 const nextStage=r?.stage?{...r.stage,after:[...r.stage.after] as StageStamp}:undefined;
 if(nextStage&&nextStage.levels.some(l=>l[0]===stageChoice&&!l[5]&&l[0]>=nextStage.after[1]))nextStage.after[1]=stageChoice!;
 const selectedPolicy=r?entryPolicyForStage(r,nextStage):undefined;
 const hasAdditionalEntries=Object.keys(entryKinds).length>0;
 const remainingAfterEntries=closed?.audit.stacks.filter(p=>!eliminatedSeats.includes(p.seat_number)&&(p.closing_chips>0||!!entryKinds[p.seat_number])).length??0;
 const reviewExpired=!!r&&!!q&&expired&&connected&&q.hands.length===1&&!!r.start&&!r.stack&&pendingBoundary(r);
 const positions=r?.start&&!r.stack&&dealer!==null?localLayout(r,r.start.capacity,dealer,straddle&&r.roster.length>2?1:0):null;
 if(!gameId&&!records.length&&!note)return null;
 return <Panel title="Offline hand observations" kicker="DEVICE ONLY">
  <Text style={{color:palette.muted}}>Prepare the current or next hand before disconnecting. Record physical play only. Opening counts, chip accounting and observed winners remain local until the server confirms them.</Text>
  {connected&&gameId&&<Action label={r?'Refresh hand recovery':'Prepare current or next hand'} secondary disabled={off||!!q&&pendingQueue(q)} onPress={()=>void run(prepare)}/>}
  {records.length>1&&records.map((item,i)=><Action key={item.id} label={'Table '+(i+1)+' · Hand '+queueTail(item).number} secondary={selected!==item.id} disabled={off} onPress={()=>setSelected(item.id)}/>)}
  {r&&q&&<>
   <View style={{gap:8}}>
    <Text style={{color:palette.ink,fontWeight:'600'}}>Live local standby and device handover (pilot)</Text>
    <Text style={{color:palette.muted}}>Prepare the same game on the primary and recovery standby under the same host account; optionally add up to three read-only observers. Keep the standby app open on the same local Wi-Fi. Live mode saves and acknowledges every journal change; missing acknowledgement pauses the source. Emergency takeover requires the original device to be physically disabled. Unsent observations cannot be recovered.</Text>
    {!peerLanAvailable&&<Text style={{color:palette.muted}}>Install a native pilot build with local-network support.</Text>}
    {!r.peer&&!pendingQueue(q)&&<Action label="Reserve this device as standby" secondary disabled={peerOff} onPress={()=>void run(()=>makeStandby(q))}/>}
    {r.peer?.role==='standby'&&<><Text selectable style={{color:palette.ink}}>Pairing code (share privately): {r.peer.pair}:{r.peer.secret}</Text>{field('This device Wi-Fi IPv4 address',peerAddress,setPeerAddress)}<Action label="Listen for encrypted handover" disabled={peerOff} onPress={()=>void run(()=>receivePeer(q))}/></>}
    {(!r.peer||r.peer.role==='retired'&&!r.peer.live)&&<>{field('Standby Wi-Fi IPv4 address',peerAddress,setPeerAddress)}{field('Standby pairing code',peerCode,setPeerCode)}<Action label={r.peer?'Retry same handover':'Fence this device and transfer journal'} secondary disabled={peerOff} onPress={()=>Alert.alert('Transfer hand-recording authority?','This device will remain read-only for this journal even if delivery fails. Only the matching standby may import it.',[{text:'Cancel'},{text:'Transfer',onPress:()=>void run(()=>sendPeer(q))}])}/>{!r.peer&&<>{field('This device Wi-Fi IPv4 address',localAddress,setLocalAddress)}<Text style={{color:palette.muted}}>Optional: up to three extra read-only devices. Enter one private IP and pairing code per line.</Text><TextInput accessibilityLabel="Observer addresses and pairing codes" multiline value={observerCodes} onChangeText={setObserverCodes} autoCapitalize="none" style={{minHeight:72,padding:10,color:palette.ink,backgroundColor:palette.field}}/><Action label="Enable continuous acknowledged backup" disabled={peerOff} onPress={()=>void run(()=>startLive(q))}/></>}</>}
    {(r.peer?.role==='standby'||r.peer?.role==='replica'||r.peer?.role==='released'||r.peer?.role==='observer'||r.peer?.role==='detached')&&<>{(r.peer.role==='replica'||r.peer.role==='released'||r.peer.role==='observer'||r.peer.role==='detached')&&<>{field('This device Wi-Fi IPv4 address',r.peer.live?.target??peerAddress,setPeerAddress)}<Text style={{color:palette.ink}}>Last durable {r.peer.role==='observer'?'observer':'backup'} checkpoint {r.peer.live?.sequence} · read-only</Text></>}<Action label={listening?'Stop live listener':'Start live standby listener'} disabled={listening?false:recoveryOff} onPress={()=>{if(listening){listenFlag.current=false;setListening(false);}else void run(()=>listenLive(q));}}/>{r.peer.role==='released'&&<Action label="Confirm resume after planned transfer" disabled={recoveryOff||listening} onPress={()=>Alert.alert('Resume recording on this device?','The source was fenced before releasing the journal. Stop the listener after the acknowledgement has been received, then resume here. The source cannot be reused.',[{text:'Cancel'},{text:'Resume',onPress:()=>void run(async()=>{await storePeer(q,confirmLiveRelease(q));setNote('Recording authority confirmed on this device.');})}])}/>}{r.peer.role==='replica'&&<Action label="Emergency takeover from saved backup" secondary disabled={recoveryOff||listening} onPress={()=>Alert.alert('Confirm the original host is disabled','Only continue if the original device is powered off or physically secured and will not resume this game. The last saved backup may omit the most recent physical action. Compare the table before continuing.',[{text:'Cancel'},{text:'Source disabled; take over',onPress:()=>void run(()=>takeOver(q))}])}/>}</>}
    {r.peer?.live&&(r.peer.role==='primary'||r.peer.role==='retired'||r.peer.role==='closing')&&<><Text style={{color:palette.ink}}>Checkpoint {r.peer.live.sequence} · {liveTargets(q).filter(t=>t.acknowledged===r.peer!.live!.sequence).length}/{liveTargets(q).length} devices acknowledged</Text>{liveTargets(q).map(t=><View key={t.pair}><Text style={{color:palette.muted}}>{t.observer?'Observer':'Recovery standby'} {t.target} · {t.acknowledged}</Text>{t.observer&&<Action label={'Disconnect observer '+t.target} secondary disabled={recoveryOff} onPress={()=>Alert.alert('Disconnect read-only observer?','This device keeps recording authority and the designated recovery standby remains paired. The observer will retain only a stale read-only copy. It cannot take over.',[{text:'Cancel'},{text:'Disconnect',onPress:()=>void run(async()=>{const next=removeLiveObserver(q,t.pair);await storePeer(q,next);setNote('Optional observer disconnected. Recovery standby unchanged. Retry any missing acknowledgement.');})}])}/>}</View>)}{!liveFullyAcknowledged(q)&&<Action label="Retry last saved checkpoint" disabled={recoveryOff} onPress={()=>void run(async()=>{await replicateLive(q);setNote('Exact checkpoint acknowledged by standby.');})}/>}{r.peer.role==='primary'&&<Action label="Transfer recording authority to live standby" secondary disabled={recoveryOff||!primaryReady(q)} onPress={()=>Alert.alert('Transfer to standby?','This source will be durably fenced before the standby receives recording authority.',[{text:'Cancel'},{text:'Transfer',onPress:()=>void run(()=>releaseLive(q))}])}/>}</>}
    {r.peer?.role==='primary'&&r.peer.live&&<Action label="End live backup and keep this device" secondary disabled={recoveryOff||r.peer.live.acknowledged!==r.peer.live.sequence} onPress={()=>Alert.alert('End live backup?','The standby must durably surrender its recovery authority and acknowledge the unchanged checkpoint. Optional observers become stale read-only copies. You can then restore the shared records and reconcile on this device.',[{text:'Cancel'},{text:'End backup',onPress:()=>void run(async()=>{const next=beginLiveDetach(q);await storePeer(q,next);await replicateLive(next);setNote('Standby closure confirmed. Select Finish backup closure.');})}])}/>}
    {r.peer?.role==='closing'&&<Action label="Finish backup closure" disabled={recoveryOff||!liveFullyAcknowledged(q)} onPress={()=>void run(async()=>{await storePeer(q,confirmDetachedPrimary(q));setNote('Backup ended. This device retains recording authority; restore shared records before online review.');})}/>}
    {r.peer?.role==='detached'&&<Text style={{color:palette.ink}}>Backup ended by primary. This copy is permanently read-only. Keep the listener open if the closure acknowledgement needs retrying.</Text>}
    {r.peer?.role==='retired'&&<Text style={{color:palette.ink}}>Source fenced. Do not continue recording here. Retry only to the same standby.</Text>}
   </View>
   <Text style={{color:palette.muted}}>{q.hands.length} local hand(s) prepared or queued · {offlineHandLimit} maximum before reconciliation</Text>
   {r.aux&&<View style={{gap:8}}><Text style={{color:palette.ink,fontWeight:'800'}}>Shared cash and tournament records</Text><Text style={{color:palette.muted}}>These observations travel with every acknowledged hand checkpoint. Independent editors remain locked until the recording device restores the shared records. No payment is made.</Text>
    {r.aux.cash&&<><Text style={{color:palette.muted}}>Original verified cash seats: {auxCashGame(r.aux.cash.snapshot).players.map(p=>p.seat_number).join(', ')}</Text>{r.aux.cash.drafts.map(d=><View key={d.seat} style={{gap:4}}><Text style={{color:palette.ink}}>Seat {d.seat} · {d.after[0]} entries · AUD {(d.after[1]/100).toFixed(2)} · out {d.after[2]===null?'not recorded':(d.after[2]/100).toFixed(2)}</Text><Action label={'Edit seat '+d.seat+' shared draft'} secondary disabled={off||expired} onPress={()=>{setAuxSeat(String(d.seat));setAuxCount(String(d.after[0]));setAuxIn((d.after[1]/100).toFixed(2));setAuxOut(d.after[2]===null?'':(d.after[2]/100).toFixed(2));}}/><Action label={'Discard seat '+d.seat+' shared draft'} secondary disabled={off||expired} onPress={()=>Alert.alert('Discard shared draft?','The original server record stays unchanged.',[{text:'Cancel'},{text:'Discard',onPress:()=>void run(()=>persist(r,{...r,aux:dropSharedDraft(r.aux!,r,d.seat)}))}])}/></View>)}
     {field('Shared cash seat',auxSeat,setAuxSeat)}{field('Recorded entry count',auxCount,setAuxCount)}{field('Recorded total in (AUD)',auxIn,setAuxIn)}{field('Recorded total out (blank = not recorded)',auxOut,setAuxOut)}<Action label="Save shared cash draft" disabled={off||expired} onPress={()=>void run(()=>persist(r,{...r,aux:putSharedDraft(r.aux!,r,parseCount(auxSeat,1,15),[parseCount(auxCount,0,1000),parseCents(auxIn),auxOut.trim()?parseCents(auxOut):null])}))}/></>}
    {r.aux.clock&&<><Text style={{color:palette.ink,fontWeight:'600'}}>{auxClock?'Shared clock · stage '+auxClock.level+' · '+Math.floor(auxClock.remaining/60)+':'+String(auxClock.remaining%60).padStart(2,'0')+' · '+auxClock.status:'Shared clock retained; recovery lease expired or device time differs.'}</Text>{auxClock&&<><Action label={auxClock.status==='running'?'Pause shared clock':'Resume shared clock'} disabled={off||expired||auxClock.finished&&auxClock.status==='paused'} onPress={()=>void run(()=>persist(r,{...r,aux:changeSharedClock(r.aux!,r,auxClock!.status==='running'?'pause':'resume')}))}/><Action label="Next shared blind stage" secondary disabled={off||expired||auxClock.level===r.aux.clock.record.levels.length} onPress={()=>void run(()=>persist(r,{...r,aux:changeSharedClock(r.aux!,r,'next')}))}/></>}</>}
    {!r.peer&&<Action label="Restore shared records to local editors" secondary disabled={off} onPress={()=>Alert.alert('Restore acknowledged shared records?','Existing conflicting independent records will not be overwritten. Restore locally, then review the original revisions before synchronising to PKR.',[{text:'Cancel'},{text:'Restore',onPress:()=>void run(()=>withOfflineRecordLock(q.id,async()=>{const next=await restoreSharedRecords(q);await storeQueue(q,next);setNote('Shared records restored and read back. Review the cash or clock editor separately.');}))}])}/>}
   </View>}
   {q.hands.slice(0,-1).map(h=><Text key={h.hand} style={{color:palette.ink}}>Hand {h.number} · observed result saved · awaiting ordered reconciliation</Text>)}
   <Text style={{color:palette.ink,fontWeight:'800'}}>Hand {r.number} · {r.mode} · {observedPot(r)} locally recorded pot chips</Text>
   <Text style={{color:palette.muted}}>{r.actions.length} observed actions awaiting review.{r.stack?.layout.nominal_ante?' · Ante '+r.stack.layout.nominal_ante+(r.stack.layout.nominal_ante_mode==='big_blind_first'?' chips, BB first.':' chips per player.'):''} {expired?'Recovery lease expired; records retained for online review.':'12-hour offline recovery.'}</Text>
   {!!r.board.length&&<Text style={{color:palette.ink,fontSize:20}}>{r.board.join(' ')}</Text>}
   {expired&&pendingBoundary(r)&&!r.stack&&<Text style={{color:palette.ink}}>Pending between-hand observations are retained. {connected?(q.hands.length>1?'Synchronise the earlier hands first.':'Review the actual next-hand opening counts online; the expired offline lease will not be renewed.'):'Reconnect to review them before starting or closing the game.'}</Text>}
   {(!expired||reviewExpired)&&r.start&&!r.stack&&<>
    <Text style={{color:palette.ink,fontWeight:'800'}}>Start prepared hand</Text>
    <Text style={{color:palette.muted}}>Select the physical dealer. Confirm the displayed blind positions and count every opening stack. For consecutive offline hands, counts must match the previous closing stacks plus recorded cash rebuys. Existing cash players can change seats. Verified tournament journals can record eliminated zero-stack players between hands. New guests can be registered at a prepared cash-hand boundary when the server enables this capability. Existing player identities are never merged offline. When stage evidence is available, confirm the actual next playing stage from the saved schedule; otherwise additional entries remain restricted to the prepared level.</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{r.roster.map(p=><Action key={p[0]} label={'Dealer '+p[1]} secondary={dealer!==p[1]} disabled={off} onPress={()=>setDealer(p[1])}/>)}</View>
    {r.roster.length>2&&<Action label={straddle?'Observed UTG straddle selected':'Record an observed UTG straddle'} secondary={!straddle} disabled={off} onPress={()=>setStraddle(v=>!v)}/>}
    {positions&&<Text style={{color:palette.ink}}>Dealer {positions.dealer_seat} · Small blind {positions.sb_seat} · Big blind {positions.bb_seat}{positions.straddle?' · UTG straddle selected':''}</Text>}
    {r.termsCapable&&<>{r.stage?<Text style={{color:palette.ink}}>Verified stage {r.stage.after[1]} · {r.stage.levels[r.stage.after[1]-1][1]} / {r.stage.levels[r.stage.after[1]-1][2]} · ante {r.stage.levels[r.stage.after[1]-1][3]}</Text>:<>{field('Nominal small blind (chips)',smallBlind,setSmallBlind)}{field('Nominal big blind (chips)',bigBlind,setBigBlind)}</>}{r.anteCapable&&<>{!r.stage&&field(bbAnte?'Agreed big-blind ante (0 = none)':'Agreed equal ante per player (0 = none)',ante,setAnte)}<Action label={bbAnte?'Convention: big blind first (tap for individual)':'Convention: individual (tap for big blind first)'} secondary disabled={off} onPress={()=>setBbAnte(v=>!v)}/><Text style={{color:palette.muted}}>Count opening stacks before contributions. For the BB-first convention, reserve the live big blind before recording its separate actual ante; no zero-chip ante is entered. Individual antes are capped at each verified opening stack. Do not record a zero-chip blind; review the resulting individual contribution tiers before recording actual winners.</Text></>}</>}
    {((r.guestCapable&&r.cash)||tournamentRegistrationAvailable(r))&&!r.stack&&!expired&&<View style={{gap:8}}>
      <Text style={{color:palette.ink,fontWeight:'600'}}>Register a new {r.tournamentGuestTerms?'tournament':'cash'} guest</Text>
      <Text style={{color:palette.muted}}>Only a genuinely new guest. Record counted chips and the actual observed buy-in. Any name or seat collision on reconnect blocks reconciliation.</Text>
      {field('Guest name',guestName,setGuestName)}{field('Available seat',guestSeat,setGuestSeat)}{r.tournamentGuestTerms?<Text style={{color:palette.ink}}>Configured starting chips: {r.tournamentGuestTerms[0]} · Initial entry: AUD {(r.tournamentGuestTerms[1]/100).toFixed(2)}. Confirm the actual entry record before registering.</Text>:<>{field('Opening chips',guestChips,setGuestChips)}{field('Recorded buy-in (AUD)',guestCash,setGuestCash)}</>}
      <Action label={r.tournamentGuestTerms&&r.start!.previous>0?"Confirm late tournament registration":"Register guest locally"} disabled={off} onPress={()=>{
       const register=()=>void run(async()=>{
       const guest:ObservedGuest=['manual_offline_'+Crypto.randomUUID(),parseCount(guestSeat,1,r.start!.capacity),guestName.trim(),r.tournamentGuestTerms?.[0]??parseCount(guestChips,1,1000000000),r.tournamentGuestTerms?.[1]??parseCents(guestCash)];
       await storeQueue(q,r.tournamentGuestTerms?addPreparedTournamentGuest(q,guest,Date.now(),r.start!.previous>0):addPreparedGuest(q,guest));
       setCounts(old=>({...old,[guest[1]]:String(guest[3])}));setGuestName('');setGuestSeat('');setGuestChips('');setGuestCash('');setNote('Guest registered provisionally; server confirmation is pending.');
       });
       if(r.tournamentGuestTerms&&r.start!.previous>0)Alert.alert('Approve late entry before the configured cutoff?','Confirm your tournament permits this guest to join now, that the configured stage cutoff has not passed, and that the recorded entry and starting chips are correct. Existing stacks are unchanged.',[{text:'Cancel'},{text:'Approve entry',onPress:register}]);else register();
      }}/>
    </View>}
    {r.roster.map(p=><View key={p[0]}>{field('Seat '+p[1]+((r.cashGuestPrefix??r.tournamentGuestPrefix)?.find(g=>g[0]===p[0])?' · '+(r.cashGuestPrefix??r.tournamentGuestPrefix)!.find(g=>g[0]===p[0])![2]:'')+' opening chips',counts[p[1]]??'',v=>setCounts(old=>({...old,[p[1]]:v})) )}</View>)}
    <Action label={reviewExpired?'Review and confirm observed opening counts online':'Confirm counts and start local hand'} disabled={off||dealer===null} onPress={()=>Alert.alert('Confirm physical opening counts?',reviewExpired?'Confirm an actual next hand and its observed opening counts. The original records must still match PKR. This does not renew offline recording access.':'Start this hand on this device only.',[{text:'Cancel'},{text:'Confirm',onPress:()=>void run(()=>confirmPreparedCounts(r))}])}/>
   </>}
   {!expired&&!r.result&&(!r.start||!!r.stack)&&<>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{r.roster.map(p=><Action key={p[0]} label={'Seat '+p[1]} secondary={seat!==p[1]} disabled={off} onPress={()=>setSeat(p[1])}/>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{observedStreets.map(s=><Action key={s} label={s} secondary={s!==street} disabled={off} onPress={()=>setStreet(s)}/>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{observedActions.filter(a=>a==='ante'?!!r.stack?.layout.nominal_ante&&r.stack.layout.nominal_ante_mode!=='big_blind_first':a==='bbante'?r.stack?.layout.nominal_ante_mode==='big_blind_first':true).map(a=><Action key={a} label={a} secondary={a!==action} disabled={off} onPress={()=>setAction(a)}/>)}</View>
    {field('Observed chips',chips,setChips)}
    <Action label="Save observed action locally" disabled={off||seat===null||r.actions.length>=200} onPress={()=>void run(()=>add(r))}/>
    {field('Observed board cards (A♠ K♥ T♦)',board,setBoard)}
    <Action label="Save observed board locally" secondary disabled={off} onPress={()=>void run(async()=>{await persist(r,setObservedBoard(r,parseBoard(board)));setNote('Observed board saved locally.');})}/>
   </>}
   {accounting&&<>
    <Text style={{color:palette.ink,fontWeight:'800'}}>Local chip accounting</Text>
    {(closed?.audit??accounting.audit).stacks.map(s=><Text key={s.seat_number} style={{color:palette.ink}}>{s.display_name}: {s.closing_chips} chips · contributed {s.contributed_chips}{closed?' · won '+s.won_chips+' · returned '+s.returned_chips:''}</Text>)}
    <Text style={{color:palette.muted}}>Opening total {accounting.audit.opening_total} · {closed?'closing total '+closed.audit.closing_total:'recorded chips '+accounting.audit.recorded_pot_chips} · local only</Text>
    {accounting.pots.uncalledReturns.map(p=><Text key={p.display_name} style={{color:palette.muted}}>Uncalled chips: {p.display_name} · {p.chips}</Text>)}
    {!r.result&&accounting.pots.pots.length>0&&!expired&&<>
     <Text style={{color:palette.ink,fontWeight:'800'}}>Record observed winners</Text>
     {completion&&!completion.ready&&<Text style={{color:palette.muted}}>{completion.reason}</Text>}
     {accounting.pots.pots.map(p=><View key={p.potIdx} style={{gap:4}}>
      <Text style={{color:palette.ink}}>{p.label} · {p.chips} chips</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{p.eligible.map(n=>{const number=Number(n.slice(5)),picked=(choices[p.potIdx]??[]).includes(number);return <Action key={n} label={n} secondary={!picked} disabled={off} onPress={()=>setChoices(old=>({...old,[p.potIdx]:picked?(old[p.potIdx]??[]).filter(x=>x!==number):[...(old[p.potIdx]??[]),number]}))}/>})}</View>
     </View>)}
     <Action label="Save observed result locally" disabled={off||!completion?.ready||accounting.pots.pots.some(p=>!(choices[p.potIdx]?.length))} onPress={()=>Alert.alert('Record actual observed winners?','Confirm every pot winner against the physical game. This does not transfer money or confirm a club result.',[{text:'Cancel'},{text:'Record',onPress:()=>void run(async()=>{await persist(r,recordLocalResult(r,'native-result-'+Crypto.randomUUID(),accounting.pots.pots.map(p=>choices[p.potIdx]??[])));setNote('Local result saved. Review and synchronise when connected.');})}])}/>
    </>}
    {closed&&<>
     {closed.result.pot_winners.map(p=><Text key={p.potIdx} style={{color:palette.ink}}>{p.label}: {p.winnerName} · {p.chips}</Text>)}
     {!expired&&!r.terminal&&<Action label="Clear local result" secondary disabled={off} onPress={()=>Alert.alert('Clear local result?','This does not undo a result already saved to PKR.',[{text:'Cancel'},{text:'Clear',onPress:()=>void run(async()=>{await persist(r,clearLocalResult(r));setChoices({});})}])}/>}
     {!expired&&r.cash&&<View style={{gap:8}}>
      <Text style={{color:palette.ink,fontWeight:'800'}}>Observed cash changes before next hand</Text>
      <Text style={{color:palette.muted}}>Only record additional physical chips and the actual additional recorded cash amount. Leave both rebuy fields blank for unchanged amounts. Existing players can move to a vacant seat or swap seats; record both sides of a swap. One additional entry per player per boundary. No money is transferred.</Text>
      {r.roster.map(p=><View key={p[0]} style={{gap:6}}><Text style={{color:palette.ink}}>Seat {p[1]} · {closed.audit.stacks.find(x=>x.seat_number===p[1])?.closing_chips} closing chips</Text>
       {field('Additional chips',rebuyChips[p[1]]??'',v=>setRebuyChips(old=>({...old,[p[1]]:v})))}
       {field('Additional cash ($)',rebuyCash[p[1]]??'',v=>setRebuyCash(old=>({...old,[p[1]]:v})))}
       {r.cashIdentityVersion===2&&field('New physical seat (blank to keep)',seatMoves[p[1]]??'',v=>setSeatMoves(old=>({...old,[p[1]]:v})))}
      </View>)}
     </View>}
     {!expired&&!r.terminal&&r.stage&&<View style={{gap:6}}><Text style={{color:palette.ink,fontWeight:'800'}}>Actual playing stage for the following hand</Text><Text style={{color:palette.muted}}>Confirm the physically observed stage. Breaks cannot start a hand. Forward changes reconcile to a paused server clock before the next hand and entry receipts are written together.</Text>{r.stage.levels.filter(l=>!l[5]&&l[0]>=r.stage!.after[1]).map(l=><Action key={l[0]} label={'Stage '+l[0]+' · '+l[1]+'/'+l[2]+' · ante '+l[3]} secondary={stageChoice!==l[0]} disabled={off} onPress={()=>{setStageChoice(l[0]);setEntryKinds({});setEntryCash({});}}/>)}</View>}
     {!expired&&!r.terminal&&selectedPolicy&&<View style={{gap:6}}>
      <Text style={{color:palette.ink,fontWeight:'800'}}>Observed additional tournament entries · Level {selectedPolicy[0]}</Text>
      <Text style={{color:palette.muted}}>Record actual additional chips and cash already observed, one entry per player per boundary. Reconciliation checks the saved stage schedule and entry configuration. No payment is made.</Text>
      {r.roster.map(p=><View key={p[0]} style={{gap:4}}><Text style={{color:palette.ink}}>Seat {p[1]} · {closed.audit.stacks.find(x=>x.seat_number===p[1])?.closing_chips} closing chips</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{(['rebuy','addon'] as const).filter(kind=>kind==='rebuy'?selectedPolicy[2]===1&&selectedPolicy[0]<=selectedPolicy[3]:selectedPolicy[4]===1&&selectedPolicy[5]>0).map(kind=><Action key={kind} label={(entryKinds[p[1]]===kind?'Selected · ':'')+kind+' · '+(kind==='rebuy'?selectedPolicy[1]:selectedPolicy[5])+' chips'} secondary={entryKinds[p[1]]!==kind} disabled={off||eliminatedSeats.includes(p[1])} onPress={()=>{setEntryKinds(old=>{const next={...old};if(next[p[1]]===kind)delete next[p[1]];else next[p[1]]=kind;return next;});setEntryCash(old=>({...old,[p[1]]:''}));}}/>)}</View>{entryKinds[p[1]]&&field('Actual additional cash ($)',entryCash[p[1]]??'',v=>setEntryCash(old=>({...old,[p[1]]:v})))}</View>)}
     </View>}
     {!expired&&!r.terminal&&r.tournamentEntriesRevision&&<View style={{gap:6}}>
      <Text style={{color:palette.ink,fontWeight:'800'}}>Confirm observed tournament eliminations</Text>
      <Text style={{color:palette.muted}}>Select players with zero closing chips in the actual finishing order, lowest place first. Tap again to remove a selection. No automatic finishing order is assigned. Confirm the final finishing order if only one funded player remains. Record additional chips above only when the confirmed stage permits them; otherwise reconnect.</Text>
      {closed.audit.stacks.filter(p=>p.closing_chips===0).map(p=><Action key={p.seat_number} label={(eliminatedSeats.includes(p.seat_number)?'Confirmed '+(eliminatedSeats.indexOf(p.seat_number)+1)+' · ':'Review · ')+'Seat '+p.seat_number} secondary={!eliminatedSeats.includes(p.seat_number)} disabled={off||!!entryKinds[p.seat_number]} onPress={()=>setEliminatedSeats(old=>old.includes(p.seat_number)?old.filter(x=>x!==p.seat_number):[...old,p.seat_number])}/>)}
     </View>}
     {r.terminal&&<View style={{gap:6}}><Text style={{color:palette.ink,fontWeight:'800'}}>Final finishing order recorded locally</Text><Text style={{color:palette.muted}}>Remaining player: seat {r.roster.find(p=>p[0]===r.terminal!.survivor)?.[1]}. Synchronise, pause the saved clock and review the existing tournament results. No payments or settlement have been executed.</Text>{r.terminal.eliminations.map((e,i)=><Text key={e[2]} style={{color:palette.ink}}>Place {r.roster.length-i} · Seat {e[1]}</Text>)}</View>}
     {!expired&&!r.terminal&&!!r.tournamentEntriesRevision&&closed.audit.stacks.filter(p=>p.closing_chips>0).length===1&&<Action label="Record final tournament finishing order" disabled={off||hasAdditionalEntries||eliminatedSeats.length!==r.roster.length-1} onPress={()=>Alert.alert('Confirm the observed tournament finish?','Record the final eliminations and remaining player. This does not settle the game or transfer money.',[{text:'Cancel'},{text:'Record',onPress:()=>void run(async()=>{await persist(r,recordTournamentFinish(r,selectedEliminations(r)));setNote('Final finishing order saved locally. Synchronise before reviewing tournament results.');})}])}/>}
     {!expired&&!r.terminal&&(!r.tournamentEntriesRevision||remainingAfterEntries>1)&&<Action label="Prepare following local hand" secondary disabled={off||q.hands.length>=offlineHandLimit} onPress={()=>Alert.alert('Prepare the following hand?','Review physical closing counts, any observed additional cash, seat changes and confirmed eliminations. The next hand and supported boundary records will be reconciled together.',[{text:'Cancel'},{text:'Prepare',onPress:()=>void run(()=>prepareFollowing(q))}])}/>}

    </>}
   </>}
   {r.actions.slice(-20).map(a=><Text key={a.id} style={{color:palette.ink}}>Seat {a.seat} · {a.street} · {a.action} · {a.chips}</Text>)}
   {connected&&q.hands.some(pendingHand)&&<Action label="Review and synchronise queued hands" disabled={off||!!r.peer||!!r.aux} onPress={()=>Alert.alert('Review local hand queue?',q.hands.filter(pendingHand).length+' pending hand(s). PKR confirms the oldest first and stops on a conflict or uncertain write. Remaining hands stay on this device.',[{text:'Cancel'},{text:'Synchronise',onPress:()=>void run(()=>review(q))}])}/>}
   <Action label="Discard local hand queue" secondary disabled={off||!!r.peer||!!r.aux} onPress={()=>Alert.alert('Discard local observations?','This permanently removes all queued observations for this table. Already saved server records remain unchanged.',[{text:'Cancel'},{text:'Discard',style:'destructive',onPress:()=>void run(async()=>{await storeQueue(q,null);if(active.current)setAttempt(n=>n+1)})}])}/>
  </>}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
 </Panel>
}
