import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,Linking,Text,StyleSheet} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {getDeletionRequest,requestAccountDeletion,nativeWebOrigin,type DeletionRequest} from './api';
export default function PrivacyWorkspace(){
 const {s,palette}=useThemeStyles(styles);

 const [open,setOpen]=useState(false),[request,setRequest]=useState<DeletionRequest|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function load(submit=false){if(lock.current)return;lock.current=true;setBusy(true);setNotice('');
  try{const r=submit?await requestAccountDeletion():await getDeletionRequest();if(alive.current){setRequest(r.request);setNotice(submit?'Deletion requested. This is not confirmation of completed deletion.':'');}}
  catch(e){if(alive.current)setNotice(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <Panel title="Privacy & account" kicker="YOUR DATA">
  <Text style={s.body}>Manage your account and request deletion of your personal data. Shared game and settlement history requires a retention review.</Text>
  <Action label="Terms of Service" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/terms').catch(()=>setNotice('Could not open Terms of Service.'))}/>
  <Action label="Privacy information" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/privacy').catch(()=>setNotice('Could not open privacy information.'))}/>
  <Action label="Responsible use & independent help" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/responsible-use').catch(()=>setNotice('Could not open responsible use information.'))}/>
  <Action label={open?'Refresh deletion status':'Manage account deletion'} secondary disabled={busy} onPress={()=>{setOpen(true);void load()}}/>
  {open&&<>
   <Text style={s.body}>{request?'Current request: '+request.status:'No deletion request is currently recorded.'}</Text>
   {(!request||request.status==='cancelled')&&<Action label="Request account deletion" disabled={busy} onPress={()=>Alert.alert('Request account deletion?','This submits a request for verified deletion processing. It does not immediately erase your account or shared records. Continue?', [{text:'Cancel',style:'cancel'},{text:'Request deletion',style:'destructive',onPress:()=>void load(true)}])}/>}
  </>}
  {!!notice&&<Text accessibilityRole="alert" style={s.body}>{notice}</Text>}
 </Panel>
}
const styles=(palette:Palette)=>StyleSheet.create({body:{color:palette.muted,fontSize:14,lineHeight:21}});
