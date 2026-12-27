'use client';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';

/** Never infer host rights from a cached token, account plan or a game URL. */
export function useGameHostRole(eventId:string|undefined){
  const [revision,setRevision]=useState(0);
  const [checked,setChecked]=useState<{id:string;host:boolean;error:boolean}|null>(null);
  useEffect(()=>{
    let live=true;
    setChecked(null);
    if(eventId)void Promise.all([api.auth.me(),api.events.get(eventId)])
      .then(([user,event])=>{
        if(live)setChecked({id:eventId,host:event.members.some(m=>m.id===user.id&&(m.role==='host'||m.role==='cohost')),error:false});
      }).catch(()=>{if(live)setChecked({id:eventId,host:false,error:true});});
    return()=>{live=false};
  },[eventId,revision]);
  return {isHost:checked?.id===eventId&&checked?.host===true,
    roleError:checked?.id===eventId&&checked?.error===true,
    retryRole:()=>setRevision(n=>n+1)};
}
