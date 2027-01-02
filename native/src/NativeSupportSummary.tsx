import React,{useState} from 'react';
import {Platform,Share,Text,View} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {useTheme} from './theme';
import {nativeEnvironment} from './api';
import {supportAreas,supportIssues,safeSupportSummary,type SupportArea,type SupportIssue} from './batch6-support';
import appConfig from '../app.json';
const bundledVersion=appConfig.expo.version;
export function NativeVersionInformation(){
 const {palette}=useTheme();
 return <View style={{gap:5}}><Text style={{color:palette.ink,fontWeight:'700'}}>Bundled app version: {bundledVersion}</Text><Text style={{color:palette.muted,lineHeight:20}}>Latest distributed build: Not verified. Check the original installation channel. PKR cannot infer a store update from a server or account refresh.</Text></View>
}
export function NativeSupportSummary(){
 const {palette}=useTheme(),[area,setArea]=useState<SupportArea>('account'),[issue,setIssue]=useState<SupportIssue>('guidance'),[summary,setSummary]=useState(''),[notice,setNotice]=useState('');
 const selectArea=(id:SupportArea)=>{setArea(id);setSummary('');setNotice('')};
 const selectIssue=(id:SupportIssue)=>{setIssue(id);setSummary('');setNotice('')};
 const prepare=()=>{setNotice('');setSummary(safeSupportSummary({area,issue,platform:Platform.OS==='ios'?'ios':'android',environment:nativeEnvironment,build:bundledVersion}))};
 return <Panel title="Help and support diagnostics"><Text style={{color:palette.muted,lineHeight:20}}>Choose a help area and issue type. The review includes only public build details and selected categories.</Text>{supportAreas.map(([id,label])=><Action key={id} label={(area===id?'Selected: ':'')+label} secondary onPress={()=>selectArea(id)}/>)}{supportIssues.map(([id,label])=><Action key={id} label={(issue===id?'Selected: ':'')+label} secondary onPress={()=>selectIssue(id)}/>)}<Action label="Prepare support summary" secondary onPress={prepare}/>{summary&&<><Text selectable style={{color:palette.ink,lineHeight:20}}>{summary}</Text><Action label="Share reviewed support summary" secondary onPress={()=>{void Share.share({message:summary}).then(()=>setNotice('Sharing sheet returned. Support receipt is not confirmed.')).catch(()=>setNotice('Sharing unavailable. Copy the reviewed summary instead.'))}}/><Text style={{color:palette.muted}}>Choose your own email or copy the summary. PKR does not send a support request automatically.</Text></>}{notice&&<Text accessibilityLiveRegion="polite" style={{color:palette.muted}}>{notice}</Text>}</Panel>
}
