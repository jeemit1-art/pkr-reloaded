'use client';
import {useEffect,useRef,useState} from 'react';
import {api,getToken,subscribeAuthSession,type RoomDashboardLayout} from '@/lib/api';
import {saveVerifiedSharedLayout,sharedLayoutName,sharedLayoutPreview,verifiedSharedLayout} from '@/lib/shared-layout-choice';
import PkrGlyph from '@/components/PkrGlyph';

export default function RoomExperienceChoice({roomId,canChange,roomName}:{roomId:string;canChange:boolean;roomName?:string}){
 const [layout,setLayout]=useState<RoomDashboardLayout|null>(null),[draft,setDraft]=useState<{base:RoomDashboardLayout;next:RoomDashboardLayout}|null>(null);
 const [retry,setRetry]=useState(0),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const scope=useRef<{roomId:string;token:string|null}|null>(null),lock=useRef<object|null>(null),permission=useRef(canChange);
 permission.current=canChange;
 const active=(s:{roomId:string;token:string|null})=>scope.current===s&&!!s.token&&getToken()===s.token;
 useEffect(()=>subscribeAuthSession(()=>{if(scope.current&&getToken()!==scope.current.token){scope.current=null;lock.current=null;setLayout(null);setDraft(null);setSaving(false);setNotice('');setRetry(v=>v+1)}},false),[]);
 useEffect(()=>{
  const current={roomId,token:getToken()};scope.current=current;
  setLayout(null);setDraft(null);setLoading(true);setSaving(false);setError('');setNotice('');
  if(!roomId||!current.token){setLoading(false);return()=>{if(scope.current===current)scope.current=null}}
  void api.events.dashboardLayout(roomId).then(record=>{
   if(active(current))setLayout(verifiedSharedLayout(record,roomId));
  }).catch(()=>{if(active(current))setError('The saved club layout could not be loaded.')})
    .finally(()=>{if(active(current))setLoading(false)});
  return()=>{if(scope.current===current)scope.current=null;if(lock.current===current)lock.current=null};
 },[roomId,retry]);
 useEffect(()=>{if(!canChange){setDraft(null);setNotice('')}},[canChange]);
 function preview(next:RoomDashboardLayout){
  if(!canChange||loading||!layout||lock.current)return;
  setDraft(next===layout?null:{base:layout,next});setError('');setNotice('');
 }
 async function save(){
  const current=scope.current,proposed=draft;
  if(!current||!active(current)||current.roomId!==roomId||!canChange||!layout||!proposed||lock.current)return;
  lock.current=current;setSaving(true);setError('');setNotice('');
  const allowed=()=>active(current)&&permission.current;
  try{
   const saved=await saveVerifiedSharedLayout(()=>api.events.dashboardLayout(roomId),next=>api.events.saveDashboardLayout(roomId,next),roomId,proposed.base,proposed.next,allowed);
   if(!allowed())return;
   setLayout(saved);setDraft(null);setNotice(sharedLayoutName(saved)+' saved for this club. Open Home to see the change.');
   window.dispatchEvent(new CustomEvent('pkr:room-experience-saved',{detail:{roomId,layout:saved}}));
  }catch(e){if(active(current))setError(e instanceof Error?e.message:'Unable to verify the saved layout.')}
  finally{if(lock.current===current)lock.current=null;if(active(current))setSaving(false)}
 }
 const shown=draft?.next||layout;
 return <div className="pkr-experience-choice" data-testid="pkr-room-appearance" data-room-id={roomId}
   data-layout={layout||'unavailable'} aria-busy={loading||saving}>
   <p>Changes the order of Home for everyone in {roomName||'this club'}. Both layouts retain the current game at the top. Command Centre places club summaries before recent records; Live Poker prioritises game and RSVP actions and puts recent records before the summaries. Device colour mode and Home detail preferences remain unchanged.</p>
   <p className="pkr-experience-choice-note">{loading?'Loading your club’s saved choice…':layout?'Saved layout: '+sharedLayoutName(layout):'Saved layout unavailable'}</p>
   <div className="pkr-experience-choice-options" role="group" aria-label="Poker room appearance choices">
    <button type="button" onClick={()=>preview('command')}
      disabled={!canChange||loading||!layout||saving}
      aria-pressed={shown==='command'} className={shown==='command'?'is-active':''}>
      <span aria-hidden="true"><PkrGlyph name="grid" size={26}/></span><strong>Command Centre</strong>
      <small>Club overview · payments, results and recent activity</small>
    </button>
    <button type="button" onClick={()=>preview('live')}
      disabled={!canChange||loading||!layout||saving}
      aria-pressed={shown==='live'} className={shown==='live'?'is-active':''}>
      <span aria-hidden="true"><PkrGlyph name="table" size={26}/></span><strong>Live Poker</strong>
      <small>Game focus · seating, RSVPs and table shortcuts</small>
    </button>
   </div>
   {shown&&<section className="pkr-shared-layout-preview" aria-label="Dashboard layout preview"><h4>{draft?'Unsaved preview: ':'Current layout: '}{sharedLayoutName(shown)}</h4><p>Home section order{draft?' · nothing has changed for members yet.':'.'}</p><ol>{sharedLayoutPreview(shown).map((label,index)=><li key={label}><span aria-hidden="true">{index+1}</span><span>{label}</span></li>)}</ol>{draft&&canChange&&<div className="pkr-shared-layout-actions"><button type="button" className="pa-button pa-primary" disabled={saving} onClick={()=>void save()}>Save shared layout</button><button type="button" className="pa-button pa-secondary" disabled={saving} onClick={()=>{setDraft(null);setError('');setNotice('')}}>Cancel preview</button></div>}</section>}
   <p className="pkr-experience-choice-note">{canChange?'Host setting · applies to all club members':'Your host controls the appearance for this club'}</p>
   {saving&&<p role="status">Checking and saving shared layout…</p>}{notice&&<p role="status">{notice}</p>}
   {layout&&!saving&&!draft&&<a className="pa-button pa-secondary" href={'/dashboard?room='+encodeURIComponent(roomId)+'&home=night'}>View dashboard</a>}
   {error&&<><p role="alert">{error}</p><button type="button" className="pa-button pa-secondary" disabled={saving} onClick={()=>setRetry(v=>v+1)}>Reload saved layout{draft?' and discard preview':''}</button></>}
 </div>;
}
