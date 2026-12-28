'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {fmt,type Game,type Transfer} from '@domain/api';
import {loadRoomTransfers,type RoomTransferLoad,type RoomTransferRecord} from '@domain/room-payment-schedule';

type Scope='mine'|'club';
type View='Outstanding'|'Confirmations'|'History'|'Reconciliation';
type Direction='All'|'To pay'|'To receive';
type Status='All'|'Outstanding'|'Confirmation pending'|'Recorded paid'|'Historical / unverified';
const statuses:Status[]=['All','Outstanding','Confirmation pending','Recorded paid','Historical / unverified'];
const known=new Set(['owed','not_received','payer_claimed','paid','legacy']);
const formatDate=(ts:number)=>new Date(ts*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'Australia/Brisbane'});
const label=(t:Transfer):Status=>t.status==='paid'?'Recorded paid':t.status==='payer_claimed'?'Confirmation pending':t.status==='legacy'?'Historical / unverified':'Outstanding';
const isDue=(t:Transfer)=>t.status==='owed'||t.status==='not_received';
const sum=(rows:RoomTransferRecord[])=>{let cents=0;for(const {transfer:t} of rows){cents+=t.amount;if(!Number.isSafeInteger(cents))return null}return cents};
const isMine=(r:RoomTransferRecord,id:string)=>r.transfer.from===id||r.transfer.to===id;
const key=(r:RoomTransferRecord)=>r.game.id+':'+r.transfer.id;
function verify(load:RoomTransferLoad,roomId:string){
 const ids=new Set<string>();
 for(const row of load.records){
  const {game:g,transfer:t}=row;
  if(g.event_id!==roomId||g.status!=='settled'||g.historical_import||g.payment_history==='unverified'||!g.id||!Number.isSafeInteger(g.scheduled_at)||!t.id||!t.from||!t.to||!Number.isSafeInteger(t.amount)||t.amount<0||!known.has(String(t.status))||ids.has(key(row)))throw Error('Unverified or duplicate payment record');
  ids.add(key(row));
 }
 return load;
}
function Icon({name}:{name:'wallet'|'chevron'|'search'|'users'|'bell'}){
 const shapes:Record<typeof name,ReactNode>={wallet:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-5 4h5v4h-5a2 2 0 0 1 0-4z"/></>,chevron:<path d="m9 18 6-6-6-6"/>,search:<><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>,users:<><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m3-15a4 4 0 0 1 0 7m0 2a5 5 0 0 1 3 4v2"/></>,bell:<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4"/>};
 return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">{shapes[name]}</svg>
}
function Title({title,sub}:{title:string;sub?:string}){return <header className="section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div></header>}
function PaymentMetric({title,cents,caption,run}:{title:string;cents:number|null;caption:string;run:()=>void}){return <button className="metric" onClick={run}><span className="metric-label">{title}<Icon name="wallet"/></span><span className="value">{cents===null?'—':fmt(cents)}</span><small>{caption}</small></button>}
function TransferDialog({row,club,existingLedger,onClose}:{row:RoomTransferRecord;club:string;existingLedger:string;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>{if(dialog?.open)dialog.close()}},[]);
 return <dialog className="dialog transfer-dialog" ref={ref} aria-labelledby="transfer-title" onCancel={e=>{e.preventDefault();onClose()}}><header className="dialog-head"><div><div className="eyebrow">Recorded transfer</div><h2 id="transfer-title">Payment details</h2></div><button className="btn small" onClick={onClose}>Close</button></header><div className="transfer-total"><strong>{fmt(row.transfer.amount)}</strong><span className="pill">{label(row.transfer)}</span></div><div className="row"><span className="copy"><small>Payer</small><strong>{row.transfer.from_name}</strong></span></div><div className="row"><span className="copy"><small>Recipient</small><strong>{row.transfer.to_name}</strong></span></div><div className="row"><span className="copy"><small>Saved session</small><strong>{row.game.location||club}</strong><small>{formatDate(row.game.scheduled_at)}</small></span></div><p className="notice">These are saved settlement records, not a bank transaction. Confirmation and recording controls remain in the existing authorised ledger during migration.</p><div className="actions"><a className="btn primary" href={existingLedger}>Open existing payment controls</a><button className="btn" onClick={onClose}>Done</button></div></dialog>
}
/** Clean presentation only. The existing room-transfer loader supplies persisted
 * transfers; no inferred debts, no write operations, and no legacy UI/CSS. */
export default function Payments({roomId,memberId,canManage,games,club,existingLedger}:{roomId:string;memberId:string;canManage:boolean;games:Game[];club:string;existingLedger:string}){
 const [scope,setScope]=useState<Scope>('mine'),[view,setView]=useState<View>('Outstanding'),[search,setSearch]=useState(''),[status,setStatus]=useState<Status>('All'),[direction,setDirection]=useState<Direction>('All'),[load,setLoad]=useState<RoomTransferLoad|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[selected,setSelected]=useState<RoomTransferRecord|null>(null),[balancesOpen,setBalancesOpen]=useState(false);
 const effective:Scope=canManage&&scope==='club'?'club':'mine';const activeView:View=effective==='mine'&&view==='Reconciliation'?'Outstanding':view;
 useEffect(()=>{let active=true;const controller=new AbortController();setLoad(null);setError('');setSelected(null);void loadRoomTransfers(roomId,games,controller.signal).then(v=>verify(v,roomId)).then(v=>{if(active)setLoad(v)}).catch(()=>{if(active)setError('The saved settlement ledger could not be verified. No amounts have been estimated.')});return()=>{active=false;controller.abort()}},[roomId,memberId,games,retry]);
 const scoped=(load?.records||[]).filter(r=>effective==='club'||isMine(r,memberId));
 const partial=!!load&&(load.unavailable.length>0||scoped.some(r=>r.transfer.status==='legacy'));
 const due=scoped.filter(r=>isDue(r.transfer)),pending=scoped.filter(r=>r.transfer.status==='payer_claimed');
 const complete=!!load&&!partial&&!error;
 const rows=scoped.filter(r=>{
  const t=r.transfer,s=label(t);
  if(activeView==='Outstanding'&&!isDue(t)||activeView==='Confirmations'&&t.status!=='payer_claimed'||activeView==='History'&&t.status!=='paid'&&t.status!=='legacy')return false;
  if(status!=='All'&&status!==s)return false;
  if(effective==='mine'&&(direction==='To pay'&&t.from!==memberId||direction==='To receive'&&t.to!==memberId))return false;
  return (t.from_name+' '+t.to_name+' '+(r.game.location||club)).toLocaleLowerCase('en-AU').includes(search.trim().toLocaleLowerCase('en-AU'));
 }).sort((a,b)=>b.game.scheduled_at-a.game.scheduled_at||key(a).localeCompare(key(b)));
 const changeView=(v:View)=>{setView(v);setStatus('All');setDirection('All');setSearch('');setSelected(null);setBalancesOpen(false)};
 const changeScope=(v:Scope)=>{if(v==='club'&&!canManage)return;setScope(v);changeView('Outstanding')};
 const people=new Map<string,{name:string;pay:RoomTransferRecord[];receive:RoomTransferRecord[]}>();
 if(effective==='club'&&activeView==='Reconciliation'&&balancesOpen)for(const r of [...due,...pending]){const t=r.transfer;for(const [id,name,side] of [[t.from,t.from_name,'pay'],[t.to,t.to_name,'receive']] as const){const p=people.get(id)||{name,pay:[],receive:[]};p[side].push(r);people.set(id,p)}}
 return <>
  <div className="segment" role="group" aria-label="Payment scope"><button aria-pressed={effective==='mine'} onClick={()=>changeScope('mine')}>My payments</button>{canManage&&<button aria-pressed={effective==='club'} onClick={()=>changeScope('club')}>Club payments</button>}</div>
  <nav className="tabs" role="tablist" aria-label="Payment views">{(['Outstanding','Confirmations','History',...(effective==='club'?['Reconciliation']:[])] as View[]).map(v=><button key={v} role="tab" aria-selected={activeView===v} onClick={()=>changeView(v)}>{v}</button>)}</nav>
  <section className="panel"><Title title={effective==='club'?'Club payment summary':'My payment summary'} sub="Recorded transfers only"/><div className="payment-summary"><PaymentMetric title="Awaiting payment" cents={complete?sum(due):null} caption={partial?'Incomplete history — review records':'Outstanding'} run={()=>changeView('Outstanding')}/><PaymentMetric title="Awaiting confirmation" cents={complete?sum(pending):null} caption={partial?'Incomplete history — review records':'Not yet confirmed'} run={()=>changeView('Confirmations')}/></div>{partial&&<p className="notice payment-notice">Some historical payment evidence is unavailable or unverified. Totals are withheld; only available saved records are listed.</p>}{error&&<p className="notice payment-notice" role="alert">{error}</p>}</section>
  <section className="panel"><Title title={activeView==='History'?'Payment history':activeView==='Confirmations'?'Awaiting confirmation':activeView==='Reconciliation'?'Reconciliation':'Outstanding payments'} sub="Review the original recorded transfers"/><div className="filters"><label className="search"><Icon name="search"/><input aria-label="Search payment records" type="search" placeholder="Search player or game" value={search} onChange={e=>setSearch(e.target.value)}/></label><label className="field"><span id="clean-payment-status-label">Status</span><select aria-labelledby="clean-payment-status-label" value={status} onChange={e=>setStatus(e.target.value as Status)}>{statuses.map(s=><option key={s}>{s}</option>)}</select></label>{effective==='mine'&&<label className="field"><span id="clean-payment-direction-label">Direction</span><select aria-labelledby="clean-payment-direction-label" value={direction} onChange={e=>setDirection(e.target.value as Direction)}>{(['All','To pay','To receive'] as Direction[]).map(d=><option key={d}>{d}</option>)}</select></label>}</div>
   {!load&&!error?<p role="status" className="empty">Verifying saved payments…</p>:error?<div className="actions"><button className="btn" onClick={()=>setRetry(r=>r+1)}>Retry ledger</button><a className="btn" href={existingLedger}>Open existing ledger</a></div>:rows.length?<div className="rows" data-testid="clean-payment-rows">{rows.map(r=><button className="row payment-row" key={key(r)} onClick={()=>setSelected(r)}><span className={'tile-icon'+(isDue(r.transfer)?' warn':'')}><Icon name="wallet"/></span><span className="copy"><strong>{r.transfer.from_name} → {r.transfer.to_name}</strong><small>{r.game.location||club} · {formatDate(r.game.scheduled_at)}</small><small>{label(r.transfer)}</small></span><strong className="amount">{fmt(r.transfer.amount)}</strong><Icon name="chevron"/></button>)}</div>:<p className="empty">No matching payments.</p>}
  </section>
  {effective==='club'&&activeView==='Reconciliation'&&<section className="panel"><Title title="Host reconciliation tools" sub="Review saved settlement records"/><button className="row" onClick={()=>setBalancesOpen(v=>!v)} aria-expanded={balancesOpen}><span className="tile-icon"><Icon name="users"/></span><span className="copy"><strong>Player balances</strong><small>Review underlying records</small></span><Icon name="chevron"/></button>{balancesOpen&&(!complete?<p className="notice">Complete verified records are required before displaying player totals.</p>:<div className="rows">{[...people].sort((a,b)=>a[1].name.localeCompare(b[1].name)||a[0].localeCompare(b[0])).map(([id,p])=>{const payable=sum(p.pay),receivable=sum(p.receive);return <div className="row" key={id}><span className="copy"><strong>{p.name}</strong><small>To pay {payable===null?'—':fmt(payable)} · To receive {receivable===null?'—':fmt(receivable)}</small></span></div>})}{people.size===0&&<p className="empty">No open verified balances.</p>}</div>)}<a className="row" href={existingLedger}><span className="tile-icon"><Icon name="bell"/></span><span className="copy"><strong>Private reminders</strong><small>Open the existing authorised reminder controls</small></span><Icon name="chevron"/></a></section>}
  <div className="actions"><a className="btn" href={existingLedger}>Open existing payment controls</a></div>
  {selected&&<TransferDialog row={selected} club={club} existingLedger={existingLedger} onClose={()=>setSelected(null)}/>}
 </>
}
