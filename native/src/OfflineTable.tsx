import React,{useEffect,useState} from 'react';
import {Alert,AppState,View,Text,TextInput} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {useTheme} from './theme';
import {getSession,getOfflineScope,getMe,nativeEnvironment} from './api';
import {Action,Panel} from './NativeWorkspace';
import {DraftTray} from './DraftTray';
import {recoverSeats,seatSnapshot,localCashProjection,type SeatDraft} from './cash-drafts';
import {verifyLive,type LiveDetail,type LivePlayer} from './host-records';
import {savedDate,currency} from './records';
import {offlineCache,offlineLifetime,offlineCapacity} from './offline-cache';
import {OfflineClock,clearOfflineClocks} from './OfflineClock';
import {OfflineHand,clearOfflineHands} from './OfflineHand';

const key='pkr_offline_'+nativeEnvironment;
const storage={get:(k:string)=>SecureStore.getItemAsync(k),set:(k:string,v:string)=>SecureStore.setItemAsync(k,v,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:(k:string)=>SecureStore.deleteItemAsync(k)};
const cache=offlineCache(storage,key+'.tables');
type Recovery=ReturnType<typeof recoverSeats>;
async function legacyScope(){
 const token=await getSession();
 return token?Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,token):null;
}
export async function prepareOffline(game:LiveDetail,owner:string){
 // A fresh account read plus the caller's verified room role precedes caching.
 if((await getMe()).id!==owner)throw Error('The signed-in host changed.');
 const scope=await getOfflineScope(true);
 if(!scope||(await getMe()).id!==owner||await getOfflineScope()!==scope)throw Error('The signed-in host changed.');
 const now=Date.now(),raw=seatSnapshot(game,owner,scope,now);
 recoverSeats(raw,scope,now);
 await cache.save(scope,game.id,now,raw);
}
export async function forgetOfflineGame(id:string){
 const scope=await getOfflineScope();
 if(scope)await cache.forget(scope,id);
 const raw=await storage.get(key);
 if(raw){try{if(JSON.parse(raw).id===id)await storage.remove(key)}catch{/* corrupt legacy cache cannot be opened */}}
}
export async function clearOffline(){
 await Promise.all([cache.clear(),storage.remove(key),clearOfflineClocks(),clearOfflineHands()]);
}
export function OfflineTable({retry,roomId,memberId}:{retry:()=>void;roomId?:string;memberId?:string}){
 const {palette}=useTheme();
 const [attempt,setAttempt]=useState(0),[tables,setTables]=useState<Recovery[]>([]),[tableId,setTableId]=useState('');
 const [selected,setSelected]=useState<LivePlayer|null>(null),[drafts,setDrafts]=useState<SeatDraft[]>([]);
 const [count,setCount]=useState(''),[total,setTotal]=useState(''),[cash,setCash]=useState(''),[warning,setWarning]=useState('');
 useEffect(()=>{
  let live=true,expiry:ReturnType<typeof setTimeout>|undefined;
  const valid=(s:Recovery)=>!roomId||s.game.event_id===roomId;
  async function load(){
   try{
    const scope=await getOfflineScope(),legacy=await legacyScope(),now=Date.now();
    const result=scope?await cache.list(scope,now):{rows:[],damaged:0};
    const found:Recovery[]=[];let damaged=result.damaged;
    for(const row of result.rows){try{found.push(recoverSeats(row.raw,scope!,now))}catch{damaged++}}
    // Older installations keep the original single table if it is still valid.
    const raw=await storage.get(key);
    if(raw&&legacy){try{const s=recoverSeats(raw,legacy,now);if(!found.some(f=>f.game.id===s.game.id))found.push(s)}catch{/* expired or different sign-in */}}
    if(!live||scope!==await getOfflineScope()||legacy!==await legacyScope()||!live)return;
    const list=found.filter(s=>valid(s)&&(!memberId||s.owner===memberId));
    for(const s of list)verifyLive(s.game,s.game.event_id,s.game.id);
    if(!live)return;
    setTables(list);setSelected(null);setDrafts([]);setTableId(old=>list.some(s=>s.game.id===old)?old:list[0]?.game.id||'');
    setWarning(damaged?'Some recovery records could not be opened. Reconnect before using those tables.':'');
    if(list.length)expiry=setTimeout(()=>{if(live){setTables([]);setSelected(null);setDrafts([]);setAttempt(n=>n+1)}},Math.max(0,Math.min(...list.map(s=>s.at+offlineLifetime))-Date.now()));
   }catch{if(live){setTables([]);setSelected(null);setDrafts([]);setWarning('Offline recovery unavailable. Reconnect to PKR.');}}
  }
  const sub=AppState.addEventListener('change',state=>{if(state!=='active'){live=false;setTables([]);setSelected(null);setDrafts([])}else setAttempt(n=>n+1)});
  if((AppState.currentState??'active')==='active')void load();
  return()=>{live=false;sub.remove();clearTimeout(expiry)};
 },[attempt,roomId,memberId]);
 const data=tables.find(t=>t.game.id===tableId),g=data?.game;
 let projected:ReturnType<typeof localCashProjection>|undefined;
 try{if(g)projected=localCashProjection(g,drafts)}catch{/* no invented totals */}
 function selectTable(id:string){setTableId(id);setSelected(null);setDrafts([]);setCount('');setTotal('');setCash('');}
 function field(label:string,value:string,onChangeText:(s:string)=>void){
  return <View><Text style={{color:palette.muted}}>{label}</Text><TextInput accessibilityLabel={label} keyboardType="decimal-pad" value={value} onChangeText={onChangeText} style={{minHeight:48,padding:10,color:palette.ink,backgroundColor:palette.field}}/></View>
 }
 return <><Panel title="Offline tables" kicker="DEVICE ONLY">
  <Action label="Reconnect to PKR" onPress={retry}/>
  {!!warning&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{warning}</Text>}
  {!tables.length&&<Text style={{color:palette.muted}}>No prepared tables for this sign-in. Open a verified host cash game while connected to prepare recovery.</Text>}
  {!!tables.length&&<Text style={{color:palette.muted}}>{tables.length} prepared table(s) · Up to {offlineCapacity} new tables · 12-hour recovery</Text>}
  {tables.map((t,i)=><Action key={t.game.id} label={'Table '+(i+1)+' · '+savedDate(t.game.scheduled_at)} secondary={tableId!==t.game.id} onPress={()=>selectTable(t.game.id)}/>)}
  {data&&g&&<>
   <Text style={{color:palette.ink}}>Last checked {new Date(data.at).toLocaleTimeString('en-AU')} · Seat references only. No changes are sent offline.</Text>
   {projected&&<View style={{gap:4}}><Text style={{color:palette.ink,fontWeight:'800'}}>Device-only cash summary</Text>
    <Text style={{color:palette.ink}}>Recorded in {currency(projected.recordedIn)} · Out {currency(projected.recordedOut)}</Text>
    <Text style={{color:palette.ink}}>Difference {currency(projected.difference,true)} · {projected.missingOut} cash-outs missing</Text>
    <Text style={{color:palette.muted}}>{projected.pending} pending drafts · {projected.conflicts} drafts need review. Not confirmed club totals.</Text>
   </View>}
   <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{g.players.map(p=><Action key={p.user_id} label={p.display_name} secondary={selected!==p} onPress={()=>{
    const d=drafts.find(r=>r.user===p.user_id);
    setSelected(p);setCount(String(d?.after[0]??p.buy_ins));setTotal(((d?.after[1]??p.buy_in_total??0)/100).toFixed(2));
    const out=d?d.after[2]:p.cashout;setCash(out===null?'':(out/100).toFixed(2));
   }}/>)}</View>
   {selected&&<>{field('Buy-in count',count,setCount)}{field('Total buy-ins ($)',total,setTotal)}{field('Cash-out ($)',cash,setCash)}</>}
   <DraftTray key={data.owner+':'+g.id} game={g} owner={data.owner} selected={selected} count={count} total={total} cash={cash} restore={(d,p)=>{setSelected(p);setCount(String(d.after[0]));setTotal((d.after[1]/100).toFixed(2));setCash(d.after[2]===null?'':(d.after[2]/100).toFixed(2));}} blocked={()=>{}} onDrafts={setDrafts} disabled={false} localOnly/>
   <Action label="Forget prepared table" secondary onPress={()=>Alert.alert('Forget this recovery snapshot?','Local drafts remain available for online review in the original game.',[{text:'Cancel'},{text:'Forget',style:'destructive',onPress:()=>void forgetOfflineGame(g.id).then(()=>setAttempt(n=>n+1)).catch(()=>setWarning('Could not forget this table.'))}])}/>
  </>}
 </Panel><OfflineClock roomId={roomId} memberId={memberId} connected={false}/><OfflineHand roomId={roomId} memberId={memberId} connected={false}/></>
}
