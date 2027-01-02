import {useEffect,useRef,useState} from 'react';
import {readDashboardInsights,readDashboardClubs,activityDestination,verifyDashboardScope,approvedClubs,readDashboardWithDeadline,dashboardSlowMs,type Activity,type DashboardInsights,type ClubHomeRow,type DashboardIO} from '@domain/dashboard-insights';
import type {HomeIdentity} from '@domain/home-attention-contract';
export function useDashboardInsights(io:DashboardIO,scope:HomeIdentity,revision:number){
 const [state,setState]=useState<{key:string;data:DashboardInsights|null;failed?:boolean}|null>(null),[clubState,setClubState]=useState<{key:string;rows:ClubHomeRow[]|null}|null>(null),[expanded,setExpanded]=useState(false),[retry,setRetry]=useState(0),[error,setError]=useState(''),[slowKey,setSlowKey]=useState('');
 const key=JSON.stringify([scope.roomId,scope.memberId,scope.role,revision,retry]);
 const live=useRef(''),mounted=useRef(false);live.current=key;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;live.current=''}},[]);
 useEffect(()=>{const cancel=new AbortController();const current=()=>!cancel.signal.aborted&&live.current===key;setError('');
  const slow=setTimeout(()=>{if(current())setSlowKey(key)},dashboardSlowMs);
  void readDashboardWithDeadline(signal=>readDashboardInsights(io,scope,()=>current()&&!signal.aborted,undefined,signal),cancel.signal).then(data=>{if(current())setState({key,data})}).catch(()=>{if(current())setState({key,data:null,failed:true})}).finally(()=>clearTimeout(slow));
  return()=>{clearTimeout(slow);cancel.abort()}
 },[key,io]);
 useEffect(()=>{if(!expanded)return;const cancel=new AbortController();const current=()=>!cancel.signal.aborted&&live.current===key;
  void readDashboardWithDeadline(signal=>readDashboardClubs(io,scope,()=>current()&&!signal.aborted),cancel.signal).then(rows=>{if(current())setClubState({key,rows})}).catch(()=>{if(current())setClubState({key,rows:null})});
  return()=>cancel.abort()
 },[key,io,expanded]);
 const data=state?.key===key?state.data:null,clubs=clubState?.key===key?clubState.rows:null;
 async function open(event:Activity,run:(d:Awaited<ReturnType<typeof activityDestination>>)=>void){
  setError('');try{const d=await activityDestination(io,scope,event);if(mounted.current&&live.current===key)run(d)}catch{if(mounted.current&&live.current===key)setError('Saved activity or club access changed. Refresh before opening it.')}
 }
 async function openClub(id:string,run:()=>void){setError('');try{await verifyDashboardScope(io,scope);const [person,list]=await Promise.all([io.person(),io.rooms()]);if(person.id!==scope.memberId||!approvedClubs(list).some(r=>r.id===id)||!mounted.current||live.current!==key)throw Error();run()}catch{if(mounted.current&&live.current===key){setClubState(null);setError('Club access changed. Refresh your approved clubs.')}}}
 async function openPerformance(run:()=>void){setError('');try{await verifyDashboardScope(io,scope);if(mounted.current&&live.current===key)run()}catch{if(mounted.current&&live.current===key){setState({key,data:null});setError('Account or club access changed.')}}}
 return {data,loading:state?.key!==key,slow:state?.key!==key&&slowKey===key,loadFailed:state?.key===key&&state.failed===true,clubs,clubsLoading:expanded&&clubState?.key!==key,expanded,toggle:()=>setExpanded(v=>!v),error,refresh:()=>{setState(null);setClubState(null);setRetry(v=>v+1)},open,openClub,openPerformance};
}
