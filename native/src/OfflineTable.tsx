import React,{useEffect,useState} from 'react';
import {AppState,View,Text,TextInput} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {useTheme} from './theme';
import {getSession,nativeEnvironment} from './api';
import {Action,Panel} from './NativeWorkspace';
import {DraftTray} from './DraftTray';
import {recoverSeats,seatSnapshot} from './cash-drafts';
import {verifyLive,type LiveDetail,type LivePlayer} from './host-records';
import {savedDate} from './records';

const key='pkr_offline_'+nativeEnvironment;
async function sessionId(){
 const token=await getSession();
 if(!token)throw Error('Sign in to prepare device recovery.');
 return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,token);
}
export async function prepareOffline(game:LiveDetail,owner:string){
 const record=seatSnapshot(game,owner,await sessionId());
 if(new TextEncoder().encode(record).length>2000)throw Error('This table exceeds the secure storage size. Use individual seat drafts.');
 await SecureStore.setItemAsync(key,record,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
}
export const clearOffline=()=>SecureStore.deleteItemAsync(key);
export function OfflineTable({retry}:{retry:()=>void}){
 const {palette}=useTheme();
 const [attempt,setAttempt]=useState(0);
 const [data,setData]=useState<ReturnType<typeof recoverSeats>>(),[selected,setSelected]=useState<LivePlayer|null>(null);
 const [count,setCount]=useState(''),[total,setTotal]=useState(''),[cash,setCash]=useState('');
 useEffect(()=>{
  let live=true,expiry:ReturnType<typeof setTimeout>|undefined;
  async function load(){
   try{
    const raw=await SecureStore.getItemAsync(key);
    if(!raw)return;
    const snap=recoverSeats(raw,await sessionId());
    verifyLive(snap.game,snap.game.event_id,snap.game.id);
    if(live){setData(snap);expiry=setTimeout(()=>setData(undefined),Math.max(0,JSON.parse(raw).at+43200000-Date.now()))}
   }catch{if(live)setData(undefined)}
  }
  const sub=AppState.addEventListener('change',state=>{if(state!=='active'){live=false;setData(undefined);setSelected(null)}else setAttempt(n=>n+1)});
  void load();return()=>{live=false;sub.remove();clearTimeout(expiry)};
 },[attempt]);
 const g=data?.game;
 function field(label:string,value:string,onChangeText:(s:string)=>void){
  return <View><Text style={{color:palette.muted}}>{label}</Text><TextInput accessibilityLabel={label} keyboardType="decimal-pad" value={value} onChangeText={onChangeText} style={{minHeight:48,padding:10,color:palette.ink,backgroundColor:palette.field}}/></View>
 }
 return <Panel title="Connection unavailable" kicker="DEVICE ONLY">
  <Action label="Reconnect to PKR" onPress={retry}/>
  {data&&g&&<>
   <Text style={{color:palette.ink}}>{savedDate(g.scheduled_at)} · Last saved seats. Check each seat before recording a draft. No changes are sent offline.</Text>
   <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{g.players.map(p=><Action key={p.user_id} label={p.display_name} secondary={selected!==p} onPress={()=>{
    setSelected(p);setCount(String(p.buy_ins));setTotal(((p.buy_in_total??0)/100).toFixed(2));setCash(p.cashout===null?'':(p.cashout/100).toFixed(2));
   }}/>)}</View>
   {selected&&<>{field('Buy-in count',count,setCount)}{field('Total buy-ins ($)',total,setTotal)}{field('Cash-out ($)',cash,setCash)}</>}
   <DraftTray game={g} owner={data.owner} selected={selected} count={count} total={total} cash={cash} restore={(d,p)=>{setSelected(p);setCount(String(d.after[0]));setTotal((d.after[1]/100).toFixed(2));setCash(d.after[2]===null?'':(d.after[2]/100).toFixed(2));}} blocked={()=>{}} disabled={false} localOnly/>
  </>}
 </Panel>
}
