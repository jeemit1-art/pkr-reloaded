'use client';
import {useEffect,useState} from 'react';
import {api,type RoomDashboardLayout} from '@/lib/api';
import PkrGlyph from '@/components/PkrGlyph';

export default function RoomExperienceChoice({roomId,canChange}:{roomId:string;canChange:boolean}){
 const [layout,setLayout]=useState<RoomDashboardLayout>('command');
 const [verified,setVerified]=useState(false),[retry,setRetry]=useState(0);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  let alive=true;
  setLoading(true);setVerified(false);setError('');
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
  setSaving(true);setError('');
  try{
   const record=await api.events.saveDashboardLayout(roomId,next);
   if(record.event_id!==roomId||record.layout!==next)throw Error('The room appearance was not saved.');
   setLayout(record.layout);
   window.dispatchEvent(new CustomEvent('pkr:room-experience-saved',{
    detail:{roomId,layout:record.layout}
   }));
  }catch(e){setError(e instanceof Error?e.message:'Unable to save room appearance.')}
  finally{setSaving(false)}
 }
 return <div className="pkr-experience-choice" data-testid="pkr-room-appearance" data-room-id={roomId}
   data-layout={layout}>
   <p>Choose the layout for the club's complete Home overview. This is shared with the club; your personal Home preference is unchanged.</p>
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
   {error&&<><p role="alert">{error}</p>{!verified&&<button type="button" onClick={()=>setRetry(v=>v+1)}>Retry saved layout</button>}</>}
 </div>;
}
