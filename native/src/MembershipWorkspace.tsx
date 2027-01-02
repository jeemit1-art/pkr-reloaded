import React,{useEffect,useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {membershipView,entitlementEvidence,type Membership} from './membership-access';
export default function MembershipWorkspace({accountId,snapshot,verified,checking,onRefresh}:{accountId:string;snapshot:Membership|null;verified:boolean;checking:boolean;onRefresh:()=>void}){
 const {s}=useThemeStyles(styles);
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  setNow(Date.now());
  const interval=setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(interval);
 },[accountId,snapshot,verified]);
 const view=membershipView(snapshot,accountId,verified&&!checking,now);
 const evidence=entitlementEvidence(snapshot,accountId,verified&&!checking,now);
 return <Panel title="Account membership" kicker="SAVED ACCESS">
  <View accessible accessibilityRole="summary"><Text style={s.label}>{checking?'Checking saved membership…':view.label}</Text>
  <Text style={s.detail}>{checking?'Checking the current signed-in account.':view.detail}</Text>
  {!checking&&view.limits&&<Text style={s.detail}>{view.limits}</Text>}
  {evidence&&<><Text style={s.detail}>Billing source: {evidence.source}</Text><Text style={s.detail}>Access: {evidence.status}</Text>{evidence.dateLabel&&<Text style={s.detail}>{evidence.dateLabel}: {evidence.date}</Text>}<Text style={s.detail}>Last verified: {evidence.checked}</Text></>}
  </View>
  <Action label="Refresh saved membership" secondary disabled={checking} onPress={onRefresh}/>
  <Text style={s.detail}>Refresh checks your original signed-in account, including after returning to PKR. For a missing entitlement use account recovery or support, not a new purchase. This screen cannot restore a store transaction or change access.</Text>
 </Panel>
}
const styles=(p:Palette)=>StyleSheet.create({label:{color:p.ink,fontSize:18,fontWeight:'700'},detail:{color:p.muted,fontSize:14,lineHeight:21,marginTop:6}});
