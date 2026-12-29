'use client';
import {useEffect,useState} from 'react';
import {loadPlayerProfile,profileHref,type PlayerProfileData} from '@/lib/player-profile';
import {WorkspaceAction} from '@/components/ProductWorkspace';
import PlayerTrend,{type Period} from '@/components/PlayerTrend';
import styles from './ProductWorkspace.module.css';
import {useRouter} from 'next/navigation';
export default function MyPerformancePanel({roomId}:{roomId:string}){
 const router=useRouter(),[state,setState]=useState<PlayerProfileData|null>(null),[error,setError]=useState(''),[period,setPeriod]=useState<Period>('all'),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setState(null);setError('');if(!roomId)return;
 loadPlayerProfile(roomId,'me',c.signal).then(v=>{if(!c.signal.aborted)setState(v)}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Personal records unavailable.')});return()=>c.abort();},[roomId,retry]);
 const data=state?.roomId===roomId?state:null;
 return <div className={styles.personalPerformance} data-v5-performance="true">
  {error?<p role="alert" className={styles.notice}>{error}<WorkspaceAction onClick={()=>setRetry(v=>v+1)}>Retry</WorkspaceAction></p>:!data?<p role="status">Checking your linked games…</p>:<>
   {data.warning&&<p className={styles.meta}>{data.warning}</p>}
   <PlayerTrend title="Your performance" rows={data.rows} complete={data.complete} period={period} onChange={setPeriod}
    onOpenRecords={()=>router.push(profileHref(roomId,data.playerId)+'&view=history&period='+period)}
    onMonth={month=>router.push(profileHref(roomId,data.playerId)+'&view=history&period='+period+'&month='+encodeURIComponent(month))}/>
  </>}
 </div>;
}
