import React,{useEffect,useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {membershipView,type Membership} from './membership-access';
export default function MembershipWorkspace({accountId,snapshot,verified,checking,onRefresh}:{accountId:string;snapshot:Membership|null;verified:boolean;checking:boolean;onRefresh:()=>void}){
 const {s}=useThemeStyles(styles);
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  setNow(Date.now());
  const interval=setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(interval);
 },[accountId,snapshot,verified]);
 const view=membershipView(snapshot,accountId,verified&&!checking,now);
 return <Panel title="Account membership" kicker="SAVED ACCESS">
  <View accessible accessibilityRole="summary"><Text style={s.label}>{checking?'Checking saved membership…':view.label}</Text>
  <Text style={s.detail}>{checking?'Checking the current signed-in account.':view.detail}</Text>
  {!checking&&view.limits&&<Text style={s.detail}>{view.limits}</Text>}
  </View>
  <Action label="Refresh saved membership" secondary disabled={checking} onPress={onRefresh}/>
  <Text style={s.detail}>This screen shows existing membership only. It does not start a purchase, restore a store transaction, or change account access.</Text>
 </Panel>
}
const styles=(p:Palette)=>StyleSheet.create({label:{color:p.ink,fontSize:18,fontWeight:'700'},detail:{color:p.muted,fontSize:14,lineHeight:21,marginTop:6}});
