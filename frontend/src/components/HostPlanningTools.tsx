'use client';
import {useEffect,useState} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import {useDeviceRecord} from '@/components/useDeviceRecord';
import CloudPlanningSync from '@/components/CloudPlanningSync';
import HistoricalReview from '@/components/HistoricalReview';
import OfficialHistoryImport from '@/components/OfficialHistoryImport';
import {brisbaneDate,chipSummary,parseChipPlan,parseImported,reviewCsv,IMPORT_HEADER,type ChipPlan,type ImportedSession,type ImportReview} from '@/lib/smart-host';
import {fmt,fmtSign,type Game} from '@/lib/api';
import {isLiveGame} from '@/lib/game-status';
const initialChips:ChipPlan={players:9,rows:[{value:25,available:100,perPlayer:8},{value:100,available:100,perPlayer:8},{value:500,available:50,perPlayer:2}]};
const blankArchive:ImportedSession[]=[];
const date=(s:number)=>new Date(s*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
function downloadTemplate(){
 const url=URL.createObjectURL(new Blob([IMPORT_HEADER+'\r\n'],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='PKR-historical-import-template.csv';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function ChipInventory({userId,roomId}:{userId:string;roomId:string}){
 const saved=useDeviceRecord(userId,roomId,'chips',initialChips,parseChipPlan);
 const [draft,setDraft]=useState<ChipPlan|null>(null);
 const plan=draft||saved.data;
 let summary:ReturnType<typeof chipSummary>|null=null;
 try{summary=chipSummary(plan)}catch{}
 const [notice,setNotice]=useState('');
 function edit(i:number,k:'value'|'available'|'perPlayer',raw:string){
  setNotice('');setDraft({...plan,rows:plan.rows.map((r,j)=>j===i?{...r,[k]:raw===''?NaN:Number(raw)}:r)});
 }
 return <section className="pkr-smart-section" aria-label="Physical chip inventory">
  <h3>Physical chip inventory</h3><p>Enter your actual quantities before use: the starting values are examples. Chip units are physical denominations, not player money or recorded balances.</p>
  <label className="pkr-smart-short">Planned players<input type="number" min={1} max={15} value={Number.isFinite(plan.players)?plan.players:''} onChange={e=>{setDraft({...plan,players:e.target.value===''?NaN:Number(e.target.value)});setNotice('')}}/></label>
  <div className="pkr-smart-chip-grid" role="table" aria-label="Chip set">
   <div role="row" className="pkr-smart-chip-header"><span role="columnheader">Value</span><span role="columnheader">Available</span><span role="columnheader">Per player</span><span role="columnheader">Remaining</span><span role="columnheader" aria-label="Remove denomination">×</span></div>
   {plan.rows.map((r,i)=><div role="row" key={i}>
    {(['value','available','perPlayer'] as const).map(k=><input key={k} aria-label={k+' denomination '+(i+1)} type="number" min={k==='value'?1:0} max={1000000} step={1} value={Number.isFinite(r[k])?r[k]:''} onChange={e=>edit(i,k,e.target.value)}/>)}
    <strong data-tone={(summary?.rows[i].remaining??0)<0?'warning':'normal'}>{summary?summary.rows[i].remaining.toLocaleString('en-AU'):'—'}</strong>
    <button className="pkr-smart-button" type="button" disabled={plan.rows.length<=1} aria-label={'Remove denomination '+(i+1)} onClick={()=>setDraft({...plan,rows:plan.rows.filter((_,j)=>j!==i)})}>×</button>
   </div>)}
  </div>
  <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={plan.rows.length>=12} onClick={()=>{let value=1;while(plan.rows.some(r=>r.value===value))value++;setDraft({...plan,rows:[...plan.rows,{value,available:0,perPlayer:0}]})}}>Add denomination</button>
   <button type="button" className="pkr-smart-primary" disabled={!summary||!saved.ready} onClick={()=>{if(saved.save(plan)){setDraft(null);setNotice('Chip set saved on this device.')}}}>Save chip set</button>
   {draft&&<button type="button" className="pkr-smart-button" onClick={()=>{setDraft(null);setNotice('')}}>Discard draft</button>}
  </div>
  {summary?<div className="pkr-smart-stat-row"><div><span>Starting stack</span><strong>{summary.stack.toLocaleString('en-AU')}</strong></div><div><span>Inventory value (chip units)</span><strong>{summary.totalValue.toLocaleString('en-AU')}</strong></div></div>:<p role="alert">Enter whole quantities and unique positive denominations.</p>}
  {summary&&<p role="status" data-tone={summary.ready?'gain':'warning'}>{summary.ready?'Enough chips for the planned starting stacks.':'The starting stack is empty or at least one denomination is short.'}</p>}
  <p className="pkr-smart-muted">Saved per account and club on this device. Use Cloud sync to share saved chip plans. This planner does not allocate chips in a live game.</p>
  <CloudPlanningSync key={userId+':'+roomId+':chips'} roomId={roomId} kind="chips" ready={saved.ready&&!draft} data={saved.data} validate={parseChipPlan} saveLocal={saved.save} summary={v=>v.players+' players · '+v.rows.length+' denominations · starting stack '+chipSummary(v).stack}/>
  {draft&&<p className="pkr-smart-muted">Save or discard the chip draft before synchronising.</p>}
  {notice&&<p role="status">{notice}</p>}{saved.error&&<p role="alert">{saved.error}</p>}
 </section>
}
function ImportArchive({userId,roomId,games,isOwner=false}:{userId:string;roomId:string;games:Game[];isOwner?:boolean}){
 const saved=useDeviceRecord(userId,roomId,'historical-reference',blankArchive,parseImported);
 const [review,setReview]=useState<ImportReview|null>(null),[reading,setReading]=useState(false),[notice,setNotice]=useState(''),[consent,setConsent]=useState(false);
 const [showId,setShowId]=useState(''),[query,setQuery]=useState('');
 const officialDates=new Set(games.map(g=>brisbaneDate(g.scheduled_at*1000)));
 const warnings=review?.sessions.filter(s=>officialDates.has(s.date))||[];
 const duplicates=review?.sessions.filter(s=>saved.data.some(old=>old.id===s.id))||[];
 const shown=saved.data.filter(s=>[s.id,s.date,s.venue].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const selected=saved.data.find(s=>s.id===showId);
 async function load(file:File|null){
  setReview(null);setNotice('');setConsent(false);if(!file)return;
  if(file.size>512000){setNotice('Choose a CSV file under 500 KB.');return;}
  setReading(true);try{setReview(reviewCsv(await file.text()));}catch{setNotice('Could not read that CSV.');}finally{setReading(false);}
 }
 function commit(){
  if(!saved.ready||!review||review.errors.length||duplicates.length||!consent)return;
  if(saved.save([...saved.data,...review.sessions].sort((a,b)=>b.date.localeCompare(a.date)))){setNotice(review.sessions.length+' reviewed sessions saved to the device reference archive. Official results and payments are unchanged.');setReview(null);setConsent(false);}
 }
 return <section className="pkr-smart-section" aria-label="Historical data import">
  <h3>Import historical records</h3><p>Export your spreadsheet as CSV. Import balanced, historical player records into a separate reference archive after review.</p>
  <div className="pkr-smart-actions"><button className="pkr-smart-button" type="button" onClick={downloadTemplate}>Download CSV template</button>
    <label className="pkr-smart-file">Choose CSV<input type="file" accept=".csv,text/csv" disabled={reading} onChange={e=>{void load(e.target.files?.[0]||null);e.target.value=''}}/></label></div>
  <p className="pkr-smart-muted">Use one row per player: session ID, date (YYYY-MM-DD or DD/MM/YYYY), venue, player, buy-in dollars and cash-out dollars. Session totals must balance. No formulas are evaluated.</p>
  {reading&&<p role="status">Reading file…</p>}{review&&<div className="pkr-smart-review">
   <h4>Import review</h4><p>{review.sessions.length} sessions · {review.sessions.reduce((n,s)=>n+s.players.length,0)} player rows</p>
   {review.errors.length>0&&<div role="alert" data-tone="warning"><strong>Resolve all errors before saving.</strong><ul>{review.errors.slice(0,12).map((e,i)=><li key={i}>{e}</li>)}</ul>{review.errors.length>12&&<p>{review.errors.length-12} additional errors.</p>}</div>}
   {duplicates.length>0&&<p role="alert">Duplicate reference session IDs: {duplicates.map(s=>s.id).join(', ')}. Remove duplicate rows from your CSV.</p>}
   {warnings.length>0&&<p data-tone="warning">Possible overlap: {warnings.length} imported sessions share dates with official games. Review the source records before saving; the reference archive is not part of the official ledger.</p>}
   <div className="pkr-smart-records">{review.sessions.slice(0,8).map(s=><div key={s.id}><span><strong>{s.date} · {s.venue||s.id}</strong><small>{s.players.length} players · source {s.id}</small></span><strong>{fmt(s.players.reduce((n,p)=>n+p.buyIn,0))}</strong></div>)}</div>
   {review.sessions.length>8&&<p>{review.sessions.length-8} more sessions in this reviewed batch.</p>}
   <label className="pkr-smart-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I reviewed this batch and agree to keep names and financial reference records on this device only. Do not use on a shared device.</label>
   <div className="pkr-smart-actions"><button type="button" className="pkr-smart-primary" disabled={!consent||!saved.ready||!!review.errors.length||!!duplicates.length||!review.sessions.length} onClick={commit}>Save reference archive</button><button type="button" className="pkr-smart-button" onClick={()=>setReview(null)}>Discard preview</button></div>
  </div>}
  <p className="pkr-smart-muted">Saving the reference archive alone never changes official results. The club owner may separately review and confirm an eligible cash-game import below. Payment evidence is not inferred.</p>
  {saved.data.length>0&&<div className="pkr-smart-review">
   <h4>Imported reference archive ({saved.data.length})</h4><label>Find imported sessions<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Date, venue or session ID"/></label>
   <div className="pkr-smart-records">{shown.slice(0,20).map(s=><button type="button" key={s.id} className="pkr-smart-record-row" onClick={()=>setShowId(s.id)}><span><strong>{s.date} · {s.venue||s.id}</strong><small>{s.players.length} player records</small></span><PkrGlyph name="chevron-right"/></button>)}</div>
   {shown.length>20&&<p>Showing 20 matching sessions. Search by date or source ID for more.</p>}
   {selected&&<div className="pkr-smart-review"><div className="pkr-smart-heading"><h4>{selected.date} · {selected.venue||selected.id}</h4><button className="pkr-smart-button" type="button" onClick={()=>setShowId('')}>Close records</button></div>
    <div className="pkr-smart-records">{selected.players.map(p=><div key={p.player}><span><strong>{p.player}</strong><small>{fmt(p.buyIn)} in · {fmt(p.cashOut)} out</small></span><strong data-tone={p.cashOut>p.buyIn?'gain':p.cashOut<p.buyIn?'loss':'normal'}>{fmtSign(p.cashOut-p.buyIn)}</strong></div>)}</div>
    <HistoricalReview key={roomId+':'+selected.id} roomId={roomId} session={selected}/>
    {isOwner&&<OfficialHistoryImport key={'official:'+roomId+':'+selected.id} roomId={roomId} session={selected}/>}
    <button type="button" className="pkr-smart-button" onClick={()=>{if(window.confirm('Remove this local reference session? Official game records will not change.')&&saved.save(saved.data.filter(s=>s.id!==selected.id)))setShowId('')}}>Remove reference session</button></div>}
   <button type="button" className="pkr-smart-button" onClick={()=>{if(window.confirm('Remove the entire imported reference archive from this device?')&&saved.reset()){setShowId('');setNotice('Reference archive removed.')}}}>Clear device archive</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}{saved.error&&<p role="alert">{saved.error}</p>}
 </section>
}
function PracticeGame(){
 const initial=[{name:'Alex (demo)',in:100,out:null as number|null},{name:'Morgan (demo)',in:100,out:null as number|null},{name:'Taylor (demo)',in:100,out:null as number|null}];
 const [step,setStep]=useState(0),[players,setPlayers]=useState(initial);
 const total=players.reduce((n,p)=>n+p.in,0),out=players.reduce((n,p)=>n+(p.out??0),0);
 const balanced=players.every(p=>p.out!==null)&&total===out;
 const reset=()=>{setStep(0);setPlayers(initial)};
 return <section className="pkr-smart-section" aria-label="Practice game">
  <h3>Practice game</h3><p>Run a guided example using fictional players and practice points. No game, transaction or notification is sent to your club.</p>
  <div className="pkr-smart-practice-steps">{['Prepare','Record activity','Review results'].map((name,i)=><span key={name} data-active={i===step}>{i+1}. {name}</span>)}</div>
  {step===0?<><p>Three fictional guests have accepted an invitation. Each starts with 100 practice points. Confirm that you are ready to begin this isolated exercise.</p><button className="pkr-smart-primary" type="button" onClick={()=>setStep(1)}>Start practice</button></>:
   <><div className="pkr-smart-stat-row"><div><span>Recorded in (points)</span><strong>{total}</strong></div><div><span>Recorded out (points)</span><strong>{out}</strong></div></div>
   <div className="pkr-smart-records">{players.map((p,i)=><div key={p.name}><span><strong>{p.name}</strong><small>{p.in} points recorded in</small></span>{step===1?<div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={p.in>=1000||p.out!==null} onClick={()=>setPlayers(prev=>prev.map((x,j)=>j===i?{...x,in:x.in+100}:x))}>Add 100 points</button><label>Final points<input type="number" min={0} max={3000} aria-label={'Final points for '+p.name} value={p.out??''} onChange={e=>{const raw=e.target.value,v=Number(raw);if(raw===''||(Number.isInteger(v)&&v>=0&&v<=3000))setPlayers(prev=>prev.map((x,j)=>j===i?{...x,out:raw===''?null:v}:x));}}/></label></div>:<strong data-tone={(p.out??0)>p.in?'gain':(p.out??0)<p.in?'loss':'normal'}>{(p.out??0)-p.in>0?'+':''}{(p.out??0)-p.in} points</strong>}</div>)}</div>
   {step===1?<><p role="status">{balanced?'All final points are recorded and the totals balance.':'Enter each player’s final points. The total out must equal the total in ('+total+').'}</p><button type="button" className="pkr-smart-primary" disabled={!balanced} onClick={()=>setStep(2)}>Review practice results</button></>:<p role="status" data-tone="gain">Practice complete. The fictional record reconciles. Nothing has been saved to your club.</p>}
  </>}
  {step!==0&&<button type="button" className="pkr-smart-button" onClick={reset}>Reset practice</button>}
 </section>
}
export default function HostPlanningTools({userId,roomId,games,onOpenTable,onSchedule,isOwner=false,initialTool=null}:{userId:string;roomId:string;games:Game[];onOpenTable:(id:string)=>void;onSchedule:()=>void;isOwner?:boolean;initialTool?:'chips'|'import'|'practice'|null}){
 const [opened,setOpened]=useState<'chips'|'import'|'practice'|null>(initialTool);
 const live=games.filter(g=>g.event_id===roomId&&isLiveGame(g));
 useEffect(()=>{
  if(window.location.hash!=='#pkr-host-tools')return;
  const frame=requestAnimationFrame(()=>{
   const panel=document.getElementById('pkr-host-tools');
   if(panel){const disclosure=panel.closest('details');if(disclosure)disclosure.open=true;panel.focus({preventScroll:true});panel.scrollIntoView({block:'start',behavior:'instant'});}
  });
  return()=>cancelAnimationFrame(frame);
 },[roomId]);
 return <section className="pkr-smart pkr-smart-planning" id="pkr-host-tools" tabIndex={-1} style={{scrollMarginTop:88}} aria-label="Host planning tools">
  <header className="pkr-smart-heading"><div><span className="pkr-smart-kicker">PREPARE YOUR GAME</span><h2>Hosting tools</h2><p>Reusable setup, equipment, practice and historical reference records.</p></div><button className="pkr-smart-button" type="button" onClick={onSchedule}>Game templates & scheduling</button></header>
  {live.length>1&&<div className="pkr-smart-review"><h3>Active sessions</h3><p>These are independently recorded games, not a linked multi-table tournament.</p><div className="pkr-smart-records">{live.map(g=><button key={g.id} type="button" className="pkr-smart-record-row" onClick={()=>onOpenTable(g.id)}><span><strong>{date(g.scheduled_at)}</strong><small>{g.location||'Venue not recorded'} · {g.seats} seats</small></span><PkrGlyph name="chevron-right"/></button>)}</div></div>}
  <div className="pkr-smart-tool-list">{([{key:'chips',title:'Chip inventory',detail:'Count and plan physical starting stacks',icon:'table'},{key:'import',title:'Historical import',detail:'Validate and review an Excel CSV export',icon:'history'},{key:'practice',title:'Practice mode',detail:'Learn the host workflow without real records',icon:'help'}] as const).map(tool=><div key={tool.key}>
   <button type="button" className="pkr-smart-record-row" aria-expanded={opened===tool.key} onClick={()=>setOpened(v=>v===tool.key?null:tool.key)}><PkrGlyph name={tool.icon}/><span><strong>{tool.title}</strong><small>{tool.detail}</small></span><PkrGlyph name="chevron-right"/></button>
   {opened===tool.key&&<div className="pkr-smart-tool-body">{tool.key==='chips'?<ChipInventory key={userId+roomId} userId={userId} roomId={roomId}/>:tool.key==='import'?<ImportArchive key={userId+roomId} userId={userId} roomId={roomId} games={games} isOwner={isOwner}/>:<PracticeGame/>}</div>}
  </div>)}</div>
 </section>
}
