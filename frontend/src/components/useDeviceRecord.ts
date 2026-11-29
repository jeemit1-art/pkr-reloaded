'use client';
import {useEffect,useState} from 'react';
import {scopeKey} from '@/lib/smart-host';

/** Explicit saves only. Account and room scope is checked before any read/write.
 * Storage is intentionally device-local; it is not an authorised server record. */
export function useDeviceRecord<T>(userId:string,roomId:string,feature:string,initial:T,validate:(value:unknown)=>T){
 const key=userId&&roomId?scopeKey(userId,roomId,feature):'';
 const [state,setState]=useState<{key:string;data:T;error:string}>({key:'',data:initial,error:''});
 useEffect(()=>{
  if(!key)return;
  try{const raw=localStorage.getItem(key);setState({key,data:raw===null?initial:validate(JSON.parse(raw)),error:''});}
  catch{setState({key,data:initial,error:'Saved device data could not be read. Reset or explicitly save a replacement.'});}
 // Initial and validator are stable for a given record type; read only when scope changes.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);
 const ready=!!key&&state.key===key;
 const data=ready?state.data:initial;
 const error=ready?state.error:'';
 function save(next:T){
  if(!ready)return false;
  try{const value=validate(next);localStorage.setItem(key,JSON.stringify(value));setState({key,data:value,error:''});return true;}
  catch(e){setState(prev=>({...prev,error:e instanceof Error?e.message:'Could not save on this device.'}));return false;}
 }
 function reset(){
  if(!ready)return false;
  try{localStorage.removeItem(key);setState({key,data:initial,error:''});return true;}
  catch{setState(prev=>({...prev,error:'Could not remove saved device data.'}));return false;}
 }
 return {ready,data,error,save,reset};
}
