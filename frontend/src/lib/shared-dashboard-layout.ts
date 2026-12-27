'use client';
import {useEffect,useState} from 'react';
import {api,getToken,type RoomDashboardLayout} from '@/lib/api';
type Snapshot={roomId:string;layout:RoomDashboardLayout|null;loading:boolean;error:boolean};
const initial=(roomId:string):Snapshot=>({roomId,layout:null,loading:!!roomId,error:false});
/** Server-authoritative, club-scoped presentation. No local layout cache, writes or gameplay side effects. */
export function useSharedDashboardLayout(roomId:string){
 const [snapshot,setSnapshot]=useState<Snapshot>(()=>initial(roomId));
 useEffect(()=>{
  setSnapshot(initial(roomId));if(!roomId)return;
  let alive=true,sequence=0;const token=getToken();
  const current=(request:number)=>alive&&request===sequence&&getToken()===token;
  const refresh=async()=>{
   const request=++sequence;
   try{
    const record=await api.events.dashboardLayout(roomId);
    if(!current(request))return;
    if(record.event_id!==roomId||!['command','live'].includes(record.layout))throw Error('Invalid shared layout');
    setSnapshot({roomId,layout:record.layout,loading:false,error:false});
   }catch{
    if(current(request))setSnapshot(previous=>({roomId,layout:previous.roomId===roomId?previous.layout:null,loading:false,error:true}));
   }
  };
  const saved=(event:Event)=>{
   const value=(event as CustomEvent<{roomId:string;layout:RoomDashboardLayout}>).detail;
   if(!alive||getToken()!==token||value?.roomId!==roomId||!['command','live'].includes(value.layout))return;
   ++sequence;setSnapshot({roomId,layout:value.layout,loading:false,error:false});
  };
  const focus=()=>{if(document.visibilityState==='visible')void refresh()};
  void refresh();const timer=window.setInterval(focus,45000);
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
  window.addEventListener('pkr:room-experience-saved',saved);
  return()=>{alive=false;++sequence;clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);window.removeEventListener('pkr:room-experience-saved',saved)};
 },[roomId]);
 return snapshot.roomId===roomId?snapshot:initial(roomId);
}
