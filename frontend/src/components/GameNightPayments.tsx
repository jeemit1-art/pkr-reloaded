'use client';
import SectionStrip from '@/components/SectionStrip';
import {gameScopedPaymentRows} from '@/lib/payment-game-scope';
import {rememberPaymentReturn,consumePaymentReturn} from '@/lib/payment-return';
import {restoreDirectoryPosition} from '@/lib/directory-return';

import {useEffect,useMemo,useRef,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import AppDialog from '@/components/AppDialog';
import FinancialIntegrityReview from '@/components/FinancialIntegrityReview';
import {api,fmt,type Event} from '@/lib/api';
import {resultSettlementNote} from '@/lib/player-financial-view';
import {paymentBucket,isDuePayment,isDisputedPayment,paymentStateLabel} from '@/lib/payment-state';
import PaymentHistoryPanel from '@/lib/PaymentHistoryPanel';
import {validCorrectionReason} from '@/lib/payment-history-contract';
import {paymentAgeLabel} from '@/lib/payment-age';
import {paymentSelection,paymentSelectionToken,savedPaymentTone} from '@/lib/payment-selection-view';
import {paymentReview} from '@/lib/payment-review';
import {paymentFilterOptions} from '@/lib/payment-filters';
import {historyStateForQueryUpdate,preservePageScrollForNavigation} from '@/lib/page-scroll';
import {buildPrivatePayment,normaliseWhatsappPhone,whatsappUrl,isShareablePayment} from '@/lib/whatsapp-sharing';
import {loadRoomTransfers,outstandingRoomTransfers,totalTransferCents,type RoomTransferLoad,type RoomTransferRecord} from '@/lib/room-payment-schedule';
import {canTakePaymentAction,paymentWorkspaceView,workspacePaymentRows,paymentParticipantBalances,samePaymentRecord,paymentRowKey,readPaymentOverviewQuery,
 type PaymentSection,type PaymentAction,type PaymentControlState,type PaymentStatusFilter} from '@/lib/payment-overview';

type ManagerStatus='paid'|'owed'|'not_received';
type Action=PaymentAction|'record_owed'|'record_not_received';
type Pending={kind:'single';row:RoomTransferRecord;action:Action}|{kind:'bulk';rows:RoomTransferRecord[];status:'paid'|'owed';excluded:number};
type LedgerState={roomId:string;memberId:string;phase:'loading'|'ready'|'error';data?:RoomTransferLoad;error?:string};
const gameDate=(stamp:number)=>new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'Australia/Brisbane'}).format(new Date(stamp*1000));
const sections:readonly {id:PaymentSection;label:string}[]=[{id:'outstanding',label:'Outstanding'},{id:'confirmations',label:'Confirmations'},{id:'history',label:'History'},{id:'reconciliation',label:'Reconciliation'}];
const labels:Record<PaymentStatusFilter,string>={all:'All records',owed:paymentStateLabel('owed'),payer_claimed:paymentStateLabel('payer_claimed'),not_received:paymentStateLabel('not_received'),paid:paymentStateLabel('paid'),legacy:paymentStateLabel('legacy')};
const actionLabels:Record<Action,string>={sent:'Mark as sent',received:'Confirm received',not_received:'Report not received',record_paid:'Record paid',record_owed:'Record unpaid',record_not_received:'Record not received'};
const statusFor=(action:Action):ManagerStatus|'payer_claimed'=>action==='sent'?'payer_claimed':action==='received'||action==='record_paid'?'paid':action==='record_owed'?'owed':'not_received';
const isManagerAction=(a:Action)=>a==='record_paid'||a==='record_owed'||a==='record_not_received';
const eligible=(r:RoomTransferRecord)=>!!r.transfer.id&&r.game.status==='settled'&&r.transfer.status!=='legacy'&&Number.isSafeInteger(r.transfer.amount)&&r.transfer.amount>0;
const message=(e:unknown,fallback:string)=>e instanceof Error?e.message:fallback;

