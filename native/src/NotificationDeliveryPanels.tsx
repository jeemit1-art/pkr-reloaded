import React,{useEffect,useRef,useState} from 'react';
import {AppState,Share,Text,View} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {getNotificationDeliveryPolicy,getNotificationDeliveryReport} from './api';
import {categoryLabels,quietWindowLabel,reasonLabel,verifyDeliveryPolicy,type DeliveryPolicy} from './notification-policy';
import {deliveryReportCsv,verifyDeliveryReport,type DeliveryReport} from './notification-diagnostics-contract';

function useScopedRead<T>(roomId:string,revision:string,read:(id:string)=>Promise<unknown>,verify:(raw:unknown,id:string)=>T){
 const [state,setState]=useState<{key:string;value:T|null;busy:boolean}>({key:'',value:null,busy:true});
 const [reload,setReload]=useState(0),key=roomId+':'+revision;
 useEffect(()=>{
  let active=true,seq=0;
  const refresh=()=>{const request=++seq;setState({key,value:null,busy:true});void read(roomId).then(raw=>verify(raw,roomId)).then(value=>{if(active&&request===seq)setState({key,value,busy:false})}).catch(()=>{if(active&&request===seq)setState({key,value:null,busy:false})})};
  refresh();const sub=AppState.addEventListener('change',v=>{if(v==='active')refresh()});
  const timer=setInterval(()=>{if(AppState.currentState==='active')refresh()},60000);
  return()=>{active=false;sub.remove();clearInterval(timer)};
 },[roomId,key,reload,read,verify]);
 return {value:state.key===key?state.value:null,busy:state.key!==key||state.busy,refresh:()=>setReload(v=>v+1)};
}
const readPolicy=(id:string)=>getNotificationDeliveryPolicy(id);
const readReport=(id:string)=>getNotificationDeliveryReport(id);
const styles=(p:Palette)=>({body:{color:p.muted,fontSize:14,lineHeight:21},label:{color:p.ink,fontSize:14,fontWeight:'700' as const},row:{gap:4,paddingVertical:6}});
export function NativeNotificationPolicy({roomId,revision,canManage,settingsOpen,onSettings}:{roomId:string;revision:string;canManage:boolean;settingsOpen:boolean;onSettings:()=>void}){
 const {s}=useThemeStyles(styles);
 const {value,busy,refresh}=useScopedRead<DeliveryPolicy>(roomId,revision,readPolicy,verifyDeliveryPolicy);
 return <Panel title="Which alerts can arrive?">
  <Text style={s.body}>Registration is separate from club alert preferences. The explicit self-test bypasses these preferences.</Text>
  {busy?<Text accessibilityRole="text" style={s.body}>Checking saved alert settings…</Text>:!value?.available?<Text style={s.body}>Alert preferences are not verified. Device registration does not confirm dispatch.</Text>:<><Text style={s.label}>{quietWindowLabel(value)}</Text>{value.categories.filter(c=>c.category!=='host'||canManage).map(c=><View key={c.category} style={s.row}><Text style={s.label}>{categoryLabels[c.category]}</Text><Text style={s.body}>{reasonLabel(c.reason)}</Text></View>)}</>}
  <Text style={s.body}>Suppressed updates remain in the saved inbox where applicable. Time-sensitive alerts are not replayed after quiet hours.</Text>
  <Action label={settingsOpen?'Hide alert settings':'Open alert settings'} secondary onPress={onSettings}/><Action label="Recheck preferences" secondary disabled={busy} onPress={refresh}/>
 </Panel>;
}
export function NativeNotificationDiagnostics({roomId,memberId,refreshKey}:{roomId:string;memberId:string;refreshKey:number}){
 const {s}=useThemeStyles(styles),{value,busy,refresh}=useScopedRead<DeliveryReport>(roomId,memberId+':'+refreshKey,readReport,verifyDeliveryReport);
 const [exporting,setExporting]=useState(false),[error,setError]=useState('');
 const alive=useRef(false),scope=useRef(memberId+':'+roomId);scope.current=memberId+':'+roomId;
 useEffect(()=>{alive.current=true;setError('');return()=>{alive.current=false}},[memberId,roomId]);
 async function exportReport(){if(exporting)return;const key=scope.current;setExporting(true);setError('');try{const report=verifyDeliveryReport(await readReport(roomId),roomId);if(alive.current&&scope.current===key)await Share.share({message:deliveryReportCsv(report,roomId),title:'PKR notification diagnostics CSV'})}catch{if(alive.current&&scope.current===key)setError('A current authorised aggregate report could not be exported.')}finally{if(alive.current&&scope.current===key)setExporting(false)}}
 return <Panel title="Notification delivery diagnostics">
  <Text style={s.body}>Host-only recorded counts for seven UTC dates. Provider acceptance is not device receipt. Failed includes unconfirmed attempts. Suppression means withheld before dispatch. Unregistered devices are not counted.</Text>
  {busy?<Text style={s.body}>Checking recorded dispatches…</Text>:!value?.available?<Text style={s.body}>Delivery diagnostics unavailable. No verified count is shown.</Text>:<><Text style={s.label}>{value.from_day} to {value.to_day} (UTC)</Text>{value.rows.map(row=><View style={s.row} key={row.channel}><Text style={s.label}>{row.channel==='web'?'Web and installed web app':'Native iOS and Android'}</Text><Text style={s.body}>{row.attempted} attempted · {row.accepted} accepted · {row.failed} failed or unconfirmed · {row.suppressed} suppressed</Text></View>)}{value.reminders&&<Text style={s.body}>{value.reminders.unresolved} unresolved reminder reservations · {value.reminders.not_confirmed} without confirmed acceptance. Uncertain reservations are not automatically resent.</Text>}<Action label="Share aggregate CSV" secondary disabled={exporting} onPress={()=>void exportReport()}/></>}
  <Action label="Refresh diagnostics" secondary disabled={busy} onPress={refresh}/>{error&&<Text accessibilityRole="alert" style={s.body}>{error}</Text>}
 </Panel>;
}
