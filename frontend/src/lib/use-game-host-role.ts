'use client';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';

/** Never infer host rights from a cached token, account plan or a game URL. */
export function useGameHostRole(eventId:string|undefined){
  const [revision,setRevision]=useState(0);
  const [checked,setChecked]=useState<{id:string;host:boolean;error:boolean;viewerId?:string}|null>(null);
  useEffect(()=>{
    let live=true;
    setChecked(null);
    if(eventId)void Promise.all([api.auth.me(),api.events.get(eventId)])
      .then(([user,event])=>{
        if(live){const member=event.members.find(m=>m.id===user.id);setChecked({id:eventId,host:!!member&&(member.role==='host'||member.role==='cohost'),error:false,viewerId:member?user.id:undefined});}
      }).catch(()=>{if(live)setChecked({id:eventId,host:false,error:true});});
    return()=>{live=false};
  },[eventId,revision]);
  return {isHost:checked?.id===eventId&&checked?.host===true,
    viewerId:checked?.id===eventId?checked?.viewerId:undefined,
    roleError:checked?.id===eventId&&checked?.error===true,
    retryRole:()=>setRevision(n=>n+1)};
}
