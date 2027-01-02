import React,{useEffect,useRef,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import * as Notifications from 'expo-notifications';
import {Action,Panel} from './NativeWorkspace';
import {useTheme} from './theme';
import {getMe,getRooms,nativeEnvironment,nativePushAvailability,nativePushStatus} from './api';
import {checkClubRegistrations,type ClubRegistration} from './batch5-notification-rooms';
import {registrationLabel} from './device-delivery';
export function NativeNotificationRooms({memberId,projectId,disabled}:{memberId:string;projectId?:string|null;disabled:boolean}){
 const {palette}=useTheme(),[rows,setRows]=useState<ClubRegistration[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),lock=useRef(false),epoch=useRef(0);
 useEffect(()=>{alive.current=true;const sub=AppState.addEventListener('change',state=>{if(state!=='active'){++epoch.current;setRows(null);setNotice('');setError('')}});return()=>{alive.current=false;++epoch.current;sub.remove()}},[]);
 async function check(){
  if(lock.current||disabled)return;const request=++epoch.current,active=()=>alive.current&&epoch.current===request&&AppState.currentState==='active';
  lock.current=true;setBusy(true);setRows(null);setError('');setNotice('');
  try{
   let token:string|null=null;
   if(nativeEnvironment==='production'&&projectId&&(await Notifications.getPermissionsAsync()).granted&&(await nativePushAvailability()).features?.native_push===true&&active()){
    token=(await Notifications.getExpoPushTokenAsync({projectId})).data||null;
   }
   const result=await checkClubRegistrations({viewer:memberId,readAccount:getMe,readClubs:getRooms,active,readStatus:async id=>token?(await nativePushStatus(id,token)).registered:null});
   if(active()){setRows(result);setNotice(token?'Registration checked for this device. Actual delivery is not confirmed.':'No current device token or delivery capability could be verified. Registrations remain unverified.')}
  }catch(e){if(active())setError(e instanceof Error?e.message:'Current notification registrations could not be verified.')}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <Panel title="Notifications across your clubs"><Text style={{color:palette.muted,lineHeight:20}}>Read-only check for this installation and current account. Checking will not request permission, enrol a club or send a test notification.</Text><Action label="Check all club registrations" secondary disabled={disabled||busy} onPress={()=>void check()}/>{rows?.map(r=><View key={r.id} style={{paddingVertical:5}}><Text style={{color:palette.ink,fontWeight:'700'}}>{r.name} · {r.role==='cohost'?'Co-host':r.role==='host'?'Host':'Player'}</Text><Text style={{color:palette.muted}}>{registrationLabel(r.registered)}</Text></View>)}{rows?.length===0&&<Text style={{color:palette.muted}}>No current approved clubs.</Text>}{notice&&<Text accessibilityLiveRegion="polite" style={{color:palette.muted}}>{notice}</Text>}{error&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{error}</Text>}</Panel>
}
