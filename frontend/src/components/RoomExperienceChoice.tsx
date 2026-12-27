'use client';
import {useEffect,useState} from 'react';
import {api,type RoomDashboardLayout} from '@/lib/api';
import PkrGlyph from '@/components/PkrGlyph';

export default function RoomExperienceChoice({roomId,canChange}:{roomId:string;canChange:boolean}){
 const [layout,setLayout]=useState<RoomDashboardLayout>('command');
 const [verified,setVerified]=useState(false),[retry,setRetry]=useState(0);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  let alive=true;
  setLoading(true);setVerified(false);setError('');setNotice('');
  if(!roomId){setLoading(false);return}
  void api.events.dashboardLayout(roomId).then(record=>{
   if(!alive)return;
   if(record.event_id!==roomId||!['command','live'].includes(record.layout))throw Error('Invalid saved club layout.');
   setLayout(record.layout);setVerified(true);
  }).catch(()=>{if(alive)setError('The saved room appearance could not be loaded.')})
    .finally(()=>{if(alive)setLoading(false)});
  return()=>{alive=false};
 },[roomId,retry]);
 async function choose(next:RoomDashboardLayout){
  if(!canChange||loading||!verified||saving||!roomId||next===layout)return;
  setSaving(true);setError('');setNotice('');
  try{
   const record=await api.events.saveDashboardLayout(roomId,next);
   if(record.event_id!==roomId||record.layout!==next)throw Error('The room appearance was not saved.');
   const saved=await api.events.dashboardLayout(roomId);
   if(saved.event_id!==roomId||saved.layout!==next)throw Error('The saved layout could not be confirmed. Reload the setting before trying again.');
   setLayout(saved.layout);setNotice((saved.layout==='command'?'Command Centre':'Live Poker')+' saved for this club. Open Home to see the change.');
   window.dispatchEvent(new CustomEvent('pkr:room-experience-saved',{
    detail:{roomId,layout:record.layout}
   }));
  }catch(e){setVerified(false);setError(e instanceof Error?e.message:'Unable to verify the saved layout.');}
  finally{setSaving(false)}
 }
 return <div className="pkr-experience-choice" data-testid="pkr-room-appearance" data-room-id={roomId}
   data-layout={layout}>
   <p>Changes the order of Home for everyone in this club. Both layouts retain the current game at the top. Command Centre places club summaries before recent records; Live Poker prioritises game and RSVP actions and puts recent records before the summaries. Your personal colour mode and Home detail preference remain unchanged.</p>
   <div className="pkr-experience-choice-options" role="group" aria-label="Poker room appearance choices">
    <button type="button" onClick={()=>void choose('command')}
      disabled={!canChange||loading||!verified||saving}
      aria-pressed={!loading&&verified&&layout==='command'} className={verified&&layout==='command'?'is-active':''}>
      <span aria-hidden="true"><PkrGlyph name="grid" size={26}/></span><strong>Command Centre</strong>
      <small>Club overview · payments, results and recent activity</small>
    </button>
    <button type="button" onClick={()=>void choose('live')}
      disabled={!canChange||loading||!verified||saving}
      aria-pressed={!loading&&verified&&layout==='live'} className={verified&&layout==='live'?'is-active':''}>
      <span aria-hidden="true"><PkrGlyph name="table" size={26}/></span><strong>Live Poker</strong>
      <small>Game focus · seating, RSVPs and table shortcuts</small>
    </button>
   </div>
   <p className="pkr-experience-choice-note">{loading?'Loading your club’s saved choice…':
      canChange?'Host setting · applies to all club members':'Your host controls the appearance for this club'}</p>
   {saving&&<p role="status">Saving shared layout…</p>}{notice&&<p role="status">{notice}</p>}
   {verified&&!saving&&<a className="pa-button pa-secondary" href={'/dashboard?room='+encodeURIComponent(roomId)+'&home=night'}>View dashboard</a>}
   {error&&<><p role="alert">{error}</p>{!verified&&<button type="button" onClick={()=>setRetry(v=>v+1)}>Retry saved layout</button>}</>}
 </div>;
}
