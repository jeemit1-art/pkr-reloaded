import {clockRecoveryCache as cache,assertIndependentWritable,withOfflineRecordLock,subscribeOfflineRecords} from './offline-session-store';

import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Text,View} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {useTheme} from './theme';
import {getOfflineScope,getMe,getRoomDetail,getLiveGame,getTournament,reconcileOfflineClock,nativeEnvironment} from './api';
import {verifyLive} from './host-records';
import {offlineCache,offlineLifetime} from './offline-cache';
import {prepareClock,readClock,projectClock,changeLocalClock,clockReconcileBody,sameClockBaseline,type OfflineClockRecord} from './offline-clock';

export async function forgetOfflineClock(gameId:string){await withOfflineRecordLock(gameId,async()=>{await assertIndependentWritable(gameId);const scope=await getOfflineScope();if(scope)await cache.forget(scope,gameId);});}
export const clearOfflineClocks=()=>cache.clear();
const stamp=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
export function OfflineClock({gameId,roomId,memberId,connected,onChanged}:{gameId?:string;roomId?:string;memberId?:string;connected:boolean;onChanged?:()=>void}){
 const {palette}=useTheme(),[records,setRecords]=useState<OfflineClockRecord[]>([]),[selected,setSelected]=useState(''),[tick,setTick]=useState(Date.now()),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
 const active=useRef(true),lock=useRef(false),scopeRef=useRef('');
 useEffect(()=>{
  let live=true;
  active.current=true;
  const load=async()=>{
   try{
    const scope=await getOfflineScope();if(!scope){if(live)setRecords([]);return}
    const result=await cache.list(scope),rows:OfflineClockRecord[]=[];
    for(const row of result.rows){try{const r=readClock(row.raw,scope);if((!gameId||r.id===gameId)&&(!roomId||r.room===roomId)&&(!memberId||r.owner===memberId))rows.push(r)}catch{}}
    if(!live||await getOfflineScope()!==scope||!live)return;
    scopeRef.current=scope;setRecords(rows);setSelected(old=>rows.some(r=>r.id===old)?old:rows[0]?.id||'');
    if(result.damaged)setNote('Some clock records could not be opened. Reconnect before using them.');
   }catch{if(live){setRecords([]);setNote('Local clock recovery unavailable.');}}
  };
  const sub=AppState.addEventListener('change',state=>{if(state==='active')setAttempt(n=>n+1);else{live=false;active.current=false;scopeRef.current='';setRecords([]);}});
  if((AppState.currentState??'active')==='active')void load();
  const unsubscribe=subscribeOfflineRecords(id=>{if(!gameId||gameId===id)setAttempt(n=>n+1);});
  return()=>{live=false;active.current=false;scopeRef.current='';sub.remove();unsubscribe();};
 },[gameId,roomId,memberId,attempt]);
 useEffect(()=>{if(!records.length)return;const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer)},[records.length]);
 async function run(work:()=>Promise<void>){
  if(lock.current||!active.current)return;
  lock.current=true;setBusy(true);setNote('');
  try{await withOfflineRecordLock(gameId??selected,work)}catch(e){if(active.current)setNote(e instanceof Error?e.message:'Clock change not confirmed.')}
  finally{lock.current=false;if(active.current)setBusy(false);}
 }
 async function verified(game:string,room:string,owner:string){
  const [person,club,g,t]=await Promise.all([getMe(),getRoomDetail(room),getLiveGame(game),getTournament(game)]);
  if(person.id!==owner||club.id!==room||!club.members.some(m=>m.id===owner&&(m.role==='host'||m.role==='cohost')))throw Error('Verified host access is required.');
  return {g:verifyLive(g,room,game),t};
 }
 async function prepare(){
  if(!connected||!gameId||!roomId||!memberId)return;
  await assertIndependentWritable(gameId);
  const {g,t}=await verified(gameId,roomId,memberId);
  const scope=await getOfflineScope(true);
  if(!scope||(await getMe()).id!==memberId||await getOfflineScope()!==scope||!active.current)throw Error('Sign-in changed.');
  const r=prepareClock(g,t,memberId,scope);
  await cache.save(scope,r.id,r.at,JSON.stringify(r));
  if(active.current){setNote('Local tournament clock prepared for 12 hours.');setAttempt(n=>n+1);}
 }
 const r=records.find(x=>x.id===selected);
 let p:ReturnType<typeof projectClock>|undefined;
 try{if(r)p=projectClock(r,tick)}catch{/* expired or changed device time */}
 async function change(record:OfflineClockRecord,op:'pause'|'resume'|'next'){
  await assertIndependentWritable(record.id);
  const scope=await getOfflineScope();
  if(!scope||scope!==record.session||scopeRef.current!==scope||!active.current)throw Error('Sign-in changed.');
  const next=changeLocalClock(record,op);
  await cache.save(scope,next.id,next.at,JSON.stringify(next));
  if(active.current){setRecords(old=>old.map(x=>x.id===next.id?next:x));setTick(Date.now());}
 }
 async function sync(record:OfflineClockRecord){
  if(!connected)throw Error('Reconnect before reviewing the server clock.');
  await assertIndependentWritable(record.id);
  const {g,t}=await verified(record.id,record.room,record.owner);
  if(!sameClockBaseline(record,g,t))throw Error('Another device changed the clock, blind structure, roster or tournament entries. Keep the local record for manual review.');
  const body=clockReconcileBody(record);
  if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
  // No automatic replay. The server records a paused, explicitly reviewed
  // clock. A fresh read is required before removing the local record.
  const result=await reconcileOfflineClock(record.id,body);
  const check=await verified(record.id,record.room,record.owner);
  const s=check.t.state;
  if(!result.ok||result.current_level!==body.desired[0]||result.paused_elapsed!==body.desired[1]||
     s?.status!=='paused'||s.current_level!==result.current_level||s.paused_elapsed!==result.paused_elapsed||s.level_started_at!==result.level_started_at)
   throw Error('The server clock could not be confirmed. Retain this record and check the saved clock.');
  await cache.forget(record.session,record.id);
  if(active.current){setNote('Reviewed clock confirmed on PKR. Resume it from the normal game tools.');setAttempt(n=>n+1);onChanged?.();}
 }
 if(!gameId&&!records.length&&!note)return null;
 return <Panel title="Offline tournament clock" kicker="DEVICE ONLY">
  <Text style={{color:palette.muted}}>The prepared clock continues on this device through an outage or restart. While paired, use the shared clock panel in the hand journal; independent edits are locked. Its stage is not the club's confirmed stage until reviewed online.</Text>
  {connected&&!!gameId&&<Action label={r?'Refresh recovery from server':'Prepare tournament clock'} secondary disabled={busy} onPress={()=>Alert.alert('Prepare from the saved clock?',r?'This replaces your local clock for this tournament. Review any differences first.':'Keep a local copy of the running or paused clock for up to 12 hours.',[{text:'Cancel'},{text:'Prepare',onPress:()=>void run(prepare)}])}/>}
  {records.length>1&&records.map((item,i)=><Action key={item.id} label={'Tournament '+(i+1)+' · '+new Date(item.at).toLocaleTimeString('en-AU')} secondary={selected!==item.id} disabled={busy} onPress={()=>setSelected(item.id)}/>)}
  {r&&p&&<View style={{gap:8}}>
   <View testID="v5-native-tournament-clock" style={{gap:5,paddingVertical:6}}>
    <Text style={{fontSize:10,fontWeight:'700',letterSpacing:1.1,color:palette.muted}}>{r.levels[p.level-1][5]?'BREAK':'LEVEL '+p.level} · DEVICE ONLY</Text>
    <Text style={{color:palette.ink,fontWeight:'700',fontSize:40,lineHeight:45,letterSpacing:-1.5,fontVariant:['tabular-nums']}}>{stamp(p.remaining)}</Text>
    <Text style={{color:palette.muted,fontSize:12}}>{r.levels[p.level-1][5]?'Break':'Blinds '+r.levels[p.level-1][1]+' / '+r.levels[p.level-1][2]+' · Ante '+r.levels[p.level-1][3]} · {p.finished?'End of structure':p.status}</Text>
   </View>
   <Text style={{color:palette.muted}}>Original saved stage {r.base[1]} · {r.base[0]} · Recovery expires {new Date(r.at+offlineLifetime).toLocaleTimeString('en-AU')}</Text>
   <Action label={p.status==='running'?'Pause local clock':'Resume local clock'} disabled={busy||(p.finished&&p.status==='paused')} onPress={()=>void run(()=>change(r,p.status==='running'?'pause':'resume'))}/>
   <Action label="Next local blind stage" secondary disabled={busy||p.level===r.levels.length} onPress={()=>void run(()=>change(r,'next'))}/>
   {connected&&<Action label="Review and synchronise paused clock" disabled={busy||p.status!=='paused'} onPress={()=>Alert.alert('Record reviewed paused clock?', 'Stage '+p.level+' · '+stamp(p.elapsed)+' elapsed. PKR will accept this only if the original server clock, entries and seats still match. Resume online after synchronisation.',[{text:'Cancel'},{text:'Synchronise',onPress:()=>void run(()=>sync(r))}])}/>}
  </View>}
  {r&&!p&&<Text style={{color:palette.muted}}>Local recovery expired or device time changed. Reconnect to prepare again.</Text>}
  {r&&<Action label="Forget local clock" secondary disabled={busy} onPress={()=>Alert.alert('Discard device clock?','The saved server clock is unchanged.',[{text:'Cancel'},{text:'Discard',style:'destructive',onPress:()=>void run(async()=>{await assertIndependentWritable(r.id);await cache.forget(r.session,r.id);if(active.current)setAttempt(n=>n+1)})}])}/>}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
 </Panel>
}
