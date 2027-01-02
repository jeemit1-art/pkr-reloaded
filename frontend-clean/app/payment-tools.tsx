'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {api,fmt,fmtDate,type Game,type GameDetail} from '@domain/api';
import {buildPrivatePayment,normaliseWhatsappPhone} from '@domain/whatsapp-sharing';
import {privatePaymentDraft,samePaymentDraft,directedDraftLink,maskedDraftPhone,type PaymentDraft} from '@domain/batch4-payment-draft';
import {paymentRowKey,samePaymentRecord} from '@domain/payment-overview';
import {isOpenPayment,paymentStateLabel} from '@domain/payment-state';
import {validCorrectionReason} from '@domain/payment-history-contract';
import {paymentReview} from '@domain/payment-review';
import {paymentSelection,paymentSelectionToken} from '@domain/payment-selection-view';
import {reconcileSavedGame} from '@domain/saved-reconciliation';
import {loadRoomTransfers,type RoomTransferLoad,type RoomTransferRecord} from '@domain/room-payment-schedule';
import {assertLedger,eligible,verifyAccess} from './verified-actions';
import {workspaceOrigin,productionWorkspace} from './review-scope';

type Context={roomId:string;memberId:string;games:Game[];club:string};
type Control=Awaited<ReturnType<typeof api.games.settlementControl>>;
type Reload=(saved:RoomTransferLoad|null,message:string)=>void;
const whole=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n);
const due=(r:RoomTransferRecord)=>eligible(r)&&isOpenPayment(r.transfer.status);
const statusLabel=(r:RoomTransferRecord)=>paymentStateLabel(r.transfer.status);
const rowName=(r:RoomTransferRecord)=>r.transfer.from_name+' → '+r.transfer.to_name+' · '+fmt(r.transfer.amount)+' · '+fmtDate(r.game.scheduled_at);
const gameName=(g:Game)=>fmtDate(g.scheduled_at)+' · '+(g.location||g.id);
const nonnegative=(n:unknown):n is number=>whole(n)&&n>=0;
const sum=(values:number[])=>{let total=0;for(const n of values){total+=n;if(!whole(total))throw Error('Amounts exceed the supported integer range.')}return total};
function Panel({title,sub,children}:{title:string;sub?:string;children:ReactNode}){return <section className="panel"><header className="section-head"><div><h3>{title}</h3>{sub&&<p>{sub}</p>}</div></header>{children}</section>}
function useActive(){const ref=useRef(false);useEffect(()=>{ref.current=true;return()=>{ref.current=false}},[]);return ref}
async function freshLedger(c:Context){await verifyAccess(c.roomId,c.memberId,'manager');return assertLedger(await loadRoomTransfers(c.roomId,c.games),c.roomId)}
function exact(load:RoomTransferLoad,row:RoomTransferRecord){const found=load.records.filter(r=>paymentRowKey(r)===paymentRowKey(row));if(found.length!==1||!eligible(found[0])||!samePaymentRecord(row,found[0])||found[0].transfer.paid_at!==row.transfer.paid_at)throw Error('A selected saved payment changed. Refresh and review.');return found[0]}
function sameGroup(a:RoomTransferRecord[],b:RoomTransferRecord[]){return a.length===b.length&&a.every(r=>b.some(x=>samePaymentRecord(r,x)&&r.transfer.paid_at===x.transfer.paid_at))}
async function verifiedGame(c:Context,game:Game,load:RoomTransferLoad){
 const saved=await api.games.get(game.id,{cache:'no-store'});
 if(saved.id!==game.id||saved.event_id!==c.roomId||saved.status!=='settled'||saved.scheduled_at!==game.scheduled_at||saved.results_token!==game.results_token||saved.historical_import||saved.payment_history==='unverified'||!Array.isArray(saved.transfers)||!Array.isArray(saved.players)||load.unavailable.some(g=>g.id===saved.id))throw Error('Saved game or payment history could not be verified.');
 const ledgerRows=load.records.filter(r=>r.game.id===game.id),detail=saved.transfers.map(transfer=>({game:saved,transfer}));
 if(!sameGroup(ledgerRows,detail)||detail.some(r=>!eligible(r)||r.transfer.from===r.transfer.to))throw Error('Saved game transfers differ from the club ledger or require historical review.');
 return {saved,rows:ledgerRows}
}
function strictAudit(game:GameDetail,rows:RoomTransferRecord[]){
 return reconcileSavedGame(game,game.event_id,game.id,rows.map(r=>r.transfer));
}
function CsvExport({context,load,rows,scope}:{context:Context;load:RoomTransferLoad;rows:RoomTransferRecord[];scope:'mine'|'club'}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const active=useActive(),lock=useRef(false);
 const escape=(v:unknown)=>{const s=String(v??'');return '"'+(/^[\s]*[=+\-@\t\r\n]/.test(s)?"'"+s:s).replaceAll('"','""')+'"'};
 async function save(){
  if(lock.current||!rows.length)return;lock.current=true;setBusy(true);setError('');
  try{
   await verifyAccess(context.roomId,context.memberId,scope==='club'?'manager':'member');
   const fresh=assertLedger(await loadRoomTransfers(context.roomId,context.games),context.roomId);
   const visible=fresh.records.filter(r=>scope==='club'||r.transfer.from===context.memberId||r.transfer.to===context.memberId);
   if(rows.some(r=>!visible.some(v=>samePaymentRecord(r,v)&&r.transfer.paid_at===v.transfer.paid_at)))throw Error('A matching record changed. Refresh the ledger before exporting.');
   if(!active.current)return;
   const data=[['PKR saved payment records — AUD','Not bank payment evidence'],['Scope',scope,'Exported at',new Date().toISOString(),'History incomplete',fresh.unavailable.length>0||visible.some(r=>r.transfer.status==='legacy')?'yes':'no'],['Game ID','Scheduled Brisbane','Payer','Recipient','Amount AUD','Saved status','Recorded paid at UTC','Transfer ID'],...rows.map(r=>[r.game.id,fmtDate(r.game.scheduled_at),r.transfer.from_name,r.transfer.to_name,(r.transfer.amount/100).toFixed(2),statusLabel(r),r.transfer.paid_at&&whole(r.transfer.paid_at)?new Date(r.transfer.paid_at*1000).toISOString():'',r.transfer.id])].map(row=>row.map(escape).join(',')).join('\r\n');
   const url=URL.createObjectURL(new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='PKR-'+scope+'-saved-payments.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setOpen(false);
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'Export unavailable.')}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <div className="form v2-csv-export" data-expanded={open}>{open?<><p className="muted">Export {rows.length} records matching your current filters, including records not currently visible. Keep the file private. No phone numbers, account credentials or invitation/result tokens are included. Missing records are not treated as zero.</p>{load.unavailable.length>0&&<p className="notice">Incomplete historical evidence will be marked in the export.</p>}<div className="actions"><button className="btn primary" disabled={busy||!rows.length} onClick={()=>void save()}>Confirm private CSV export</button><button className="btn" disabled={busy} onClick={()=>setOpen(false)}>Cancel export</button></div></>:<button className="btn" disabled={!rows.length} onClick={()=>setOpen(true)}>Export matching records</button>}{error&&<p role="alert" className="notice">{error}</p>}</div>
}
export {CsvExport};
function BulkCorrections({context,load,rows,onReload}:{context:Context;load:RoomTransferLoad;rows:RoomTransferRecord[];onReload:Reload}){
 const [reason,setReason]=useState('');
 const [selected,setSelected]=useState<string[]>([]),[target,setTarget]=useState<'paid'|'owed'|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const active=useActive(),lock=useRef(false);
 const scope=JSON.stringify([context.memberId,context.roomId,'club','reconciliation']);
 const token=(row:RoomTransferRecord)=>paymentSelectionToken(scope,row);
 const revision=JSON.stringify(rows.map(token));
 const selection=paymentSelection(rows,context.roomId,scope,selected,true,eligible);
 const available=selection.options,visible=available.slice(0,100),chosen=selection.selected.filter(r=>visible.includes(r));
 const changes=target?chosen.filter(r=>r.transfer.status!==target):[];
 const reviewed=useRef('');
 const selectionIdentity=JSON.stringify(chosen.map(token));
 const reviewValid=!!target&&reviewed.current===selectionIdentity;
 useEffect(()=>{setSelected([]);setTarget(null);setConfirmed(false);reviewed.current=''},[load,revision,scope]);
 function review(next:'paid'|'owed'){reviewed.current=selectionIdentity;setTarget(next);setConfirmed(false);setReason('');setError('')}
 async function apply(){
  if(!target||!reviewValid||!confirmed||!validCorrectionReason(reason)||!changes.length||changes.length>100||lock.current)return;lock.current=true;setBusy(true);setError('');let attempted=false;
  const expected=[...changes],next=target;
  try{
   const start=await freshLedger(context);expected.forEach(r=>exact(start,r));const groups=new Map<string,RoomTransferRecord[]>();
   for(const row of expected)groups.set(row.game.id,[...(groups.get(row.game.id)||[]),row]);
   for(const [id,group] of groups){
    const fresh=await freshLedger(context);group.forEach(r=>exact(fresh,r));if(!active.current)throw Error('Original workspace closed.');
    attempted=true;const ack=await api.games.bulkTransferStatus(id,group.map(r=>r.transfer.id!),next,reason.trim(),group.map(r=>paymentReview(r.game,r.transfer)));
    if(!ack.ok||ack.status!==next||ack.updated!==group.length)throw Error('The server did not confirm the entire batch.');
   }
   const saved=await freshLedger(context);
   if(expected.some(row=>!saved.records.some(r=>samePaymentRecord({...row,transfer:{...row.transfer,status:next}},r)&&(next==='paid'?whole(r.transfer.paid_at)&&r.transfer.paid_at!>0:r.transfer.paid_at==null))))throw Error('The saved status could not be verified.');
   if(active.current)onReload(saved,expected.length+' payment records updated and verified as '+(next==='paid'?'paid.':'outstanding.'));
  }catch(e){
   if(active.current){setTarget(null);setConfirmed(false);setSelected([]);if(attempted){let saved:RoomTransferLoad|null=null;try{saved=await freshLedger(context)}catch{}if(active.current)onReload(saved,'Bulk update could not be fully verified. Some records may have changed. Review the latest saved ledger before retrying.')}else setError(e instanceof Error?e.message:'Selected records could not be verified.')}
  }finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <Panel title="Bulk record corrections" sub="Select up to 100 displayed eligible transfers. Every selected record is reviewed before correction.">{load.unavailable.length>0&&<p className="notice">Unavailable historical records cannot be included.</p>}{!available.length?<p className="empty">No eligible displayed transfers.</p>:<><label className="row"><span className="copy">Select first {Math.min(100,available.length)} eligible displayed records</span><input className="workspace-checkbox" type="checkbox" aria-label="Select eligible displayed transfers" disabled={busy||!!target} aria-checked={chosen.length>0&&chosen.length<visible.length?'mixed':undefined} checked={visible.every(r=>selected.includes(token(r)))} onChange={e=>setSelected(e.target.checked?visible.map(token):[])}/></label><div className="rows">{available.slice(0,100).map(r=><label className="row" key={paymentRowKey(r)}><span className="copy"><strong>{r.transfer.from_name} → {r.transfer.to_name}</strong><small>{fmt(r.transfer.amount)} · {statusLabel(r)} · {fmtDate(r.game.scheduled_at)}</small></span><input className="workspace-checkbox" type="checkbox" aria-label={'Select transfer '+r.transfer.id} checked={selected.includes(token(r))} disabled={busy||!!target} onChange={e=>setSelected(v=>e.target.checked?[...v,token(r)]:v.filter(k=>k!==token(r)))}/></label>)}</div>{available.length>100&&<p className="muted">Filter the main ledger to review additional records.</p>}<p role="status">{chosen.length} selected · {selection.amount===null?'Amount not verified':fmt(selection.amount)} · {visible.length} eligible displayed records</p>{target?<section className="panel" aria-label="Review bulk correction"><h3>Review {changes.length} administrative status changes</h3><p>{chosen.length-changes.length} already match the requested status and will not be changed.</p><label className="field"><span>Correction reason (no sensitive information)</span><textarea aria-label="Bulk correction reason" value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)}/></label><p>{fmt(sum(changes.map(r=>r.transfer.amount)))} in saved transfers · {target==='paid'?'Record paid':'Record outstanding'}</p><p>Separate games may be updated independently. PKR does not move money or verify bank receipts.</p><label className="row"><span className="copy">I checked the original payment evidence for every selected record.</span><input className="workspace-checkbox" type="checkbox" aria-label="Confirm reviewed bulk evidence" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!reviewValid||!confirmed||busy||!changes.length||!validCorrectionReason(reason)} onClick={()=>void apply()}>Confirm bulk correction</button><button className="btn" disabled={busy} onClick={()=>{setTarget(null);setConfirmed(false)}}>Cancel bulk correction</button></div></section>:<div className="actions"><button className="btn" disabled={busy||!chosen.some(r=>r.transfer.status!=='paid')} onClick={()=>review('paid')}>Review selected paid</button><button className="btn" disabled={busy||!chosen.some(r=>r.transfer.status!=='owed')} onClick={()=>review('owed')}>Review selected unpaid</button><button className="btn" disabled={!chosen.length||busy} onClick={()=>setSelected([])}>Clear selection</button></div>}</>}{error&&<p role="alert" className="notice">{error}</p>}</Panel>
}
type Draft={row:RoomTransferRecord;value:PaymentDraft};
function PrivateReminders({context,load,existingLedger}:{context:Context;load:RoomTransferLoad;existingLedger:string}){
 const [selected,setSelected]=useState(''),[draft,setDraft]=useState<Draft|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const active=useActive(),lock=useRef(false),options=load.records.filter(due);
 function reset(){setDraft(null);setConfirmed(false);setNotice('');setError('')}
 async function prepare(row:RoomTransferRecord):Promise<Draft>{
  const fresh=await freshLedger(context),record=exact(fresh,row);
  if(!due(record))throw Error('The payment is no longer outstanding.');
  const {saved}=await verifiedGame(context,record.game,fresh);if(saved.variance!==0)throw Error('A zero saved settlement variance could not be verified.');
  if(strictAudit(saved,fresh.records.filter(r=>r.game.id===record.game.id)).state!=='verified')throw Error('Original settlement requires review before preparing a reminder.');
  const room=await api.events.get(context.roomId);
  if(room.id!==context.roomId||!Array.isArray(room.members))throw Error('Saved roster could not be verified.');
  const result=await api.events.phoneContacts(context.roomId).catch(()=>null);
  const url=new URL(existingLedger);
  if(url.origin!==workspaceOrigin||!!url.username||!!url.password||url.pathname!=='/payments'||url.searchParams.get('room')!==context.roomId)throw Error('Authorised payment link unavailable.');
  await verifyAccess(context.roomId,context.memberId,'manager');
  const value=privatePaymentDraft(context.roomId,context.memberId,saved,record.transfer,room.members,result?.contacts||[],normaliseWhatsappPhone,link=>buildPrivatePayment({room:context.club,date:fmtDate(saved.scheduled_at),transfer:record.transfer,gameUrl:link}),url.origin);
  return {row:record,value};
 }
 async function review(){
  const row=options.find(r=>paymentRowKey(r)===selected);if(!row||lock.current)return;lock.current=true;setBusy(true);reset();
  try{const value=await prepare(row);if(active.current)setDraft(value)}catch(e){if(active.current)setError(e instanceof Error?e.message:'Reminder could not be verified.')}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function share(mode:'copy'|'whatsapp'){
  if(!draft||!confirmed||lock.current||mode==='whatsapp'&&!draft.value.phone)return;const popup=mode==='whatsapp'?window.open('about:blank','_blank'):null;if(popup)popup.opener=null;lock.current=true;setBusy(true);setError('');setNotice('');
  try{const checked=await prepare(draft.row);if(!samePaymentDraft(draft.value,checked.value))throw Error('Recipient or saved payment changed. Review a fresh draft.');
   if(!active.current){popup?.close();return}
   if(mode==='whatsapp'){if(!popup||popup.closed)throw Error('WhatsApp tab unavailable. Copy the private draft instead.');popup.location.replace(directedDraftLink(checked.value));setNotice('Private WhatsApp draft opened. PKR cannot confirm sending or delivery. Check the recipient and tap Send.')}
   else{await navigator.clipboard.writeText(checked.value.text);setNotice('Private reminder copied. Nothing has been sent.')}
   setConfirmed(false);
  }catch(e){popup?.close();if(active.current){setDraft(null);setConfirmed(false);setError(e instanceof Error?e.message:'Nothing was sent. Reminder unavailable.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <Panel title="Private reminders" sub="One intended payer or recipient at a time. Never a group payment broadcast."><label className="field"><span>Outstanding transfer</span><select aria-label="Private reminder transfer" value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);reset()}}><option value="">Choose saved transfer</option>{options.map(r=><option key={paymentRowKey(r)} value={paymentRowKey(r)}>{rowName(r)}</option>)}</select></label><button className="btn" disabled={!selected||busy} onClick={()=>void review()}>Review private reminder</button>{draft&&<section className="panel" aria-label="Private reminder preview"><p>Intended recipient: <strong>{draft.row.transfer.status==='payer_claimed'?draft.row.transfer.to_name:draft.row.transfer.from_name}</strong></p><p className="muted">{draft.value.phone?maskedDraftPhone(draft.value)+' · One joined contact matched the exact account ID. Verify the recipient before sending.':'No unique joined WhatsApp contact could be verified. Copy only; independently verify the recipient.'}</p><textarea aria-label="Private reminder draft" readOnly value={draft.value.text} rows={8}/><label className="row"><span className="copy">I checked this recipient and the saved payment evidence.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm private reminder recipient" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label><div className="actions"><button className="btn" disabled={!confirmed||busy} onClick={()=>void share('copy')}>Copy private reminder</button>{draft.value.phone&&<button className="btn primary" disabled={!confirmed||busy} onClick={()=>void share('whatsapp')}>Open private WhatsApp draft</button>}</div></section>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</Panel>
}
function checkControl(c:Control,id:string){if(c.game_id!==id||c.can_manage!==true||typeof c.enabled!=='boolean'||typeof c.reminders_enabled!=='boolean'||!nonnegative(c.outstanding_count)||!(c.last_broadcast_at===null||nonnegative(c.last_broadcast_at)))throw Error('Saved notification controls unavailable.');return c}
function controlSig(c:Control){return JSON.stringify([c.enabled,c.reminders_enabled,c.outstanding_count,c.last_broadcast_at])}
function AutomaticReminders({context,load}:{context:Context;load:RoomTransferLoad}){
 const [id,setId]=useState(''),[control,setControl]=useState<Control|null>(null),[reviewed,setReviewed]=useState<RoomTransferRecord[]>([]),[pending,setPending]=useState<'start'|'enable'|'pause'|null>(null),[includeDaily,setIncludeDaily]=useState(false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const active=useActive(),lock=useRef(false),games=[...new Map(load.records.filter(eligible).map(r=>[r.game.id,r.game])).values()];
 const reset=()=>{setControl(null);setReviewed([]);setPending(null);setConfirmed(false);setIncludeDaily(false);setError('');setNotice('')};
 async function check(){
  const game=games.find(g=>g.id===id);if(!game||lock.current)return;lock.current=true;setBusy(true);reset();
  try{const fresh=await freshLedger(context),{rows}=await verifiedGame(context,game,fresh),c=checkControl(await api.games.settlementControl(id),id);if(c.outstanding_count!==rows.filter(due).length)throw Error('Open transfer count differs from saved records.');if(active.current){setControl(c);setReviewed(rows)}}
  catch(e){if(active.current)setError(e instanceof Error?e.message:'Reminder controls unavailable.')}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function apply(){
  const game=games.find(g=>g.id===id),action=pending,before=control;if(!game||!action||!before||!confirmed||lock.current)return;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{const fresh=await freshLedger(context),{saved,rows}=await verifiedGame(context,game,fresh),current=checkControl(await api.games.settlementControl(id),id);
   if(controlSig(current)!==controlSig(before)||!sameGroup(reviewed,rows)||current.outstanding_count!==rows.filter(due).length)throw Error('Saved transfers or reminder settings changed. Check the session again.');
   if(action!=='pause'&&(saved.variance!==0||current.outstanding_count===0||strictAudit(saved,rows).issues.length>0))throw Error('Review the original settlement and all saved transfers before enabling payment collection.');
   if(action==='start'&&current.enabled||action!=='start'&&!current.enabled||action==='enable'&&current.reminders_enabled||action==='pause'&&!current.reminders_enabled)throw Error('The requested setting has changed.');
   if(!active.current)return;
   const target=action==='start'?includeDaily:action==='enable';let message='';
   if(action==='start'){
    const ack=await api.games.broadcastSettlement(id,target);
    if(!ack.ok||ack.transfers!==rows.filter(due).length||!nonnegative(ack.push_accepted)||!nonnegative(ack.recipients_without_accepted_push))throw Error('Initial notification acknowledgement could not be verified.');
    message='Payment collection started. '+ack.push_accepted+' push acceptances; '+ack.recipients_without_accepted_push+' recipients without an accepted push. Acceptance is not device delivery.';
   }else{const ack=await api.games.settlementReminders(id,target);if(!ack.ok||ack.reminders_enabled!==target)throw Error('Reminder setting acknowledgement could not be verified.');message=target?'Daily payment reminder preference saved and verified.':'Daily payment reminders paused and verified.'}
   const after=checkControl(await api.games.settlementControl(id),id);
   if(!after.enabled||after.reminders_enabled!==target||action==='start'&&(!after.last_broadcast_at||after.last_broadcast_at===current.last_broadcast_at))throw Error('Saved reminder settings could not be verified.');
   if(active.current){setControl(after);setPending(null);setConfirmed(false);setNotice(message)}
  }catch(e){if(active.current){reset();setError((e instanceof Error?e.message:'Reminder update unavailable.')+' Check saved settings before retrying; an earlier request may have been applied.')}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <Panel title="Automatic payment reminders" sub={productionWorkspace?"Existing opt-in settlement notifications and reminders. Verify the saved delivery policy.":"Existing opt-in settlement notifications and 24-hour reminders. Scheduled delivery is disabled on staging."}><label className="field"><span>Settled session</span><select aria-label="Reminder session" disabled={busy} value={id} onChange={e=>{setId(e.target.value);reset()}}><option value="">Choose saved session</option>{games.map(g=><option key={g.id} value={g.id}>{gameName(g)}</option>)}</select></label><button className="btn" disabled={!id||busy} onClick={()=>void check()}>Check saved reminder settings</button>{control&&<><div className="kv"><div><span>Payment confirmations</span><b>{control.enabled?'Enabled':'Not started'}</b></div><div><span>Daily reminders</span><b>{control.reminders_enabled?'Enabled':'Off'}</b></div><div><span>Open transfers</span><b>{control.outstanding_count}</b></div><div><span>Last initial notification</span><b>{control.last_broadcast_at?fmtDate(control.last_broadcast_at):'Not recorded'}</b></div></div><p className="muted">Only outstanding payer reminders recur, subject to existing account preferences, quiet hours and the server's daily limit. Push acceptance does not prove delivery.</p>{pending?<section className="panel" aria-label="Review reminder setting"><h3>{pending==='start'?'Start payment collection':pending==='enable'?'Enable daily reminders':'Pause daily reminders'}</h3>{pending==='start'&&<><p>This sends individually addressed initial settlement notifications for {control.outstanding_count} saved open transfers.</p><label className="row"><span className="copy">Also enable automatic daily payer reminders</span><input type="checkbox" className="workspace-checkbox" aria-label="Include daily payment reminders" checked={includeDaily} disabled={busy} onChange={e=>setIncludeDaily(e.target.checked)}/></label></>}<label className="row"><span className="copy">I reviewed the saved session and confirm this notification setting.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm payment reminder setting" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={busy||!confirmed} onClick={()=>void apply()}>Confirm reminder setting</button><button className="btn" disabled={busy} onClick={()=>{setPending(null);setConfirmed(false)}}>Cancel reminder setting</button></div></section>:<button className="btn" disabled={busy||!control.outstanding_count&&!control.reminders_enabled} onClick={()=>{setPending(!control.enabled?'start':control.reminders_enabled?'pause':'enable');setConfirmed(false)}}>{!control.enabled?'Review starting payment collection':control.reminders_enabled?'Review pause daily reminders':'Review enable daily reminders'}</button>}</>}{notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="notice">{error}</p>}</Panel>
}
function IntegrityReview({context,load}:{context:Context;load:RoomTransferLoad}){
 const [id,setId]=useState(''),[report,setReport]=useState<ReturnType<typeof strictAudit>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');const active=useActive(),lock=useRef(false);
 const games=[...new Map([...load.records.map(r=>r.game),...load.gamesWithoutTransfers,...load.unavailable].map(g=>[g.id,g])).values()].sort((a,b)=>b.scheduled_at-a.scheduled_at);
 async function check(){const game=games.find(g=>g.id===id);if(!game||lock.current)return;lock.current=true;setBusy(true);setReport(null);setError('');try{await verifyAccess(context.roomId,context.memberId,'manager');const fresh=await freshLedger(context);const saved=await api.games.get(game.id,{cache:'no-store'}).catch(()=>null);await verifyAccess(context.roomId,context.memberId,'manager');const original=saved&&saved.scheduled_at===game.scheduled_at&&saved.results_token===game.results_token?saved:null;const result=reconcileSavedGame(original,context.roomId,game.id,fresh.unavailable.some(g=>g.id===game.id)?null:fresh.records.filter(r=>r.game.id===game.id).map(r=>r.transfer));if(active.current)setReport(result)}catch(e){if(active.current)setError(e instanceof Error?e.message:'Saved reconciliation unavailable.')}finally{lock.current=false;if(active.current)setBusy(false)}}
 return <Panel title="Saved settlement integrity" sub="Compare original saved amounts with individual transfers. No estimated historical values, no automatic corrections."><label className="field"><span>Session to reconcile</span><select aria-label="Settlement integrity session" value={id} disabled={busy} onChange={e=>{setId(e.target.value);setReport(null);setError('')}}><option value="">Choose saved session</option>{games.map(g=><option key={g.id} value={g.id}>{gameName(g)}{g.historical_import?' · historical':''}</option>)}</select></label><button className="btn" disabled={busy||!id} onClick={()=>void check()}>Check original settlement</button>{report&&<><div className="kv"><div><span>Recorded buy-ins</span><b>{report.state==='incomplete'||report.buyins===null?'Not verified':fmt(report.buyins)}</b></div><div><span>Recorded cash-outs</span><b>{report.state==='incomplete'||report.cashouts===null?'Not verified':fmt(report.cashouts)}</b></div><div><span>Saved net total</span><b>{report.state==='incomplete'||report.net===null?'Not verified':fmt(report.net)}</b></div></div><div className="kv"><div><span>Original transfer total</span><b>{report.state==='incomplete'||report.transferTotal===null?'Not verified':fmt(report.transferTotal)}</b></div><div><span>Calculated variance</span><b>{report.variance===null?'Not verified':fmt(report.variance)}</b></div><div><span>Saved variance</span><b>{report.savedVariance===null?'Not recorded':fmt(report.savedVariance)}</b></div></div>{report.excludedUnusedSeats.length>0&&<p>Excluded {report.excludedUnusedSeats.length} server-verified unused seat(s), without changing any amount.</p>}{report.state!=='verified'?<div className="notice" role="alert"><strong>Original settlement requires review.</strong>{report.issues.map((issue,i)=><p key={i}>{issue.kind==='legacy'?'Historical: ':issue.kind==='missing'?'Missing evidence: ':'Difference: '}{issue.message}{issue.playerId?' · Player '+issue.playerId:''}{issue.transferId?' · Transfer '+issue.transferId:''}{issue.differenceCents!==undefined?' · '+fmt(issue.differenceCents):''}</p>)}</div>:<p role="status" className="notice">Original game amounts and saved transfers reconcile. This is not evidence that money has been received.</p>}</>}{error&&<p role="alert" className="notice">{error}</p>}</Panel>
}
export function PaymentTools({context,load,rows,existingLedger,onReload}:{context:Context;load:RoomTransferLoad;rows:RoomTransferRecord[];existingLedger:string;onReload:Reload}){
 const [opened,setOpened]=useState('');const tools=[['bulk','Bulk corrections','Review several saved records'],['private','Private reminders','Review and prepare a single-player draft'],['automatic','Automatic reminders','Manage saved session notification settings'],['integrity','Settlement integrity','Review original saved amounts and transfers']];
 return <><div className="rows">{tools.map(([id,title,sub])=><button className="row" key={id} aria-expanded={opened===id} onClick={()=>setOpened(v=>v===id?'':id)}><span className="copy"><strong>{title}</strong><small>{sub}</small></span><span className="pill">{opened===id?'Close':'Open'}</span></button>)}</div>{opened==='bulk'?<BulkCorrections context={context} load={load} rows={rows} onReload={onReload}/>:opened==='private'?<PrivateReminders context={context} load={load} existingLedger={existingLedger}/>:opened==='automatic'?<AutomaticReminders context={context} load={load}/>:opened==='integrity'?<IntegrityReview context={context} load={load}/>:null}</>
}
