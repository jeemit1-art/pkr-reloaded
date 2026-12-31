'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {api,getToken} from '@domain/api';
import {categoryLabels,quietWindowLabel,reasonLabel,verifyDeliveryPolicy,type DeliveryPolicy} from '@domain/notification-policy';
import {deliveryReportCsv,verifyDeliveryReport,type DeliveryReport} from '@domain/notification-diagnostics-contract';

const POLICY_CHANGED='pkr:notification-policy-changed';
// Each result belongs to a specific account and club. A late response from
// the previous session must not restore private settings after a switch.
function useScopedRead<T>(roomId:string,memberId:string,enabled:boolean,read:(id:string)=>Promise<unknown>,verify:(raw:unknown,id:string)=>T){
 const scope=memberId+':'+roomId;
 const current=useRef(scope);current.current=scope;
 const [state,setState]=useState<{scope:string;token:string|null;value:T|null;busy:boolean}>({scope:'',token:null,value:null,busy:true});
 const revision=useRef(0),mounted=useRef(false);
 const refresh=useCallback(async()=>{
  const seq=++revision.current,token=getToken();
  if(!mounted.current||!enabled||!roomId||!memberId||!token){if(mounted.current)setState({scope,token,value:null,busy:false});return}
  setState({scope,token,value:null,busy:true});
  try{
   const value=verify(await read(roomId),roomId);
   if(mounted.current&&seq===revision.current&&current.current===scope&&getToken()===token)setState({scope,token,value,busy:false});
  }catch{if(mounted.current&&seq===revision.current&&current.current===scope&&getToken()===token)setState({scope,token,value:null,busy:false})}
 },[scope,roomId,memberId,enabled,read,verify]);
 useEffect(()=>{
  mounted.current=true;void refresh();
  const resume=()=>{if(document.visibilityState==='visible')void refresh()};
  window.addEventListener('focus',resume);window.addEventListener('pageshow',resume);window.addEventListener(POLICY_CHANGED,resume);document.addEventListener('visibilitychange',resume);
  const timer=window.setInterval(resume,60000);
  return()=>{mounted.current=false;++revision.current;window.clearInterval(timer);window.removeEventListener('focus',resume);window.removeEventListener('pageshow',resume);window.removeEventListener(POLICY_CHANGED,resume);document.removeEventListener('visibilitychange',resume)};
 },[refresh]);
 const valid=enabled&&state.scope===scope&&state.token===getToken();
 return {value:valid?state.value:null,busy:enabled&&(!valid||state.busy),refresh};
}
const readPolicy=(id:string)=>api.notifications.deliveryPolicy(id);
const readReport=(id:string)=>api.notifications.deliveryReport(id);
export function NotificationDeliveryPolicyPanel({roomId,memberId,canManage=false}:{roomId:string;memberId:string;canManage?:boolean}){
 const {value,busy,refresh}=useScopedRead<DeliveryPolicy>(roomId,memberId,!!roomId&&!!memberId,readPolicy,verifyDeliveryPolicy);
 return <section aria-label="Alert suppression" data-testid="notification-delivery-policy">
  <h3>Which alerts can arrive?</h3><p>Registration and permission are separate from club alert preferences. Eligible alerts still need the correct recipient and device. The explicit self-test bypasses these preferences.</p>
  {busy?<p role="status">Checking saved alert settings…</p>:!value?.available?<p role="status">Alert preferences are not verified. Device registration does not confirm that an alert will be sent.</p>:<><p>{quietWindowLabel(value)}</p><dl>{value.categories.filter(c=>c.category!=='host'||canManage).map(c=><div key={c.category} className="row"><dt>{categoryLabels[c.category]}</dt><dd>{reasonLabel(c.reason)}</dd></div>)}</dl></>}
  <p>Suppressed updates remain in the saved inbox where applicable. Time-sensitive alerts are not replayed when quiet hours end.</p>
  <div className="actions"><a className="btn" href={'/account?room='+encodeURIComponent(roomId)+'#settings-notifications'}>Manage alert preferences</a><button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}>Recheck preferences</button></div>
 </section>;
}
export function NotificationDeliveryReportPanel({roomId,memberId,host}:{roomId:string;memberId:string;host:boolean}){
 const {value,busy,refresh}=useScopedRead<DeliveryReport>(roomId,memberId,host,readReport,verifyDeliveryReport);
 const [exporting,setExporting]=useState(false),[error,setError]=useState('');
 const active=useRef(true),scope=useRef(memberId+':'+roomId);scope.current=memberId+':'+roomId;
 useEffect(()=>{active.current=true;setError('');return()=>{active.current=false}},[roomId,memberId,host]);
 async function exportReport(){
  if(!host||exporting)return;
  const token=getToken(),key=scope.current;setExporting(true);setError('');
  try{
   const report=verifyDeliveryReport(await readReport(roomId),roomId);
   if(!active.current||scope.current!==key||getToken()!==token)return;
   const csv=deliveryReportCsv(report,roomId),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
   try{const a=document.createElement('a');a.href=url;a.download='pkr-notification-diagnostics.csv';a.click()}finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }catch{if(active.current&&scope.current===key)setError('A current authorised aggregate report could not be exported.')}
  finally{if(active.current&&scope.current===key)setExporting(false)}
 }
 if(!host)return null;
 return <section aria-label="Host notification diagnostics" data-testid="notification-delivery-diagnostics">
  <h3>Notification delivery diagnostics</h3><p>Host-only recorded counts for this club over seven UTC dates. Provider acceptance is not device receipt. Failed includes unconfirmed attempts; suppressed means the target was withheld before dispatch. Unregistered devices are not counted. Totals only include recorded dispatches after activation.</p>
  {busy?<p role="status">Checking recorded dispatches…</p>:!value?.available?<p role="status">Delivery diagnostics unavailable. No verified count is shown.</p>:<><p>{value.from_day} to {value.to_day} (UTC)</p>{value.rows.map(row=><div key={row.channel} className="row"><div><strong>{row.channel==='web'?'Web and installed web app':'Native iOS and Android'}</strong><p>{row.attempted} attempted · {row.accepted} accepted · {row.failed} failed or unconfirmed · {row.suppressed} suppressed</p></div></div>)}{value.reminders&&<p>{value.reminders.unresolved} unresolved reminder reservations · {value.reminders.not_confirmed} reminders without confirmed acceptance. An uncertain reservation is not automatically resent.</p>}<button className="btn" type="button" disabled={exporting} onClick={()=>void exportReport()}>Export aggregate CSV</button></>}
  <button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}>Refresh diagnostics</button>{error&&<p role="alert">{error}</p>}
 </section>;
}
