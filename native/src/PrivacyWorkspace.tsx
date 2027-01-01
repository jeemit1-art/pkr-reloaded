import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,Linking,Text,StyleSheet} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {getDeletionRequest,requestAccountDeletion,nativeWebOrigin,getOfflineScope,getMe} from './api';
import {readDeletionRecord,canRequestDeletion,deletionStatusText,submitVerifiedDeletion,type DeletionRecord} from './deletion-readback';
export default function PrivacyWorkspace({memberId}:{memberId:string}){
 const {s}=useThemeStyles(styles);
 const [open,setOpen]=useState(false),[request,setRequest]=useState<DeletionRecord|null>(null),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const lock=useRef(false),alive=useRef(false),scope=useRef(memberId),verifiedDevice=useRef<string|null>(null);scope.current=memberId;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function load(submit=false,base:DeletionRecord|null=null,confirmedDevice:string|null=null){
  if(lock.current||!alive.current||!memberId)return;
  const owner=memberId,active=()=>alive.current&&scope.current===owner;
  lock.current=true;verifiedDevice.current=null;setBusy(true);setVerified(false);setNotice('');setError('');
  try{
   const device=await getOfflineScope(true);if(!device)throw Error('Sign in to review your privacy settings.');
   if(submit&&device!==confirmedDevice)throw Error('Your signed-in session changed. Refresh and review your deletion status again.');
   const check=async()=>{if(!active()||await getOfflineScope()!==device||(await getMe()).id!==owner||!active())throw Error('Your signed-in account changed. Reopen privacy settings.')};
   const read=async()=>{await check();const saved=await getDeletionRequest();await check();return saved};
   const saved=submit?await submitVerifiedDeletion(read,async()=>{await check();return requestAccountDeletion()},base,active):readDeletionRecord(await read());
   if(active()){verifiedDevice.current=device;setRequest(saved);setVerified(true);if(submit)setNotice('Deletion request recorded. This is not confirmation of completed deletion.')}
  }catch(e){if(active()){setRequest(null);setError(e instanceof Error?e.message:'Saved deletion status is unavailable. Refresh before submitting.')}}
  finally{lock.current=false;if(active())setBusy(false)}
 }
 return <Panel title="Privacy & account" kicker="YOUR DATA">
  <Text style={s.body}>Manage your account and request deletion of your personal data. Shared game and settlement history requires a retention review.</Text>
  <Text style={s.body}>Synchronise offline records first. Account deletion is not confirmation of subscription cancellation. Use your original billing channel to manage an existing subscription.</Text>
  <Action label="Terms of Service" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/terms').catch(()=>setNotice('Could not open Terms of Service.'))}/>
  <Action label="Privacy information" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/privacy').catch(()=>setNotice('Could not open privacy information.'))}/>
  <Action label="Responsible use & independent help" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/responsible-use').catch(()=>setNotice('Could not open responsible use information.'))}/>
  <Action label={open?'Refresh deletion status':'Manage account deletion'} secondary disabled={busy} onPress={()=>{setOpen(true);void load()}}/>
  {open&&<>
   <Text accessibilityLiveRegion="polite" style={s.body}>{busy?'Checking your saved deletion status…':verified?deletionStatusText(request):'Saved deletion status unavailable. Refresh before submitting a request.'}</Text>
   {verified&&canRequestDeletion(request)&&<Action label="Request account deletion" disabled={busy} onPress={()=>{const base=request,device=verifiedDevice.current;if(!device)return;Alert.alert('Request account deletion?','This submits a request for verified deletion processing. It does not immediately erase your account or shared records. Continue?', [{text:'Cancel',style:'cancel'},{text:'Request deletion',style:'destructive',onPress:()=>void load(true,base,device)}])}}/>}
  </>}
  {!!notice&&<Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.body}>{error}</Text>}
 </Panel>
}
const styles=(palette:Palette)=>StyleSheet.create({body:{color:palette.muted,fontSize:14,lineHeight:21}});
