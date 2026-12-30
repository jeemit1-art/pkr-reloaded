import React,{useEffect,useRef,useState} from 'react';
import {View,Text} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {AccountText,AccountRow} from './NativeAccount';
import {getMe,getRooms,getClubArchiveStatus,archiveClub,reopenClub,getRoomDetail,getGames,getSavedGame,type ClubArchiveStatus,type Room} from './api';
import {verifyGames,verifyDetail,savedDate,currency,type SavedGame,type SavedDetail} from './records';
const err=(e:unknown)=>e instanceof Error?e.message:'Club records could not be verified.';
async function read(memberId:string){const [me,list]=await Promise.all([getMe(),getRooms()]);if(me.id!==memberId||!Array.isArray(list)||list.some(r=>!r?.id||!r.name||!['host','cohost','member'].includes(r.role||''))||new Set(list.map(r=>r.id)).size!==list.length)throw Error('Current account and club membership could not be verified.');return list}
async function owner(memberId:string,id:string,status:'active'|'ended'){
 const list=await read(memberId);if(!list.some(r=>r.id===id&&r.role==='host'&&r.status===status))throw Error('Club or host access changed.');
 const v=await getClubArchiveStatus(id);
 if(v?.club_id!==id||v.status!==status||![v.unfinished_games,v.unresolved_transfers].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Club status could not be verified.');
 return v;
}
export default function NativeClubManagement({memberId,roomId,onChanged,disabled=false}:{memberId:string;roomId?:string;onChanged:()=>void;disabled?:boolean}){
 const [list,setList]=useState<Room[]|null>(null),[status,setStatus]=useState<ClubArchiveStatus|null>(null),[pending,setPending]=useState<{id:string;name:string;next:'active'|'ended'}|null>(null),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [view,setView]=useState(''),[games,setGames]=useState<SavedGame[]|null>(null),[detail,setDetail]=useState<SavedDetail|null>(null),[viewError,setViewError]=useState('');
 const lock=useRef(false),alive=useRef(false),revision=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;revision.current++}},[]);
 useEffect(()=>{let live=true;setList(null);setStatus(null);setError('');setPending(null);void read(memberId).then(async rows=>{if(!live)return;setList(rows);if(rows.some(r=>r.id===roomId&&r.role==='host'&&r.status==='active')){const s=await owner(memberId,roomId!,'active');if(live)setStatus(s)}}).catch(e=>{if(live)setError(err(e))});return()=>{live=false}},[memberId,roomId,retry]);
 const own=list?.find(r=>r.id===roomId&&r.status==='active'&&r.role==='host'),archived=list?.filter(r=>r.status==='ended')||[],blocked=!status||status.unfinished_games>0||status.unresolved_transfers>0;
 async function apply(){if(!pending||lock.current||disabled)return;const p=pending;lock.current=true;setBusy(true);setError('');setNotice('');
  try{const s=await owner(memberId,p.id,p.next==='ended'?'active':'ended');if(p.next==='ended'&&(s.unfinished_games||s.unresolved_transfers))throw Error('Resolve unfinished sessions and outstanding or unverified transfers first.');
   if(!alive.current)return;
   const ack=p.next==='ended'?await archiveClub(p.id):await reopenClub(p.id);if(ack?.ok!==true)throw Error('Club change was not acknowledged.');
   const [rows,room]=await Promise.all([read(memberId),getRoomDetail(p.id)]);
   if(room.id!==p.id||room.status!==p.next||!rows.some(r=>r.id===p.id&&r.role==='host'&&r.status===p.next))throw Error('Saved club status could not be confirmed.');
   if(alive.current){setList(rows);setPending(null);setView('');setNotice(p.next==='ended'?'Club archived. History retained.':'Club reopened.');onChanged()}
  }catch(e){if(alive.current){setList(null);setStatus(null);setPending(null);setError(err(e)+' Refresh club management before retrying.')}}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function openArchive(id:string){const seq=++revision.current;setView(id);setGames(null);setDetail(null);setViewError('');try{const rows=await read(memberId);if(!rows.some(r=>r.id===id&&r.status==='ended'))throw Error('Archived club access changed.');const g=verifyGames(await getGames(id),id).sort((a,b)=>b.scheduled_at-a.scheduled_at);if(alive.current&&revision.current===seq)setGames(g)}catch(e){if(alive.current&&revision.current===seq)setViewError(err(e))}}
 async function openGame(id:string){const club=view,seq=++revision.current;setDetail(null);setViewError('');if(!games?.some(g=>g.id===id&&g.status==='settled'))return;try{const list=await read(memberId);if(!list.some(r=>r.id===club&&r.status==='ended'))throw Error('Archived club access changed.');const d=verifyDetail(await getSavedGame(id),club,id);if(alive.current&&revision.current===seq)setDetail(d)}catch(e){if(alive.current&&revision.current===seq)setViewError(err(e))}}
 return <Panel title="Club management"><AccountText>Close a club by archiving it. Games, results, memberships and payments are retained.</AccountText><Action label="Refresh club management" secondary disabled={busy||disabled} onPress={()=>setRetry(n=>n+1)}/>
 {own&&<><AccountRow title={own.name} caption="Closure checks"><AccountText>{status?'Checked':'Checking'}</AccountText></AccountRow>{status&&<><AccountText>{status.unfinished_games} unfinished sessions · {status.unresolved_transfers} unresolved transfers</AccountText>{blocked&&<AccountText>Finish or cancel unfinished games and resolve outstanding or unverified transfers before closing.</AccountText>}</>}<Action label="Archive club" disabled={busy||disabled||blocked||!!pending} onPress={()=>setPending({id:own.id,name:own.name,next:'ended'})}/></>}
 <AccountRow title="Archived clubs" caption="View previous clubs separately from active selection."/><AccountText>{!list?'Checking saved clubs…':!archived.length?'No archived clubs.':''}</AccountText>{archived.map(r=><View key={r.id} style={{gap:8}}><AccountRow title={r.name} caption={'Archived · '+(r.role==='host'?'Host':r.role==='cohost'?'Co-host':'Player')}/><Action label="View saved records" secondary disabled={busy||disabled} onPress={()=>void openArchive(r.id)}/>{r.role==='host'&&<Action label="Reopen club" disabled={busy||disabled||!!pending} onPress={()=>setPending({id:r.id,name:r.name,next:'active'})}/>}</View>)}
 {pending&&<View style={{gap:8}}><AccountText>{pending.next==='ended'?'Archive':'Reopen'} {pending.name}? {pending.next==='ended'?'Finish offline sync first. Saved records are retained.':'Current hosting access and club limits apply.'}</AccountText><Action label={pending.next==='ended'?'Confirm archive':'Confirm reopen'} disabled={busy||disabled} onPress={()=>void apply()}/><Action label="Cancel" secondary disabled={busy} onPress={()=>setPending(null)}/></View>}
 {error&&<Text accessibilityRole="alert"><AccountText>{error}</AccountText></Text>}{notice&&<AccountText>{notice}</AccountText>}
 {!!view&&<View style={{gap:8}}><AccountRow title="Saved archive records" caption="Read-only history. Missing amounts are not estimated."/><Action label="Close records" secondary onPress={()=>{revision.current++;setView('');setDetail(null)}}/>{viewError&&<AccountText>{viewError}</AccountText>}{!games?<AccountText>Checking saved sessions…</AccountText>:!games.length?<AccountText>No saved sessions.</AccountText>:games.map(g=><View key={g.id} style={{gap:4}}><AccountRow title={savedDate(g.scheduled_at)} caption={g.status+' · '+(g.location||'Saved session')}/>{g.status==='settled'&&<Action label="View player results" secondary onPress={()=>void openGame(g.id)}/>}</View>)}{detail&&<><AccountRow title={savedDate(detail.scheduled_at)} caption="Recorded player net results"/>{detail.players.map(p=><AccountRow key={p.user_id} title={p.display_name} caption="Recorded net"><AccountText>{currency(p.net,true)}</AccountText></AccountRow>)}</>}</View>}
 </Panel>
}
