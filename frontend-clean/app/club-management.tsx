'use client';
import {useEffect,useRef,useState} from 'react';
import {api,fmt,fmtDate,type Event,type Game,type GameDetail,type ClubArchiveStatus} from '@domain/api';

const message=(e:unknown)=>e instanceof Error?e.message:'Club records could not be verified.';
const validStatus=(v:ClubArchiveStatus,id:string)=>v?.club_id===id&&['active','ended'].includes(v.status)&&[v.unfinished_games,v.unresolved_transfers].every(n=>Number.isSafeInteger(n)&&n>=0);
const amount=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)?fmt(v):'Not recorded';
async function readClubs(memberId:string){
 const [me,rooms]=await Promise.all([api.auth.me(),api.events.list()]);
 if(me?.id!==memberId||!Array.isArray(rooms)||rooms.some(r=>!r?.id||!r.name||!['host','cohost','member'].includes(r.role||''))||new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Current account and club memberships could not be verified.');
 return rooms;
}
async function ownerStatus(memberId:string,clubId:string,expected:'active'|'ended'){
 const rooms=await readClubs(memberId),room=rooms.find(r=>r.id===clubId);
 if(!room||room.role!=='host'||room.host_id!==memberId||room.status!==expected)throw Error('The club or your host access changed. Refresh before continuing.');
 const v=await api.events.archiveStatus(clubId);
 if(!validStatus(v,clubId)||v.status!==expected)throw Error('The saved club status changed. Refresh first.');
 return v;
}
export function ClubManagement({memberId,roomId,onChanged}:{memberId:string;roomId?:string;onChanged:()=>void}){
 const [rooms,setRooms]=useState<Event[]|null>(null),[status,setStatus]=useState<ClubArchiveStatus|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[pending,setPending]=useState<{id:string;name:string;next:'ended'|'active'}|null>(null),[confirm,setConfirm]=useState(false);
 const [view,setView]=useState<string|null>(null),[games,setGames]=useState<Game[]|null>(null),[detail,setDetail]=useState<GameDetail|null>(null),[gameError,setGameError]=useState('');
 const lock=useRef(false),alive=useRef(false),revision=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;revision.current++}},[]);
 useEffect(()=>{let active=true;setRooms(null);setStatus(null);setError('');setPending(null);setConfirm(false);
 void readClubs(memberId).then(async list=>{if(!active)return;setRooms(list);const own=list.find(r=>r.id===roomId&&r.role==='host'&&r.host_id===memberId&&r.status==='active');if(own){const v=await ownerStatus(memberId,own.id,'active');if(active)setStatus(v)}}).catch(e=>{if(active)setError(message(e))});return()=>{active=false}},[memberId,roomId,retry]);
 const own=rooms?.find(r=>r.id===roomId&&r.role==='host'&&r.host_id===memberId&&r.status==='active');
 const archived=rooms?.filter(r=>r.status==='ended')||[];
 const blocked=!status||status.unfinished_games>0||status.unresolved_transfers>0;
 function prepare(id:string,next:'ended'|'active'){const row=rooms?.find(r=>r.id===id&&r.role==='host'&&r.host_id===memberId);if(!row||busy||lock.current||next==='ended'&&(row.id!==own?.id||blocked)||row.status!==(next==='ended'?'active':'ended'))return;setPending({id,name:row.name,next});setConfirm(false);setNotice('');setError('')}
 async function apply(){
  if(!pending||!confirm||lock.current)return;const request=pending;lock.current=true;setBusy(true);setError('');setNotice('');
  try{const before=await ownerStatus(memberId,request.id,request.next==='ended'?'active':'ended');
   if(request.next==='ended'&&(before.unfinished_games||before.unresolved_transfers))throw Error('Unfinished sessions or unresolved transfers remain. Review them before archiving.');
   if(!alive.current)return;
   const ack=request.next==='ended'?await api.events.end(request.id):await api.events.reopen(request.id);
   if(ack?.ok!==true)throw Error('The club change was not acknowledged.');
   const [list,saved]=await Promise.all([readClubs(memberId),api.events.get(request.id)]);
   if(saved.id!==request.id||saved.status!==request.next||!list.some(r=>r.id===request.id&&r.status===request.next&&r.role==='host'&&r.host_id===memberId))throw Error('The saved club change could not be confirmed.');
   if(alive.current){setRooms(list);setPending(null);setConfirm(false);setView(null);setNotice(request.next==='ended'?'Club archived. Saved records remain available.':'Club reopened.');onChanged()}
  }catch(e){if(alive.current){setPending(null);setConfirm(false);setStatus(null);setError(message(e)+' Refresh club management before retrying.');setRooms(null)}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function openArchive(id:string){
  const seq=++revision.current;setView(id);setGames(null);setDetail(null);setGameError('');
  try{const list=await readClubs(memberId);if(!list.some(r=>r.id===id&&r.status==='ended'))throw Error('Archived club access changed.');
   const rows=await api.games.list(id);if(!Array.isArray(rows)||rows.some(g=>g.event_id!==id||!g.id||!Number.isSafeInteger(g.scheduled_at))||new Set(rows.map(g=>g.id)).size!==rows.length)throw Error('Saved archive records could not be verified.');
   if(alive.current&&revision.current===seq)setGames(rows.sort((a,b)=>b.scheduled_at-a.scheduled_at));
  }catch(e){if(alive.current&&revision.current===seq)setGameError(message(e))}
 }
 async function openGame(id:string){
  const club=view,seq=++revision.current;setDetail(null);setGameError('');if(!club||!games?.some(g=>g.id===id))return;
  try{const list=await readClubs(memberId);if(!list.some(r=>r.id===club&&r.status==='ended'))throw Error('Archived club access changed.');
   const g=await api.games.get(id,{cache:'no-store'});
   if(g.id!==id||g.event_id!==club||!Array.isArray(g.players)||g.players.some(p=>p.game_id!==id||!p.user_id)||new Set(g.players.map(p=>p.user_id)).size!==g.players.length)throw Error('Saved game records could not be verified.');
   if(alive.current&&revision.current===seq)setDetail(g);
  }catch(e){if(alive.current&&revision.current===seq)setGameError(message(e))}
 }
 return <section className="panel" aria-label="Club management"><header className="section-head"><div><h2>Club management</h2><p>Close a club by archiving it. Games, results and payment history are retained.</p></div><button className="btn" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Refresh club management</button></header>
 {error&&<p role="alert" className="notice">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
 {own&&<><h3>Archive {own.name}</h3>{status?<div className="kv"><div><span>Unfinished sessions</span><b>{status.unfinished_games}</b></div><div><span>Unresolved transfers</span><b>{status.unresolved_transfers}</b></div></div>:<p className="muted">Checking closure eligibility.</p>}{blocked&&status&&<p className="notice">Finish or cancel saved unfinished games and review all outstanding or unverified transfers first.</p>}<button className="btn" disabled={busy||blocked||!!pending} onClick={()=>prepare(own.id,'ended')}>Archive club</button></>}
 <h3>Archived clubs</h3>{rooms===null?<p className="muted">Checking saved memberships…</p>:!archived.length?<p className="empty">No archived clubs.</p>:<div className="rows">{archived.map(r=><div className="row" key={r.id}><span className="copy"><strong>{r.name}</strong><small>Archived · {r.role==='host'?'Host':r.role==='cohost'?'Co-host':'Player'}</small></span><button className="btn" disabled={busy} onClick={()=>void openArchive(r.id)}>View saved records</button>{r.role==='host'&&r.host_id===memberId&&<button className="btn" disabled={busy||!!pending} onClick={()=>prepare(r.id,'active')}>Reopen club</button>}</div>)}</div>}
 {pending&&<div className="notice" role="group" aria-label="Confirm club change"><strong>{pending.next==='ended'?'Archive':'Reopen'} {pending.name}?</strong><p>{pending.next==='ended'?'All saved records and memberships remain intact. The club is removed from active selection. Finish offline sync before confirming.':'The club will return to the active list, subject to current hosting access and club limits.'}</p><label className="row"><span className="copy">I confirm this club status change.</span><input type="checkbox" className="workspace-checkbox" aria-label="Confirm club status change" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/></label><div className="actions"><button className="btn primary" disabled={!confirm||busy} onClick={()=>void apply()}>{pending.next==='ended'?'Confirm archive':'Confirm reopen'}</button><button className="btn" disabled={busy} onClick={()=>{setPending(null);setConfirm(false)}}>Cancel</button></div></div>}
 {view&&<div><header className="section-head"><div><h3>Saved archive records</h3><p>Read-only historical records. Missing amounts are not estimated.</p></div><button className="btn" onClick={()=>{revision.current++;setView(null);setDetail(null)}}>Close records</button></header>{gameError&&<p role="alert" className="notice">{gameError}</p>}{!games?<p role="status">Checking saved sessions…</p>:!games.length?<p className="empty">No saved sessions.</p>:<div className="rows">{games.map(g=><button key={g.id} className="row" onClick={()=>void openGame(g.id)}><span className="copy"><strong>{fmtDate(g.scheduled_at)}</strong><small>{g.status} · {g.location||'Saved session'}</small></span>View</button>)}</div>}{detail&&<div className="panel"><h3>{fmtDate(detail.scheduled_at)}</h3>{detail.players.map(p=><div className="row" key={p.user_id}><span className="copy"><strong>{p.display_name}</strong><small>Recorded net result</small></span><b>{amount(p.net)}</b></div>)}{!detail.players.length&&<p>No saved player results.</p>}</div>}</div>}
 </section>
}
