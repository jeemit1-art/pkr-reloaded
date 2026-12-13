
import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Text,TextInput,View} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {useTheme} from './theme';
import {Action,Panel} from './NativeWorkspace';
import {getOfflineScope,getMe,getRoomDetail,getLiveGame,getHands,syncObservedAction,syncObservedBoard,nativeEnvironment} from './api';
import {verifyLive,parseCount} from './host-records';
import {parseBoard} from './game-tools-logic';
import {offlineCache,offlineLifetime} from './offline-cache';
import {actionFingerprint,handRoster,prepareHand,readHandJournal,pendingHand,addObservation,setObservedBoard,observedPot,handPrefix,observedContext,observedStreets,observedActions,type HandJournal,type Observation} from './offline-hand';

const storage={get:(k:string)=>SecureStore.getItemAsync(k),set:(k:string,v:string)=>SecureStore.setItemAsync(k,v,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:(k:string)=>SecureStore.deleteItemAsync(k)};
// Pending observations must not be evicted merely because the offline lease
// expired. They remain available for authenticated online reconciliation.
const cache=offlineCache(storage,'pkr_hands_'+nativeEnvironment,true);
export const clearOfflineHands=()=>cache.clear();
const digest=(s:string)=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,s);
export function OfflineHand({gameId,roomId,memberId,connected,disabled=false,onBlocked,onChanged}:{gameId?:string;roomId?:string;memberId?:string;connected:boolean;disabled?:boolean;onBlocked?:(v:boolean)=>void;onChanged?:()=>void}){
 const {palette}=useTheme(),[records,setRecords]=useState<HandJournal[]>([]),[selected,setSelected]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0),[tick,setTick]=useState(Date.now());
 const [seat,setSeat]=useState<number|null>(null),[street,setStreet]=useState<Observation['street']>('pre'),[action,setAction]=useState<Observation['action']>('check'),[chips,setChips]=useState('0'),[board,setBoard]=useState('');
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{
  let live=true;active.current=true;onBlocked?.(true);
  async function load(){
   try{
    const scope=await getOfflineScope();
    if(!scope){if(live){setRecords([]);onBlocked?.(false)}return}
    const result=await cache.list(scope,Date.now(),connected),rows:HandJournal[]=[];let damaged=result.damaged;
    for(const row of result.rows){try{const r=readHandJournal(row.raw,scope,Date.now(),connected);if((!gameId||r.id===gameId)&&(!roomId||r.room===roomId)&&(!memberId||r.owner===memberId))rows.push(r)}catch{damaged++}}
    if(!live||await getOfflineScope()!==scope||!live)return;
    setRecords(rows);setSelected(old=>rows.some(r=>r.id===old)?old:rows[0]?.id||'');setTick(Date.now());
    onBlocked?.(damaged>0||rows.some(pendingHand));
    if(damaged)setNote('Some local hand records could not be opened. Review them before finalising.');
   }catch{if(live){setRecords([]);onBlocked?.(true);setNote('Local hand recovery unavailable. Reconnect before closing the game.');}}
  }
  const sub=AppState.addEventListener('change',state=>{if(state==='active')setAttempt(n=>n+1);else{live=false;active.current=false;setRecords([]);setSeat(null);onBlocked?.(true);}});
  if((AppState.currentState??'active')==='active')void load();
  return()=>{live=false;active.current=false;sub.remove()};
 },[gameId,roomId,memberId,connected,attempt]);
 useEffect(()=>{if(!records.length)return;const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer)},[records.length]);
 const r=records.find(x=>x.id===selected),expired=!!r&&(tick<r.at||tick-r.at>=offlineLifetime);
 useEffect(()=>{setSeat(null);setStreet(r?.actions[r.actions.length-1]?.street??r?.base.street??'pre');setAction('check');setChips('0');setBoard(r?.board.join(' ')||'');},[selected,r?.hand]);
 async function run(work:()=>Promise<void>){if(lock.current||!active.current||disabled)return;lock.current=true;setBusy(true);setNote('');try{await work()}catch(e){if(active.current)setNote(e instanceof Error?e.message:'Hand record not confirmed.')}finally{lock.current=false;if(active.current)setBusy(false)}}
 async function verified(game:string,room:string,owner:string){
  const [person,club,g,hs]=await Promise.all([getMe(),getRoomDetail(room),getLiveGame(game),getHands(game)]);
  if(person.id!==owner||club.id!==room||!club.members.some(m=>m.id===owner&&(m.role==='host'||m.role==='cohost')))throw Error('Verified host access is required.');
  verifyLive(g,room,game);
  const open=hs.filter(h=>!h.voided&&!h.result&&h.game_id===game);
  if(g.status!=='active'||g.historical_import||open.length!==1)throw Error('Open the verified unfinished hand in the saved game first.');
  return {g,h:open[0]};
 }
 async function prepare(){
  if(!connected||!gameId||!roomId||!memberId)return;
  if(r&&pendingHand(r))throw Error('Resolve the existing observed hand before replacing its recovery record.');
  const {g,h}=await verified(gameId,roomId,memberId),scope=await getOfflineScope(true);
  if(!scope||(await getMe()).id!==memberId||await getOfflineScope()!==scope||!active.current)throw Error('Sign-in changed.');
  const next=prepareHand(g,h,memberId,scope,await digest(actionFingerprint(h.actions)),await digest(JSON.stringify(handRoster(g))));
  await cache.save(scope,next.id,next.at,JSON.stringify(next));
  if(active.current){setNote('Unfinished hand prepared for offline observation.');setAttempt(n=>n+1);}
 }
 async function persist(record:HandJournal,next:HandJournal){
  if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
  const old=(await cache.list(record.session,Date.now(),true)).rows.find(x=>x.id===record.id);
  if(!old||JSON.stringify(readHandJournal(old.raw,record.session,Date.now(),true))!==JSON.stringify(record))throw Error('Local hand changed. Reload before editing.');
  await cache.save(record.session,next.id,next.at,JSON.stringify(next));
  if(active.current){setRecords(rows=>rows.map(x=>x.id===next.id?next:x));onBlocked?.(pendingHand(next));}
 }
 async function add(record:HandJournal){
  const player=record.roster.find(p=>p[1]===seat);if(!player)throw Error('Select a recorded seat.');
  const a:Observation={id:'native-observed-'+Crypto.randomUUID(),user:player[0],seat:player[1],street,action,chips:['fold','check'].includes(action)?0:parseCount(chips,1,1000000000)};
  await persist(record,addObservation(record,a));setChips('0');setNote('Observed action saved on this device. Server rules and stack audit will run on review.');
 }
 async function review(record:HandJournal){
  if(!connected)throw Error('Reconnect before synchronising hand observations.');
  const checked=async()=>{
   const {g,h}=await verified(record.id,record.room,record.owner);
   const state=handPrefix(record,g,h,await digest(actionFingerprint(h.actions.slice(0,record.base.count))),await digest(JSON.stringify(handRoster(g))));
   return {g,h,state};
  };
  let current=await checked();
  // One explicitly reviewed batch. Every individual append uses a unique
  // durable ID and fresh server preconditions. Stop on the first uncertainty;
  // a later explicit review can recognise its already-confirmed prefix.
  while(current.state.count<record.actions.length){
   if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
   const d=record.actions[current.state.count],p=current.g.players.find(p=>p.user_id===d.user);
   if(!p||p.seat_number!==d.seat)throw Error('Recorded seat changed.');
   const count=current.state.count;
   const result=await syncObservedAction(record.id,record.hand,{client_action_id:d.id,user_id:d.user,display_name:p.display_name,street:d.street,action:d.action,chips:d.chips,...observedContext(current.g,current.h)});
   if(!result.ok)throw Error('Observed action not confirmed.');
   current=await checked();
   if(current.state.count!==count+1)throw Error('Saved action sequence changed. Review before continuing.');
  }
  if(!current.state.boardMatched){
   if(!active.current||await getOfflineScope()!==record.session)throw Error('Sign-in changed.');
   const result=await syncObservedBoard(record.id,record.hand,{board:record.board,...observedContext(current.g,current.h)});
   if(!result.ok)throw Error('Board change not confirmed.');
   current=await checked();
  }
  if(!current.state.done)throw Error('The observed hand could not be confirmed. Retain the local record.');
  const saved=(await cache.list(record.session,Date.now(),true)).rows.find(x=>x.id===record.id);
  if(!saved||JSON.stringify(readHandJournal(saved.raw,record.session,Date.now(),true))!==JSON.stringify(record))throw Error('Local hand changed during review.');
  await cache.forget(record.session,record.id);
  if(active.current){onBlocked?.(false);setNote('Observed actions and board confirmed by PKR. Review chip stacks and winners in the normal hand tools.');setAttempt(n=>n+1);onChanged?.();}
 }
 const field=(label:string,value:string,onChangeText:(s:string)=>void)=><View style={{gap:4}}><Text style={{color:palette.muted}}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} autoCapitalize="none" style={{minHeight:48,padding:10,color:palette.ink,backgroundColor:palette.field}}/></View>;
 const off=busy||disabled;
 if(!gameId&&!records.length&&!note)return null;
 return <Panel title="Offline hand observations" kicker="DEVICE ONLY">
  <Text style={{color:palette.muted}}>Record observed physical play for an already-started hand. Local actions and board cards are not verified chip stacks or results. PKR checks the saved betting history on reconnect.</Text>
  {connected&&gameId&&<Action label={r?'Refresh hand recovery':'Prepare unfinished hand'} secondary disabled={off||!!r&&pendingHand(r)} onPress={()=>void run(prepare)}/>}
  {records.length>1&&records.map((item,i)=><Action key={item.id} label={'Table '+(i+1)+' · Hand '+item.number} secondary={selected!==item.id} disabled={off} onPress={()=>setSelected(item.id)}/>)}
  {r&&<>
   <Text style={{color:palette.ink,fontWeight:'800'}}>Hand {r.number} · {r.mode} · {observedPot(r)} locally recorded pot chips</Text>
   <Text style={{color:palette.muted}}>{r.actions.length} observed actions awaiting review. {expired?'Recovery lease expired; online review only.':'12-hour offline recovery.'}</Text>
   {!!r.board.length&&<Text style={{color:palette.ink,fontSize:20}}>{r.board.join(' ')}</Text>}
   {!expired&&<>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{r.roster.map(p=><Action key={p[0]} label={'Seat '+p[1]} secondary={seat!==p[1]} disabled={off} onPress={()=>setSeat(p[1])}/>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{observedStreets.map(s=><Action key={s} label={s} secondary={s!==street} disabled={off} onPress={()=>setStreet(s)}/>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{observedActions.map(a=><Action key={a} label={a} secondary={a!==action} disabled={off} onPress={()=>setAction(a)}/>)}</View>
    {field('Observed chips',chips,setChips)}
    <Action label="Save observed action locally" disabled={off||seat===null||r.actions.length>=200} onPress={()=>void run(()=>add(r))}/>
    {field('Observed board cards (A♠ K♥ T♦)',board,setBoard)}
    <Action label="Save observed board locally" secondary disabled={off} onPress={()=>void run(async()=>{await persist(r,setObservedBoard(r,parseBoard(board)));setNote('Observed board saved locally.');})}/>
   </>}
   {r.actions.slice(-20).map(a=><Text key={a.id} style={{color:palette.ink}}>Seat {a.seat} · {a.street} · {a.action} · {a.chips}</Text>)}
   {connected&&pendingHand(r)&&<Action label="Review and synchronise observations" disabled={off} onPress={()=>Alert.alert('Review hand '+r.number+'?',r.actions.length+' recorded actions and the observed board. PKR will stop if another device changed the original hand, or a recorded action fails validation. No results are declared.',[{text:'Cancel'},{text:'Synchronise',onPress:()=>void run(()=>review(r))}])}/>}
   <Action label="Discard local hand journal" secondary disabled={off} onPress={()=>Alert.alert('Discard local observations?','This permanently removes this device-only journal. Already saved server records remain unchanged.',[{text:'Cancel'},{text:'Discard',style:'destructive',onPress:()=>void run(async()=>{await cache.forget(r.session,r.id);if(active.current){onBlocked?.(false);setAttempt(n=>n+1)}})}])}/>
  </>}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
 </Panel>
}
