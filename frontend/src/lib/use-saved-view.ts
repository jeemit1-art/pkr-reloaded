'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {accessRejected} from '@/lib/saved-view-records';
type State<T>={key:string;data:T|null;status:'loading'|'ready'|'stale'|'unavailable'|'denied';checkedAt:number;error:string};
const empty=<T,>(key:string):State<T>=>({key,data:null,status:'loading',checkedAt:0,error:''});
// Non-overlapping reads, foreground refresh, request deadlines, backoff.
// Failed reads never replace the last verified snapshot with false zeros.
export function useSavedView<T>(key:string,read:(signal:AbortSignal)=>Promise<T>,intervalMs=15000){
 const [state,setState]=useState<State<T>>(()=>empty<T>(key));
 const trigger=useRef<(invalidate?:boolean)=>void>(()=>{});
 const refresh=useCallback((invalidate=false)=>trigger.current(invalidate),[]);
 useEffect(()=>{
  let alive=true,seq=0,controller:AbortController|null=null,timer:ReturnType<typeof setTimeout>|undefined,failures=0,denied=false;
  setState(empty<T>(key));
  function schedule(){
   if(!alive||denied)return;
   clearTimeout(timer);
   timer=setTimeout(()=>{if(document.visibilityState==='visible')void load();else schedule()},Math.min(60000,intervalMs*Math.max(1,failures)));
  }
  async function load(force=false,invalidate=false){
   if(!alive||(!force&&(controller||denied||document.visibilityState!=='visible')))return;
   if(force){controller?.abort();denied=false;}
   clearTimeout(timer);
   const run=++seq,abort=new AbortController();controller=abort;
   if(invalidate)setState(old=>old.key===key&&old.data?{...old,status:'stale'}:old);
   const deadline=setTimeout(()=>abort.abort(),12000);
   try{
    const data=await read(abort.signal);
    if(!alive||run!==seq)return;
    if(abort.signal.aborted)throw Error('PKR did not respond in time.');
    failures=0;setState({key,data,status:'ready',checkedAt:Date.now(),error:''});
   }catch(e){
    if(!alive||run!==seq)return;
    failures++;denied=accessRejected(e);
    const error=denied?'Your access could not be verified. Return to your club or sign in again.':'PKR could not refresh the saved records. Try refreshing again.';
    setState(old=>denied?{key,data:null,status:'denied',checkedAt:0,error}:{key,data:old.key===key?old.data:null,status:old.key===key&&old.data?'stale':'unavailable',checkedAt:old.key===key?old.checkedAt:0,error});
   }finally{
    clearTimeout(deadline);
    if(alive&&run===seq){controller=null;schedule();}
   }
  }
  const resume=()=>{if(document.visibilityState==='visible')void load()};
  trigger.current=(invalidate=false)=>void load(true,invalidate);
  void load(true);
  document.addEventListener('visibilitychange',resume);window.addEventListener('focus',resume);
  return()=>{alive=false;seq++;controller?.abort();clearTimeout(timer);trigger.current=()=>{};document.removeEventListener('visibilitychange',resume);window.removeEventListener('focus',resume)};
 },[key,read,intervalMs]);
 return {...(state.key===key?state:empty<T>(key)),refresh};
}
