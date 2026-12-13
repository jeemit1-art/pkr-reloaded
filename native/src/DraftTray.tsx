import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Alert} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {Action,Panel} from './NativeWorkspace';
import {nativeRsvpKey,getLiveGame} from './api';
import {currency} from './records';
import {verifyLive,buyinBody,cashoutBody,type LiveDetail,type LivePlayer} from './host-records';
import {draftState,makeDraft,readDraft,type SeatDraft} from './cash-drafts';

export function DraftTray({game,owner,selected,count,total,cash,restore,blocked,disabled,localOnly=false}:{localOnly?:boolean;
 game:LiveDetail;owner:string;selected:LivePlayer|null;count:string;total:string;cash:string;
 restore:(d:SeatDraft,p:LivePlayer)=>void;blocked:(v:boolean)=>void;disabled:boolean
}){
 const {palette}=useTheme();

 const [rows,setRows]=useState<SeatDraft[]>([]),[note,setNote]=useState(''),[busy,setBusy]=useState(true);
 const live=useRef(true),lock=useRef(false);
 const key=(seat:number)=>'draft.'+nativeRsvpKey(game.id,owner)+'.'+seat;
 async function run(task:()=>Promise<void>){
  if(lock.current||!live.current)return;
  lock.current=true;setBusy(true);setNote('');
  try{await task()}catch(e){if(live.current)setNote(e instanceof Error?e.message:'Draft unavailable.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function load(){
  const saved=await Promise.all(Array.from({length:15},async(_,i)=>{
   const v=await SecureStore.getItemAsync(key(i+1));
   return v?readDraft(v,owner,game,i+1):null;
  }));
  if(!live.current)return;
  const drafts=saved.filter((d):d is SeatDraft=>!!d);
  setRows(drafts);blocked(!!drafts.length);
 }
 useEffect(()=>{live.current=true;blocked(true);void run(load);return()=>{live.current=false}},[]);
 async function store(){
  if(!selected)return;
  const b=buyinBody(selected,count,total);
  const out=cash.trim()?cashoutBody(selected,cash).cashout:selected.cashout;
  const d=makeDraft(owner,game,selected,[b.count,b.total,out]);
  if(activeConflict(d))throw Error('Resolve the previous draft for this player or seat first.');
  blocked(true);
  await SecureStore.setItemAsync(key(d.seat),JSON.stringify(d),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  await load();setNote('Draft saved on this device only.');
 }
 function activeConflict(d:SeatDraft){return rows.some(r=>r.seat===d.seat||r.user===d.user)}
 async function review(d:SeatDraft){
  const fresh=verifyLive(await getLiveGame(game.id),game.event_id,game.id);
  if(!live.current)return;
  const state=draftState(d,fresh);
  if(state==='conflict')throw Error('Seat, game or amounts changed. Compare the latest record and re-enter any remaining correction.');
  if(state==='matched'){setNote('Already recorded. You can discard the draft.');return}
  restore(d,fresh.players.find(p=>p.user_id===d.user)!);
  setNote('Review each amount in the player editor. Submit changes separately.');
 }
 const off=busy||disabled;
 if(!selected&&!rows.length&&!note)return null;
 return <Panel title="On-device drafts" kicker="CASH RECORDS">
  <Text style={{color:palette.muted}}>Drafts survive app restarts. Reconnect and review before submitting. They do not change club totals.</Text>
  {!!selected&&game.status==='active'&&<Action label={'Save seat '+selected.seat_number+' draft offline'} disabled={off||!selected.seat_number} onPress={()=>void run(store)}/>}
  {rows.map(d=>{
   const status=draftState(d,game),current=game.players.find(p=>p.user_id===d.user);
   return <View key={d.seat} style={{gap:6}}>
    <Text style={{fontWeight:'800',color:palette.ink}}>Seat {d.seat} · {status==='matched'?'Amounts match':status==='conflict'?'Check changes':status==='partial'?'Partly recorded':'Awaiting review'}</Text>
    <Text style={{color:palette.ink}}>Draft · {d.after[0]} buy-ins · {currency(d.after[1])} · Out {currency(d.after[2])}</Text>
    {!localOnly&&current&&<Text style={{color:palette.muted}}>Last checked · {current.buy_ins} buy-ins · {currency(current.buy_in_total)} · Out {currency(current.cashout)}</Text>}
    {!localOnly&&(status==='ready'||status==='partial')&&<Action label="Check server and restore fields" disabled={off} onPress={()=>void run(()=>review(d))}/>}
    <Action label="Discard local draft" secondary disabled={off} onPress={()=>Alert.alert('Discard seat '+d.seat+' draft?','Saved club records stay unchanged.',[{text:'Cancel'},{text:'Discard',style:'destructive',onPress:()=>void run(async()=>{await SecureStore.deleteItemAsync(key(d.seat));await load()})}])}/>
   </View>
  })}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
  <Action secondary label="Reload device drafts" disabled={off} onPress={()=>void run(load)}/>
 </Panel>
}