export default function GameNightPayments(){
 const router=useRouter(),routeQuery=useSearchParams().toString();
 // Next and the Cloudflare-compatible router do not both notify
 // useSearchParams after a native history.replaceState. Keep the displayed
 // query in sync with the real browser URL, including back/forward navigation.
 // This is presentation state only; it cannot change settlement records.
 const [queryString,setQueryString]=useState(routeQuery);
 useEffect(()=>{
  const sync=()=>setQueryString(new URLSearchParams(window.location.search).toString());
  sync();window.addEventListener('popstate',sync);
  return()=>window.removeEventListener('popstate',sync);
 },[routeQuery]);
 const params=useMemo(()=>new URLSearchParams(queryString),[queryString]);
 const query=readPaymentOverviewQuery(params),gameFilter=params.get('paymentGame')||'',transferFilter=params.get('paymentTransfer')||'';
 const [legacyAnchor,setLegacyAnchor]=useState(false);
 const [rooms,setRooms]=useState<Event[]>([]),[memberId,setMemberId]=useState<string|null>(null),[preferredRoom,setPreferredRoom]=useState('');
 const [loadingAccount,setLoadingAccount]=useState(true),[accountError,setAccountError]=useState(''),[accountRefresh,setAccountRefresh]=useState(0);
 const [ledgerState,setLedgerState]=useState<LedgerState|null>(null),[ledgerRefresh,setLedgerRefresh]=useState(0);
 const [controls,setControls]=useState<Record<string,PaymentControlState>>({});
 const [notice,setNotice]=useState(''),[pending,setPending]=useState<Pending|null>(null),[actionError,setActionError]=useState('');
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[visibleLimit,setVisibleLimit]=useState(20),[selection,setSelection]=useState<string[]>([]);
 const [integrityOpen,setIntegrityOpen]=useState(false),[groupOpen,setGroupOpen]=useState(false);
 const lock=useRef(false),recordsHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{const update=()=>setLegacyAnchor(window.location.hash==='#pkr-settlement');update();window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);
 useEffect(()=>{
  let live=true;setLoadingAccount(true);setAccountError('');
  Promise.all([api.auth.me(),api.events.list()]).then(([user,available])=>{
   if(!live)return;
   if(!user?.id)throw new Error('Your account could not be verified.');
   let preferred='';try{preferred=localStorage.getItem('pkr_preferred_room')||'';}catch{}
   setMemberId(user.id);setRooms(available);setPreferredRoom(preferred);
  }).catch(e=>{if(live){setMemberId(null);setRooms([]);setAccountError(message(e,'Your account could not be loaded.'));}})
   .finally(()=>{if(live)setLoadingAccount(false);});
  return()=>{live=false;};
 },[accountRefresh]);
 const requestedRoom=params.get('room');
 // A stale or unauthorised explicit room must not silently show another club's records.
 const room=requestedRoom?rooms.find(item=>item.id===requestedRoom):rooms.find(item=>item.id===preferredRoom)||rooms.find(item=>item.status!=='ended')||rooms[0];
 const roomId=room?.id||'',canManage=room?.role==='host'||room?.role==='cohost';
 const view=paymentWorkspaceView(params,canManage,legacyAnchor),scope=view.scope,section=view.section;
 useEffect(()=>{setIntegrityOpen(false);setGroupOpen(false);setSelection([]);setPending(null);setNotice('');},[roomId]);
 useEffect(()=>{
  if(!roomId||!memberId||loadingAccount||accountError)return;
  const controller=new AbortController(),identity={roomId,memberId};
  setLedgerState({...identity,phase:'loading'});setControls({});
  loadRoomTransfers(roomId,undefined,controller.signal).then(async data=>{
   if(controller.signal.aborted)return;
   setLedgerState({...identity,phase:'ready',data});
   const ids=[...new Set(outstandingRoomTransfers(data.records).filter(row=>row.transfer.from===memberId||row.transfer.to===memberId).map(row=>row.game.id))];
   for(let offset=0;offset<ids.length;offset+=4){
    if(controller.signal.aborted)return;
    const batch=ids.slice(offset,offset+4),results=await Promise.allSettled(batch.map(id=>api.games.settlementControl(id)));
    if(controller.signal.aborted)return;
    setControls(previous=>{const next={...previous};results.forEach((item,index)=>{
     next[batch[index]]=item.status==='fulfilled'&&item.value.game_id===batch[index]&&typeof item.value.enabled==='boolean'?
      item.value.enabled?'enabled':'not_started':'unavailable';
    });return next;});
   }
  }).catch(e=>{if(!controller.signal.aborted)setLedgerState({...identity,phase:'error',error:message(e,'Payment records could not be loaded.')});});
  return()=>controller.abort();
 },[roomId,memberId,ledgerRefresh,loadingAccount,accountError]);
 useEffect(()=>{setVisibleLimit(20);setSelection([]);},[queryString]);
 const current=ledgerState?.roomId===roomId&&ledgerState.memberId===memberId?ledgerState:null;
 const ledger=current?.phase==='ready'?current.data:null;
 const ledgerError=current?.phase==='error'?current.error||'Payment records could not be loaded.':'';
 const loading=loadingAccount||!!roomId&&!!memberId&&!ledger&&!ledgerError&&!accountError;
 const ready=!!ledger&&!loadingAccount&&!accountError&&!!memberId;
 useEffect(()=>{
  if(!ready||!memberId||!roomId)return;
  const saved=consumePaymentReturn(memberId,roomId);if(!saved)return;
  setVisibleLimit(saved.limit);return restoreDirectoryPosition(saved.position);
 },[ready,memberId,roomId,queryString]);
 const invalidTransferScope=!!transferFilter&&!gameFilter;
 const records=useMemo(()=>invalidTransferScope?[]:(ledger?.records||[]).filter(({game,transfer:t})=>(!gameFilter||game.id===gameFilter)&&(scope==='club'||t.from===memberId||t.to===memberId)),[ledger,scope,memberId,gameFilter,invalidTransferScope]);
 const filteredGame=gameFilter&&ledger?[...ledger.records.map(r=>r.game),...ledger.unavailable,...ledger.gamesWithoutTransfers].find(g=>g.id===gameFilter&&g.event_id===roomId):undefined;
 const unavailable=(ledger?.unavailable||[]).filter(g=>!gameFilter||g.id===gameFilter);
 const partial=!!ledger&&(invalidTransferScope||(gameFilter?!filteredGame||unavailable.length>0:unavailable.length>0)||records.some(r=>r.transfer.status==='legacy'));
 const open=outstandingRoomTransfers(records),due=open.filter(r=>isDuePayment(r.transfer.status)),confirmation=open.filter(r=>paymentBucket(r.transfer.status)==='confirmation');
 const paid=records.filter(r=>paymentBucket(r.transfer.status)==='paid'),disputed=records.filter(r=>isDisputedPayment(r.transfer.status));
 const payable=scope==='mine'?due.filter(r=>r.transfer.from===memberId):due;
 const receivable=scope==='mine'?due.filter(r=>r.transfer.to===memberId):confirmation;
 const exactAvailable=!transferFilter||gameScopedPaymentRows(records,gameFilter,transferFilter).length===1;
 const visible=exactAvailable?gameScopedPaymentRows(workspacePaymentRows(records,memberId||'',view,query),gameFilter,transferFilter):[];
 const balances=paymentParticipantBalances(records);
 const pageRows=visible.slice(0,visibleLimit);
 const selectionScope=JSON.stringify([roomId,memberId,scope,section,queryString,accountRefresh,ledgerRefresh]);
 const selectedView=paymentSelection(pageRows,roomId,selectionScope,selection,ready&&canManage&&scope==='club'&&section==='reconciliation',eligible);
 const selectedTokens=new Set(selectedView.selected.map(r=>paymentSelectionToken(selectionScope,r)));
 const amount=(rows:RoomTransferRecord[])=>!ready||partial?'—':fmt(totalTransferCents(rows));
 const statusOptions:PaymentStatusFilter[]=paymentFilterOptions(section);
 const hasFilters=!!transferFilter||view.allOpen||!!query.search||!!query.from||!!query.to||view.direction!=='all'||!!view.playerId||section==='history'&&view.status!=='paid'||section==='outstanding'&&view.status!=='all'||section==='reconciliation'&&view.status!=='all';
 const invalidRange=!!query.from&&!!query.to&&query.from>query.to;
 const clear={paymentTransfer:null,paymentGroup:null,paymentStatus:null,paymentPlayer:null,paymentSearch:null,paymentFrom:null,paymentTo:null,paymentOpen:null};
 function updateQuery(values:Record<string,string|null>,navigate=false){
  if(lock.current)return;
  const url=new URL(window.location.href);
  url.hash='';url.searchParams.delete('paymentsView');url.searchParams.delete('payments');
  url.searchParams.set('paymentSection',section);url.searchParams.set('paymentsScope',scope);url.searchParams.set('paymentStatus',view.status);url.searchParams.set('paymentGroup',view.direction);if(view.allOpen)url.searchParams.set('paymentOpen','all');
  for(const [key,value] of Object.entries(values)){if(value===null||value==='')url.searchParams.delete(key);else url.searchParams.set(key,value);}
  const target=url.pathname+url.search;
  if(target===window.location.pathname+window.location.search&&!window.location.hash)return;
  if(navigate){preservePageScrollForNavigation(target);router.push(target,{scroll:false});}
  else {
   window.history.replaceState(historyStateForQueryUpdate(window.history.state),'',target);
   // Apply the same exact URL locally even when the adapter does not emit a
   // router search-parameter update. No duplicate navigation or API write.
   setQueryString(url.searchParams.toString());
  }
  setLegacyAnchor(false);
 }
 function goSection(next:PaymentSection,status?:PaymentStatusFilter,direction?:'pay'|'receive',summary=false){
  updateQuery({...clear,paymentSection:next,
   ...(next==='reconciliation'?{paymentsScope:'club'}:{}),paymentStatus:status||null,paymentGroup:direction||null},true);
 }
 function switchScope(next:'mine'|'club'){updateQuery({...clear,paymentsScope:next,paymentSection:'outstanding'},true);}
 function chooseRoom(id:string){
  if(busy||!rooms.some(r=>r.id===id))return;
  setPreferredRoom(id);try{localStorage.setItem('pkr_preferred_room',id);}catch{}
  window.dispatchEvent(new CustomEvent('pkr:room-changed',{detail:id}));
  updateQuery({...clear,room:id,paymentGame:null,paymentsScope:'mine',paymentSection:'outstanding'},true);
 }
 function refresh(){
  if(lock.current)return;
  setNotice('');setSelection([]);
  if(accountError){setAccountRefresh(n=>n+1);return;}
  if(roomId&&memberId)setLedgerState({roomId,memberId,phase:'loading'});
  setLedgerRefresh(n=>n+1);
 }
 function openGameId(gameId:string){
  if(lock.current||!ready||!memberId||!roomId)return;
  rememberPaymentReturn(memberId,roomId,gameId,visibleLimit);
  router.push('/games/'+encodeURIComponent(gameId)+'?from=payments');
 }
 function openGame(row:RoomTransferRecord){openGameId(row.game.id);}
 function allowed(row:RoomTransferRecord,action:Action){
  if(!ready||!eligible(row)||!memberId)return false;
  if(isManagerAction(action))return canManage&&scope==='club'&&row.transfer.status!==statusFor(action);
  return canTakePaymentAction(row,action as PaymentAction,{memberId,canManage,control:controls[row.game.id]});
 }
 function chooseAction(row:RoomTransferRecord,action:Action){
  if(!lock.current&&allowed(row,action)){setActionError('');setReason('');setPending({kind:'single',row,action});}
 }
 async function verifyManager(){
  const [identity,available]=await Promise.all([api.auth.me(),api.events.list()]);
  if(identity.id!==memberId||!available.some(r=>r.id===roomId&&(r.role==='host'||r.role==='cohost')))throw new Error('Verified host or co-host access is required.');
 }
 async function currentRows(expected:RoomTransferRecord[],manager:boolean){
  if(manager)await verifyManager();
  const fresh=await loadRoomTransfers(roomId);
  return expected.map(row=>{
   const saved=fresh.records.find(item=>paymentRowKey(item)===paymentRowKey(row));
   if(!saved||!samePaymentRecord(row,saved)||!eligible(saved))throw new Error('A saved payment changed. Refresh and review before trying again.');
   return saved;
  });
 }
 function setVerifiedLedger(data:RoomTransferLoad){
  if(memberId)setLedgerState({roomId,memberId,phase:'ready',data});
 }
 async function confirmAction(){
  if(!pending||lock.current||!memberId)return;
  const expected=pending.kind==='single'?[pending.row]:pending.rows;
  const manager=pending.kind==='bulk'||isManagerAction(pending.action);
  if(manager&&(!canManage||scope!=='club'||!validCorrectionReason(reason)))return;
  const target=pending.kind==='single'?statusFor(pending.action):pending.status;
  lock.current=true;setBusy(true);setActionError('');setNotice('');
  let attempted=false;
  try{
   const fresh=await currentRows(expected,manager);
   if(pending.kind==='single'){
    const row=fresh[0],action=pending.action;
    if(!manager){
     const gate=await api.games.settlementControl(row.game.id);
     if(gate.game_id!==row.game.id||!canTakePaymentAction(row,action as PaymentAction,{memberId,canManage,control:gate.enabled===true?'enabled':'not_started'}))throw new Error('Payment confirmation is not available. Refresh or ask your host.');
     attempted=true;
     const result=await api.games.respondToTransfer(row.game.id,row.transfer.id!,action as 'sent'|'received'|'not_received',paymentReview(pending.row.game,pending.row.transfer));
     if(!result.ok||result.status!==target)throw new Error('The response could not be verified.');
    }else{
     attempted=true;
     const result=await api.games.setTransferStatus(row.game.id,row.transfer.id!,target as ManagerStatus,reason.trim(),paymentReview(pending.row.game,pending.row.transfer));
     if(!result.ok)throw new Error('The response could not be verified.');
    }
   }else{
    const games=new Map<string,string[]>();
    for(const row of fresh){const ids=games.get(row.game.id)||[];ids.push(row.transfer.id!);games.set(row.game.id,ids);}
    for(const [id,ids] of games){for(let offset=0;offset<ids.length;offset+=100){attempted=true;const batch=ids.slice(offset,offset+100),result=await api.games.bulkTransferStatus(id,batch,pending.status,reason.trim(),batch.map(tid=>{const original=expected.find(r=>r.game.id===id&&r.transfer.id===tid);return original?paymentReview(original.game,original.transfer):undefined}));if(!result.ok||result.status!==pending.status||result.updated!==batch.length)throw new Error('The bulk update may be incomplete.');}}
   }
   const saved=await loadRoomTransfers(roomId);
   if(expected.some(row=>!saved.records.some(item=>paymentRowKey(item)===paymentRowKey(row)&&samePaymentRecord({...row,transfer:{...row.transfer,status:target}},item)&&(target==='paid'?typeof item.transfer.paid_at==='number'&&item.transfer.paid_at>0:item.transfer.paid_at==null))))
    throw new Error('The saved payment status could not be verified.');
   setVerifiedLedger(saved);setPending(null);setSelection([]);
   setNotice(target==='payer_claimed'?'Marked as sent. The recipient still needs to confirm.':target==='paid'?'Verified in the saved ledger as paid.':target==='not_received'?'Verified as not received.':'Verified as outstanding.');
  }catch(e){
   if(attempted){
    setPending(null);setSelection([]);
    try{setVerifiedLedger(await loadRoomTransfers(roomId));}catch{setLedgerRefresh(n=>n+1);}
    setNotice(message(e,'Payment update could not be verified.')+' Review the latest saved records before retrying; some changes may have been applied.');
   }else setActionError(message(e,'Payment update could not be completed.'));
  }finally{lock.current=false;setBusy(false);}
 }
 function chooseBulk(status:'paid'|'owed'){
  const rows=selectedView[status];
  if(!canManage||scope!=='club'||section!=='reconciliation'||lock.current||!rows.length||selectedView.amount===null)return;
  setActionError('');setReason('');setPending({kind:'bulk',rows,status,excluded:selectedView.selected.length-rows.length});
 }
 async function privateReminder(row:RoomTransferRecord){
  if(lock.current||!canManage||scope!=='club'||!row.game.results_token||!eligible(row)||!isShareablePayment(row.transfer.status))return;
  // Open only in direct response to a tap, then verify the immutable record and recipient.
  const popup=window.open('about:blank','_blank');
  if(popup)popup.opener=null;
  lock.current=true;setBusy(true);setNotice('');
  try{
   await verifyManager();
   const [data,contacts]=await Promise.all([api.games.results(row.game.results_token),api.events.phoneContacts(roomId)]);
   const saved=data.transfers?.find(t=>t.id===row.transfer.id);
   if(data.game.id!==row.game.id||data.game.event_id!==roomId||data.game.status!=='settled'||data.game.variance!==0||!saved||
     saved.from!==row.transfer.from||saved.to!==row.transfer.to||saved.amount!==row.transfer.amount||saved.status!==row.transfer.status||!isShareablePayment(saved.status))
    throw new Error('Payment details changed or are not reconciled. Refresh before reminding.');
   const targetId=saved.status==='payer_claimed'?saved.to:saved.from;
   const matches=contacts.contacts.filter(c=>c.status==='joined'&&c.user_id===targetId);
   const phone=matches.length===1?normaliseWhatsappPhone(matches[0].phone):'';
   const text=buildPrivatePayment({room:room?.name||'PKR poker club',date:gameDate(data.game.scheduled_at),transfer:saved,gameUrl:window.location.origin+'/games/results/'+encodeURIComponent(row.game.results_token)});
   if(popup&&phone){popup.location.replace(whatsappUrl(text,'+'+phone));setNotice('Private WhatsApp draft opened. Check the recipient and tap Send.');}
   else {popup?.close();await navigator.clipboard.writeText(text);setNotice('Private reminder copied. Send it only to the intended player.');}
  }catch(e){popup?.close();setNotice('Nothing was sent. '+message(e,'Could not verify the reminder.'));}
  finally{lock.current=false;setBusy(false);}
 }
 const summaryMetrics=scope==='mine'?
  [{label:'To pay',rows:payable,tone:'loss',section:'outstanding' as const,direction:'pay' as const,status:'all' as const},{label:'To receive',rows:receivable,tone:'gain',section:'outstanding' as const,direction:'receive' as const,status:'all' as const},{label:'Awaiting confirmation',rows:confirmation,tone:'warn',section:'confirmations' as const,direction:undefined,status:'payer_claimed' as const},{label:'Reported not received',rows:disputed,tone:'warn',section:'outstanding' as const,direction:undefined,status:'not_received' as const},{label:'Confirmed paid',rows:paid,tone:'neutral',section:'history' as const,direction:undefined,status:'paid' as const}]:
  [{label:'Awaiting payment',rows:payable,tone:'loss',section:'outstanding' as const,direction:undefined,status:'all' as const},{label:'Awaiting confirmation',rows:confirmation,tone:'warn',section:'confirmations' as const,direction:undefined,status:'payer_claimed' as const},{label:'Reported not received',rows:disputed,tone:'warn',section:'reconciliation' as const,direction:undefined,status:'not_received' as const},{label:'Confirmed paid',rows:paid,tone:'gain',section:'history' as const,direction:undefined,status:'paid' as const}];
 return <div className="pkr-gn-payment-workspace pkr-payment-hub-shell" data-payment-section={section}>
  <main className="pkr-gn-payments pkr-ed-workspace v5-reference pkr-payment-hub" aria-label="Payments workspace" aria-busy={loading||busy}>
   <header className="pkr-no-payments-hero hub-heading" data-testid="private-club-cashier" data-pkr-workspace-heading="true">
    <div><span className="hub-eyebrow">{room?.name||'Your poker club'}</span><h1>Payments</h1><p>Settlement records and confirmations</p></div>
    <button type="button" onClick={refresh} disabled={busy||loading||(!roomId&&!accountError)} aria-label="Refresh records">↻ Refresh</button>
   </header>
   <div className="hub-context">
    {rooms.length>0&&<label>Club<select aria-label="Club" value={roomId} disabled={busy} onChange={e=>chooseRoom(e.target.value)}>{!roomId&&<option value="">Choose an authorised club</option>}{rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
    {canManage&&<div className="hub-scope" role="group" aria-label="Payment scope">{(['mine','club'] as const).map(s=><button type="button" key={s} aria-pressed={scope===s} disabled={busy} onClick={()=>switchScope(s)}>{s==='mine'?'My payments':'Club payments'}</button>)}</div>}
    <span className="hub-read-status">AUD · {loading?'Checking records':partial?'Partial records':ready?'Records loaded':'Not available'}</span>
   </div>
   <p className="form-note">{resultSettlementNote}</p>{gameFilter&&<section className="hub-game-scope" aria-label="Game payment filter"><strong>{filteredGame?.location||'Selected saved game'}</strong><p>{!ready?'Checking selected game…':filteredGame?'Showing this game’s saved records and amounts only.':'Selected game is not available in your authorised records.'}</p>{transferFilter&&<p role="status">{!ready?'Checking selected transfer…':exactAvailable?'Showing the selected transfer only; summary covers the selected game.':'Selected transfer is not available in your authorised records.'}</p>}{filteredGame&&<button type="button" className="btn" disabled={busy} onClick={()=>openGameId(filteredGame.id)}>View saved game results</button>}<button type="button" className="btn" disabled={busy} onClick={()=>updateQuery({paymentGame:null,paymentTransfer:null})}>Show all club games</button></section>}
   {!gameFilter&&transferFilter&&<section className="hub-game-scope" aria-label="Transfer payment filter"><p role="status">The selected transfer requires its original saved game. No transfer records are displayed.</p><button type="button" className="btn" disabled={busy} onClick={()=>updateQuery({paymentTransfer:null})}>Clear transfer filter</button></section>}
   <section className="hub-summary" aria-label="Payment summary">
    <div className="hub-summary-title"><div><span className="hub-eyebrow">{gameFilter?'Selected game · open transfers':scope==='club'?'Club open transfers':'Your open transfers'}</span><strong>{amount(open)}</strong><p>{ready&&!partial?open.length+' open records · not game profit':partial?'Totals unavailable · review saved evidence':'Checking saved records'}</p><p>Reported-sent transfers are shown under Awaiting confirmation. Reported non-receipt remains included in amounts awaiting payment.</p></div><button type="button" disabled={!ready||busy||invalidTransferScope} className="hub-primary" onClick={()=>goSection('history','all',undefined,true)}>View ledger →</button></div>
    <div className="hub-metrics pkr-gn-payment-totals" aria-busy={loading}>{summaryMetrics.filter(m=>scope==='club'||m.label!=='Reported not received').map(m=><button type="button" key={m.label} className={'hub-metric '+m.tone} disabled={!ready||busy||invalidTransferScope} aria-label={'View underlying records: '+m.label} onClick={()=>goSection(m.section,m.status,m.direction,true)}><span>{m.label}</span><strong>{amount(m.rows)}</strong><small>{ready&&!partial?m.rows.length+' records':'—'}</small></button>)}</div>
    {scope==='mine'&&<button type="button" className="hub-dispute-summary" disabled={!ready||busy||invalidTransferScope} aria-label="View underlying records: Reported not received" onClick={()=>goSection('outstanding','not_received',undefined,true)}><span><strong>Reported not received</strong><small>Included in amounts awaiting payment, not an additional obligation</small></span><strong>{amount(disputed)}</strong><span aria-hidden="true">→</span></button>}
   </section>
   {partial&&<aside className="hub-notice warning" role="status"><strong>Some historical or game records need review.</strong><p>Totals are withheld; unavailable records are not treated as paid or zero. Individual saved records remain visible.</p><div className="hub-actions">{!!unavailable.length&&<button type="button" onClick={refresh} disabled={busy}>Retry unavailable records</button>}{records.some(r=>r.transfer.status==='legacy')&&<button type="button" disabled={busy} onClick={()=>goSection(scope==='club'?'reconciliation':'history','legacy',undefined,true)}>View historical records</button>}</div>{!!unavailable.length&&<details><summary>Unavailable games ({unavailable.length})</summary>{unavailable.map(g=><button key={g.id} type="button" disabled={busy} onClick={()=>router.push('/games/'+encodeURIComponent(g.id))}>Review {gameDate(g.scheduled_at)} →</button>)}</details>}</aside>}
   {notice&&<p className="hub-notice" role="status">{notice}</p>}
   <SectionStrip className="hub-tabs" aria-label="Payment sections">{sections.filter(s=>s.id!=='reconciliation'||scope==='club').map(s=><button key={s.id} type="button" aria-current={section===s.id?'page':undefined} aria-pressed={section===s.id} aria-label={s.label} disabled={busy} onClick={()=>goSection(s.id)}>{s.label}{ready&&s.id==='confirmations'&&<span>{confirmation.length}</span>}</button>)}</SectionStrip>
   {loading?<div className="hub-empty" role="status"><h2>Loading payment records</h2><p>Checking saved settlements.</p></div>:accountError||ledgerError?<div className="hub-empty" role="alert"><h2>Payments could not be loaded</h2><p>{accountError||ledgerError}</p><button type="button" onClick={refresh}>Try again</button></div>:!roomId?<div className="hub-empty"><h2>{requestedRoom?'Club unavailable':'No poker club yet'}</h2><p>{requestedRoom?'Choose an authorised club above.':'Join a club to see saved settlement records.'}</p><button type="button" onClick={()=>router.push('/dashboard')}>Go to Home</button></div>:ready&&<>
    {section==='reconciliation'&&!invalidTransferScope&&<section className="hub-reconciliation" aria-label="Host reconciliation tools">
     <div className="hub-panel"><h2>Reconciliation</h2><p>Review recorded obligations and exceptions. No funds are transferred by PKR.</p><div className="hub-actions">
      <button type="button" disabled={busy||!open.length} onClick={()=>{updateQuery({...clear,paymentSection:'outstanding',paymentOpen:'all',paymentsScope:'club'},true);}}>Send private reminders ↗</button>
      <button type="button" disabled={busy||!records.length} onClick={()=>openGame(open[0]||records[0])}>Automatic 24-hour reminders ↗</button>
      <button type="button" disabled={busy} onClick={()=>goSection('reconciliation','not_received',undefined,true)}>Disputed payments · {disputed.length}</button>
      <button type="button" disabled={busy} onClick={()=>goSection('reconciliation','legacy',undefined,true)}>Historical review</button>
      <button type="button" disabled={busy} onClick={()=>setGroupOpen(v=>!v)} aria-expanded={groupOpen}>Player balances</button>
      {room?.role==='host'&&<button type="button" disabled={busy} onClick={()=>setIntegrityOpen(v=>!v)} aria-expanded={integrityOpen}>Saved game integrity review</button>}
      {room?.role==='host'&&<button type="button" disabled={busy} onClick={()=>router.push('/events/'+encodeURIComponent(roomId)+'?tab=night')}>All club tools &amp; export ↗</button>}
     </div></div>
     {groupOpen&&<div className="hub-panel"><h3>Player balances</h3><p>Original open records only. Reported-sent amounts are shown separately under Awaiting confirmation; disputed amounts remain due. No new netted payment instructions.</p>
      {balances.length?balances.map(person=><button className="hub-person-row" type="button" key={person.id} disabled={busy} aria-pressed={view.playerId===person.id} onClick={()=>updateQuery({...clear,paymentStatus:'all',paymentPlayer:person.id})}><strong>{person.name}</strong><span>To pay {partial?'—':fmt(person.payable)}</span><span>To receive {partial?'—':fmt(person.receivable)}</span><span>Awaiting confirmation {partial?'—':fmt(person.awaiting)}</span><small>{person.count} records →</small></button>):<p>No recorded open balances.</p>}
     </div>}
     {room?.role==='host'&&integrityOpen&&!invalidTransferScope&&<div className="hub-panel"><FinancialIntegrityReview key={roomId+':'+gameFilter} roomId={roomId} gameId={gameFilter}/></div>}
    </section>}
    <section id="pkr-settlement" className="hub-records" aria-label="Payment records">
     <div className="hub-record-heading"><div><h2 ref={recordsHeading} tabIndex={-1}>{section==='confirmations'?'Awaiting confirmation':section==='history'?'Payment history':section==='reconciliation'?'Club settlement records':'Outstanding payments'}</h2><p aria-live="polite">{visible.length} {visible.length===1?'record':'records'}{view.playerId?' · selected player':''}</p></div>{hasFilters&&<button type="button" disabled={busy} onClick={()=>updateQuery(clear)}>Clear filters</button>}</div>
     <div className="hub-filters">
      <label className="hub-player-search">Search player<input type="search" value={query.search} disabled={busy} placeholder="Search a player" onChange={e=>updateQuery({paymentSearch:e.target.value})}/></label>
      {(section==='outstanding'||section==='confirmations')&&scope==='mine'&&<label>Direction<select aria-label="Direction" value={view.direction} disabled={busy} onChange={e=>updateQuery({paymentGroup:e.target.value})}><option value="all">All</option><option value="pay">To pay</option><option value="receive">To receive</option></select></label>}
      {section!=='confirmations'&&<label>Status<select aria-label="Status" value={view.status} disabled={busy} onChange={e=>updateQuery({paymentStatus:e.target.value})}>{statusOptions.map(s=><option value={s} key={s}>{labels[s]}</option>)}</select></label>}
      <details className="hub-date-filters"><summary>Date filters{(query.from||query.to)&&' · applied'}</summary><div><label>Game date from<input type="date" value={query.from} max={query.to||undefined} disabled={busy} onChange={e=>updateQuery({paymentFrom:e.target.value})}/></label><label>Game date to<input type="date" value={query.to} min={query.from||undefined} disabled={busy} onChange={e=>updateQuery({paymentTo:e.target.value})}/></label></div></details>
     </div>
     {invalidRange&&<p role="alert" className="hub-notice warning">The start date must be on or before the end date.</p>}
     {section==='reconciliation'&&selectedView.options.length>0&&<div className="hub-bulk" aria-label="Bulk record controls">
      <label className="hub-select-visible"><input type="checkbox" disabled={busy} checked={selectedView.all}
       ref={node=>{if(node)node.indeterminate=selectedView.mixed}} onChange={e=>setSelection(e.target.checked?selectedView.tokens:[])}/> Select visible records</label>
      <div className="hub-selection-summary" role="status"><strong data-testid="payment-selection-count">{selectedView.selected.length} selected</strong><span>{selectedView.amount===null?'Amount unavailable':fmt(selectedView.amount)} · {selectedView.options.length} eligible visible</span>
       {selectedView.excluded>0&&<small>{selectedView.excluded} visible records cannot be selected.</small>}
       <small>Changing club, section, filters or refreshing clears the selection. Only selected, visible saved records are reviewed.</small>
      </div>
      <button type="button" disabled={busy||selectedView.amount===null||!selectedView.paid.length} onClick={()=>chooseBulk('paid')}>Record selected paid</button>
      <button type="button" disabled={busy||selectedView.amount===null||!selectedView.owed.length} onClick={()=>chooseBulk('owed')}>Record selected unpaid</button>
      {selectedView.selected.length>0&&<button type="button" disabled={busy} onClick={()=>setSelection([])}>Clear selection</button>}
     </div>}
     {pageRows.length?<div className="pkr-gn-payment-list hub-list">{pageRows.map(row=>{
      const t=row.transfer,key=paymentRowKey(row),status=t.status||'legacy',own=t.from===memberId||t.to===memberId,payer=t.from===memberId;
      const rowTitle=scope==='club'?t.from_name+' → '+t.to_name:payer?'To '+t.to_name:'From '+t.from_name;
      const canSend=allowed(row,'sent'),canReceive=allowed(row,'received');
      const token=paymentSelectionToken(selectionScope,row),selectable=selectedView.options.includes(row),checked=selectedTokens.has(token);
      return <article className="hub-record" key={key} data-payment-record={key}>
       <div className="hub-record-main">
        {selectable&&<label className="hub-row-selection"><input type="checkbox" aria-label={'Select '+t.from_name+' to '+t.to_name+' '+gameDate(row.game.scheduled_at)} checked={checked} disabled={busy} onChange={e=>setSelection(prev=>e.target.checked?[...new Set([...prev,token])]:prev.filter(k=>k!==token))}/><span aria-hidden="true">Select</span></label>}
        <div className="hub-record-copy"><h3>{rowTitle}</h3><small>{gameDate(row.game.scheduled_at)} · {scope==='mine'?(payer?'Outgoing':'Incoming'):'Saved transfer'}</small><span className={'hub-status '+status}>{labels[status]}</span><small>{t.from_name} → {t.to_name}</small>{paymentAgeLabel(row.game,t)&&<small data-testid="payment-age">{paymentAgeLabel(row.game,t)}</small>}{isDisputedPayment(status)&&<small>Review actual receipt with the other player before updating.</small>}{status==='paid'&&t.paid_at&&<small>Recorded {gameDate(t.paid_at)}</small>}</div>
        <strong className="hub-record-amount" data-payment-tone={savedPaymentTone(scope,memberId||'',t)}>{fmt(t.amount)}</strong>
        <button type="button" disabled={busy} className="hub-detail" onClick={()=>openGame(row)}>View game →</button>
       </div>
       <div className="hub-record-actions">
        {canSend&&<button type="button" className="hub-primary" disabled={busy} onClick={()=>chooseAction(row,'sent')}>Mark as sent</button>}
        {canReceive&&<><button type="button" className="hub-primary" disabled={busy} onClick={()=>chooseAction(row,'received')}>Confirm received</button><button type="button" disabled={busy} onClick={()=>chooseAction(row,'not_received')}>Not received</button></>}
        {!own&&scope==='club'&&allowed(row,'record_paid')&&<button type="button" disabled={busy} onClick={()=>chooseAction(row,'record_paid')}>Record paid</button>}
        {own&&status==='payer_claimed'&&payer&&<small>Waiting for the recipient to confirm receipt.</small>}
        {own&&status==='owed'&&!payer&&<small>Waiting for the payer to mark this as sent.</small>}
        {own&&status!=='paid'&&status!=='legacy'&&controls[row.game.id]!=='enabled'&&<small role="status">{controls[row.game.id]==='not_started'?'The host has not started confirmations for this game.':controls[row.game.id]==='unavailable'?'Confirmation controls unavailable. Refresh or review the game.':'Checking payment confirmation controls…'}</small>}
        {t.id&&memberId&&(own||canManage)&&<PaymentHistoryPanel key={roomId+':'+memberId+':'+row.game.id+':'+t.id+':'+status} roomId={roomId} memberId={memberId} gameId={row.game.id} transferId={t.id}/>}
        {status==='legacy'&&<small>Historical payment evidence requires host review; this record cannot be edited.</small>}
        {section==='reconciliation'&&eligible(row)&&<label className="hub-correction">Correct saved status<select aria-label={'Correct status for '+t.from_name+' to '+t.to_name+' '+gameDate(row.game.scheduled_at)} value={status} disabled={busy} onChange={e=>chooseAction(row,e.target.value==='paid'?'record_paid':e.target.value==='owed'?'record_owed':'record_not_received')}><option value="owed">Outstanding</option><option value="paid">Confirmed paid</option><option value="not_received">Not received</option>{status==='payer_claimed'&&<option value="payer_claimed" disabled>Sent · awaiting confirmation</option>}</select></label>}
        {scope==='club'&&eligible(row)&&isShareablePayment(status)&&row.game.results_token&&<button type="button" disabled={busy} onClick={()=>void privateReminder(row)}>Private reminder ↗</button>}
        {scope==='club'&&eligible(row)&&status!=='paid'&&<button type="button" disabled={busy} onClick={()=>openGame(row)}>Game reminders &amp; controls →</button>}
       </div>
      </article>;
     })}</div>:<div className="hub-empty"><h3>{hasFilters?'No matching payments':partial?'No matching verified records':section==='outstanding'?'No outstanding payment due':section==='confirmations'?'No payments awaiting confirmation':'No saved records in this view'}</h3><p>{partial?'Review incomplete historical records before treating the club as settled.':hasFilters?'Clear the filters to see other authorised saved payments.':'Review the other payment sections for saved records.'}</p>{hasFilters&&<button type="button" disabled={busy} onClick={()=>updateQuery(clear)}>Clear payment filters</button>}</div>}
     {visible.length>visibleLimit&&<button type="button" disabled={busy} className="hub-more" onClick={()=>setVisibleLimit(n=>n+20)}>Show more records · {visible.length-visibleLimit} remaining</button>}
    </section>
    <footer className="hub-footer"><p>Payments are recorded only. Check the actual transfer independently before confirming a receipt or correcting a saved status.</p><button type="button" disabled={busy} onClick={()=>router.push('/results?room='+encodeURIComponent(roomId))}>Results &amp; history →</button></footer>
   </>}
  </main>
  {pending&&<AppDialog viewportSafe className="pkr-payment-hub-dialog" aria-labelledby="payment-dialog-title" onDismiss={()=>{if(!lock.current)setPending(null);}}>
   <div className="hub-dialog-inner" aria-busy={busy}><h2 id="payment-dialog-title">{pending.kind==='bulk'?'Record selected payments '+(pending.status==='paid'?'paid':'unpaid')+'?':actionLabels[pending.action]+'?'}</h2>
    <strong>{fmt(pending.kind==='bulk'?totalTransferCents(pending.rows):pending.row.transfer.amount)}</strong>
    <p>{pending.kind==='bulk'?pending.rows.length+' original '+(pending.rows.length===1?'record':'records')+' will change to '+paymentStateLabel(pending.status):pending.row.transfer.from_name+' → '+pending.row.transfer.to_name+' · '+gameDate(pending.row.game.scheduled_at)}</p>
    {pending.kind==='bulk'&&<p>{pending.excluded?pending.excluded+' selected records already have the intended status and are excluded.':'All selected records require the intended status change.'} No other record is included.</p>}
    {pending.kind==='single'?<p>Current: {paymentStateLabel(pending.row.transfer.status)} → Proposed: {paymentStateLabel(statusFor(pending.action))}</p>:<ul>{pending.rows.map(r=><li key={paymentRowKey(r)}>{r.transfer.from_name} → {r.transfer.to_name} · {fmt(r.transfer.amount)} · {paymentStateLabel(r.transfer.status)} → {paymentStateLabel(pending.status)}</li>)}</ul>}
    {(pending.kind==='bulk'||isManagerAction(pending.action))&&<label>Administrative correction reason (no sensitive information)<textarea aria-label="Correction reason" maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>}
    <p>Verify the actual payment before changing its status. This changes the saved record only, not the funds.</p>
    {actionError&&<p role="alert" className="hub-notice warning">{actionError}</p>}{busy&&<p role="status">Checking the saved payment record. Do not submit again.</p>}
    <div className="hub-actions"><button type="button" className="hub-primary" disabled={busy||(pending.kind==='bulk'||isManagerAction(pending.action))&&!validCorrectionReason(reason)} onClick={()=>void confirmAction()}>{busy?'Verifying saved record…':'Confirm update'}</button><button type="button" disabled={busy} onClick={()=>setPending(null)}>Cancel</button></div>
   </div>
  </AppDialog>}
 </div>;
}
