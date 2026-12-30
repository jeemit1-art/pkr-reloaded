'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken,type Event,type User} from '@domain/api';
import {MyInvitations} from './invitations';
import {SessionSignOut} from './account-controls';
import {originalDashboard} from './review-scope';
type Draft={name:string;description:string};
const clean=(v:string)=>v.trim().replace(/\s+/g,' ');
function validate(d:Draft){
 const name=clean(d.name),description=d.description.trim();
 if(name.length<3||name.length>80||/[<>\x00-\x1f]/.test(name)||description.length>240||/[<>\x00-\x1f]/.test(description))throw Error('Use a club name of 3–80 characters and optional description of up to 240 characters.');
 return {name,description};
}
function verifiedList(rooms:Event[]){
 if(!Array.isArray(rooms)||rooms.some(r=>!r||typeof r.id!=='string'||!r.id||typeof r.name!=='string'||!['host','cohost','member'].includes(r.role||''))||new Set(rooms.map(r=>r.id)).size!==rooms.length)throw Error('Your saved club memberships could not be verified.');
 return rooms;
}
export function ClubStart({user,onRefresh,onCreated,onAccount,onHelp}:{user:User;onRefresh:()=>void;onCreated:(rooms:Event[],id:string)=>void;onAccount:()=>void;onHelp:()=>void}){
 const [mode,setMode]=useState<'choose'|'create'|'join'>('choose'),[draft,setDraft]=useState<Draft>({name:'',description:''}),[review,setReview]=useState<Draft|null>(null),[uncertain,setUncertain]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[online,setOnline]=useState(true);
 const live=useRef(false),lock=useRef(false);
 useEffect(()=>{live.current=true;const change=()=>setOnline(navigator.onLine);change();window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{live.current=false;window.removeEventListener('online',change);window.removeEventListener('offline',change)}},[]);
 async function account(token:string){if(getToken()!==token||(await api.auth.me()).id!==user.id||getToken()!==token)throw Error('Your signed-in account changed. Reopen PKR.')}
 async function inspect(token:string,d:Draft,expectedId?:string){
  await account(token);const list=verifiedList(await api.events.list());
  const matches=list.filter(r=>r.role==='host'&&r.host_id===user.id&&r.name===d.name&&(r.description||'')===d.description&&r.buy_in===0&&r.status!=='ended');
  if(!matches.length){if(list.some(r=>r.status!=='ended'))throw Error('Club membership changed. Open your saved club list.');return null}
  if(matches.length!==1||expectedId&&matches[0].id!==expectedId)throw Error('The saved club identity could not be confirmed. Review your existing club records.');
  const match=matches[0],detail=await api.events.get(match.id);
  if(detail.id!==match.id||detail.host_id!==user.id||detail.name!==d.name||(detail.description||'')!==d.description||detail.buy_in!==0||!Array.isArray(detail.members)||detail.members.filter(m=>m.id===user.id&&m.role==='host').length!==1)throw Error('Saved club membership could not be confirmed.');
  await account(token);if(live.current&&getToken()===token)onCreated(list,match.id);
  return match;
 }
 function prepare(){try{setReview(validate(draft));setError('')}catch(e){setError(e instanceof Error?e.message:'Check the club details.')}}
 async function create(){
  if(lock.current||!review||uncertain||!navigator.onLine)return;
  const d=review,token=getToken();if(!token){setError('Restore your original sign-in.');return}
  lock.current=true;setBusy(true);setError('');let submitted=false;
  try{
   await account(token);const [person,rooms]=await Promise.all([api.auth.me(),api.events.list()]);
   if(person.id!==user.id||getToken()!==token||person.is_active!==true)throw Error('Hosting access is unavailable. Review your existing account entitlement first.');
   if(verifiedList(rooms).some(r=>r.status!=='ended'))throw Error('An active club already exists. Refresh your club list rather than creating another first club.');
   if(!live.current||!navigator.onLine||getToken()!==token)return;
   submitted=true;setUncertain(d);const saved=await api.events.create({name:d.name,description:d.description||undefined,buy_in:0});
   if(!saved?.id||saved.host_id!==user.id||saved.name!==d.name||saved.buy_in!==0)throw Error('The club creation acknowledgement was incomplete.');
   if(!await inspect(token,d,saved.id))throw Error('The new club is not yet present in your saved list.');
  }catch(e){if(live.current){setReview(null);setError((e instanceof Error?e.message:'Club setup could not be verified.')+(submitted?' Check saved clubs before attempting another submission.':''));if(!submitted)setUncertain(null)}}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function check(){
  if(lock.current||!uncertain||!navigator.onLine)return;
  const token=getToken();if(!token)return;lock.current=true;setBusy(true);setError('');
  try{if(!await inspect(token,uncertain)){if(live.current)setError('No matching saved club was returned. Creation is not confirmed. Refresh your saved clubs or use the existing account setup; this screen will not submit again.')}}catch(e){if(live.current)setError(e instanceof Error?e.message:'Saved club verification failed.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 return <div className="club-start"><header className="heading"><div><div className="eyebrow">WELCOME TO PKR</div><h1>No available clubs</h1><p>Set up your private club or join an existing club using a personal invitation.</p></div></header>{!online&&<p className="notice" role="status">You are offline. Reconnect before creating or checking saved clubs.</p>}
 <section className="panel"><header className="section-head"><div><h2>Choose how to get started</h2><p>Signed in as {user.name}</p></div></header><div className="tool-grid"><button type="button" className="tool" aria-pressed={mode==='create'} disabled={busy||!!uncertain} onClick={()=>{setMode('create');setReview(null);setError('')}}><strong>Create a private club</strong><small>Host setup · subject to your existing entitlement</small></button><button type="button" className="tool" aria-pressed={mode==='join'} disabled={busy||!!uncertain} onClick={()=>{setMode('join');setReview(null);setError('')}}><strong>Join an existing club</strong><small>Use your private invitation or check approvals</small></button></div></section>
 {mode==='create'&&<section className="panel"><h2>First club setup</h2><p className="muted">This creates a private club only. No session, financial record, subscription or payment is created. Existing host settings can be completed afterwards.</p>{user.is_active!==true?<><p className="notice">Your saved account does not currently have active hosting access. You can still use an approved invitation.</p><a className="btn" href={originalDashboard}>Existing host setup and entitlement</a></>:<div className="form"><label className="field"><span>Club name</span><input className="input" aria-label="Club name" value={draft.name} maxLength={80} disabled={busy||!!review||!!uncertain} onChange={e=>setDraft(v=>({...v,name:e.target.value}))}/></label><label className="field"><span>Description (optional)</span><textarea className="input" aria-label="Club description" value={draft.description} maxLength={240} rows={3} disabled={busy||!!review||!!uncertain} onChange={e=>setDraft(v=>({...v,description:e.target.value}))}/></label>{uncertain?<button className="btn" disabled={busy||!online} onClick={()=>void check()}>Check saved clubs</button>:review?<><p>Review the private club name: <strong>{review.name}</strong>{review.description?' — '+review.description:''}.</p><div className="actions"><button className="btn primary" disabled={busy||!online} onClick={()=>void create()}>Confirm create club</button><button className="btn" disabled={busy} onClick={()=>setReview(null)}>Edit details</button></div></>:<button className="btn primary" disabled={busy||!online} onClick={prepare}>Review club setup</button>}{busy&&<p role="status">Checking saved account and club records…</p>}</div>}{error&&<p className="notice" role="alert">{error}</p>}</section>}
 {mode==='join'&&<section className="panel"><h2>Your private invitation</h2><p>Opening an invitation uses the existing account and host approval rules. Guest access does not create club membership.</p><MyInvitations memberId={user.id} openClub={()=>onRefresh()}/></section>}
 <section className="panel"><h2>Already set up?</h2><div className="actions"><button className="btn" disabled={busy} onClick={onRefresh}>Refresh my clubs</button><button className="btn" disabled={busy} onClick={onAccount}>Account settings</button><button className="btn link" disabled={busy} onClick={onHelp}>Help & support</button><a className="btn link" href={originalDashboard}>Open existing workspace</a><SessionSignOut memberId={user.id} disabled={busy}/></div></section></div>
}
