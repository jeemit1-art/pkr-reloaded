'use client';
import {useState} from 'react';
import {api,type HostPlanningRecord} from '@/lib/api';

export default function CloudPlanningSync<T>({roomId,kind,ready,data,validate,saveLocal,summary}:{roomId:string;kind:string;ready:boolean;data:T;validate:(x:unknown)=>T;saveLocal:(x:T)=>boolean;summary:(x:T)=>string}){
 const [remote,setRemote]=useState<HostPlanningRecord|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState<'load'|'save'|null>(null);
 async function check(){
  if(busy)return;
  setBusy(true);setNotice('');setConfirm(null);setRemote(null);
  try{
   const result=await api.hostPlanning.read(roomId,kind);
   if(result.event_id!==roomId||result.kind!==kind||!Number.isSafeInteger(result.revision)||result.revision<0)throw Error('Unexpected cloud record.');
   if(result.revision>0)validate(result.data);
   setRemote(result);
  }catch{setNotice('Cloud sync is unavailable. Your device copy has not changed.');}
  finally{setBusy(false);}
 }
 async function publish(){
  if(!ready||!remote||busy||confirm!=='save')return;
  setBusy(true);setNotice('');setConfirm(null);
  try{
   const result=await api.hostPlanning.save(roomId,kind,remote.revision,validate(data));
   if(result.event_id!==roomId||result.kind!==kind||result.revision!==remote.revision+1)throw Error('Cloud save unconfirmed.');
   validate(result.data);setRemote(result);setNotice('Cloud copy saved. Other signed-in devices can load it.');
  }catch{setRemote(null);setNotice('Cloud save could not be confirmed. Check the cloud copy again before retrying.');}
  finally{setBusy(false);}
 }
 function restore(){
  if(!ready||!remote||!remote.revision||confirm!=='load')return;
  try{
   if(!saveLocal(validate(remote.data)))throw Error('Device save failed');
   setNotice('Cloud copy loaded onto this device.');
  }catch{setNotice('Could not load the cloud copy. Review the existing device data.');}
  setConfirm(null);
 }
 const cloud=remote&&remote.revision>0?validate(remote.data):null;
 const same=cloud!==null&&JSON.stringify(cloud)===JSON.stringify(data);
 return <div className="pkr-smart-review" aria-label="Cross-device planning sync">
  <h4>Cloud sync</h4><p>Keep a private planning copy under your approved account. Sync is explicit; it never changes a game, reservation or money record.</p>
  <div className="pkr-smart-actions"><button type="button" className="pkr-smart-button" disabled={!ready||busy} onClick={()=>void check()}>{busy?'Checking…':'Check cloud copy'}</button></div>
  {remote&&<>
   <div className="pkr-smart-records"><div><span><strong>This device</strong><small>{summary(data)}</small></span></div><div><span><strong>Cloud copy</strong><small>{cloud===null?'No cloud copy yet':summary(cloud)}{remote.updated_at?' · '+new Date(remote.updated_at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'}):''}</small></span></div></div>
   {same?<p role="status">The device and cloud copies match.</p>:<div className="pkr-smart-actions">
    <button type="button" className="pkr-smart-button" disabled={!ready||busy||cloud===null} onClick={()=>setConfirm('load')}>Load cloud copy</button>
    <button type="button" className="pkr-smart-button" disabled={!ready||busy} onClick={()=>setConfirm('save')}>Save device copy to cloud</button>
   </div>}
   {confirm&&<div className="pkr-smart-section"><p role="alert">{confirm==='load'?'Replace the current device copy with the checked cloud copy?':'Save this device copy as the new cloud version? Other devices will need to load it.'}</p><div className="pkr-smart-actions"><button type="button" className="pkr-smart-primary" disabled={busy||!ready} onClick={()=>confirm==='load'?restore():void publish()}>Confirm {confirm==='load'?'load':'save'}</button><button type="button" className="pkr-smart-button" disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button></div></div>}
  </>}
  {notice&&<p role="status">{notice}</p>}
 </div>
}
