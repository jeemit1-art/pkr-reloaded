import {assertIndependentWritable,withOfflineRecordLock,subscribeOfflineRecords} from './offline-session-store';
import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Alert} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {Action,Panel} from './NativeWorkspace';
import {nativeRsvpKey,getLiveGame,syncCashSeat} from './api';
import {currency} from './records';
import {verifyLive,buyinBody,cashoutBody,type LiveDetail,type LivePlayer} from './host-records';
import {draftState,makeDraft,readDraft,reviseDraft,offlineSyncBody,type SeatDraft} from './cash-drafts';

export function DraftTray({game,owner,selected,count,total,cash,restore,blocked,disabled,localOnly=false,connected=true,onSynced,onDrafts}:{localOnly?:boolean;connected?:boolean;onSynced?:()=>void;onDrafts?:(drafts:SeatDraft[])=>void;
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
  try{await withOfflineRecordLock(game.id,task)}catch(e){if(live.current)setNote(e instanceof Error?e.message:'Draft unavailable.')}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function load(){
  const saved=await Promise.all(Array.from({length:15},async(_,i)=>{
   const v=await SecureStore.getItemAsync(key(i+1));
   return v?readDraft(v,owner,game,i+1):null;
  }));
  if(!live.current)return;
  const drafts=saved.filter((d):d is SeatDraft=>!!d);
  setRows(drafts);onDrafts?.(drafts);blocked(!!drafts.length);
 }
 useEffect(()=>{live.current=true;blocked(true);void run(load);const unsubscribe=subscribeOfflineRecords(id=>{if(id===game.id)void run(load);});return()=>{live.current=false;unsubscribe();}},[]);
 async function store(clearCash=false){
  await assertIndependentWritable(game.id);
  if(!selected||!selected.seat_number)return;
  const saved=await SecureStore.getItemAsync(key(selected.seat_number));
  const previous=saved?readDraft(saved,owner,game,selected.seat_number):undefined;
  if(rows.some(r=>r.user===selected.user_id&&r.seat!==selected.seat_number))throw Error('Resolve the previous draft for this player first.');
  const b=buyinBody(selected,count,total);
  const out=clearCash?null:cash.trim()?cashoutBody(selected,cash).cashout:previous?previous.after[2]:selected.cashout;
  const d=reviseDraft(previous,makeDraft(owner,game,selected,[b.count,b.total,out]),game);
  blocked(true);
  await SecureStore.setItemAsync(key(d.seat),JSON.stringify(d),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  await load();setNote(previous?'Draft updated; original server revision retained.':'Draft saved on this device only.');
 }
 async function sync(d:SeatDraft){
  await assertIndependentWritable(game.id);
  const raw=await SecureStore.getItemAsync(key(d.seat));
  if(!raw||JSON.stringify(readDraft(raw,owner,game,d.seat))!==JSON.stringify(d))throw Error('The local draft changed. Reload and review it.');
  const fresh=verifyLive(await getLiveGame(game.id),game.event_id,game.id);
  if(!live.current)return;
  const body=offlineSyncBody(d,fresh);
  // A write is never automatically retried. Retain the draft on any error,
  // including a timeout or a subsequent change by another device.
  const result=await syncCashSeat(game.id,d.user,body);
  const checked=verifyLive(await getLiveGame(game.id),game.event_id,game.id);
  const player=checked.players.find(p=>p.user_id===d.user);
  if(!result.ok||result.revision!==body.expected_revision+1||!player||player.revision!==result.revision||
     draftState(d,checked)!=='matched')throw Error('The saved change could not be confirmed. Refresh and compare the draft before taking further action.');
  const current=await SecureStore.getItemAsync(key(d.seat));
  if(current!==raw)throw Error('The local draft changed during synchronisation. Review it again.');
  await SecureStore.deleteItemAsync(key(d.seat));
  await load();if(live.current){setNote('Both amounts confirmed by PKR.');onSynced?.();}
 }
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
  <Text style={{color:palette.muted}}>Drafts survive app restarts. While paired, use the shared cash panel in the hand journal; independent edits are locked. Reopen a draft to update the amounts without replacing its original server revision. Reconnect and review before synchronising. Drafts do not change club totals.</Text>
  {!!selected&&game.status==='active'&&<><Action label={(rows.some(r=>r.user===selected.user_id&&r.seat===selected.seat_number)?'Update':'Save')+' seat '+selected.seat_number+' draft offline'} disabled={off||!selected.seat_number} onPress={()=>void run(()=>store())}/><Action label="Clear cash-out in local draft" secondary disabled={off||!selected.seat_number} onPress={()=>Alert.alert('Clear draft cash-out?','This only changes the local draft.',[{text:'Cancel'},{text:'Clear',onPress:()=>void run(()=>store(true))}])}/></>}
  {rows.map(d=>{
   const status=draftState(d,game),current=game.players.find(p=>p.user_id===d.user);
   return <View key={d.seat} style={{gap:6}}>
    <Text style={{fontWeight:'800',color:palette.ink}}>Seat {d.seat} · {status==='matched'?'Amounts match':status==='conflict'?'Check changes':status==='partial'?'Partly recorded':'Awaiting review'}</Text>
    <Text style={{color:palette.ink}}>Draft · {d.after[0]} buy-ins · {currency(d.after[1])} · Out {currency(d.after[2])}</Text>
    {!localOnly&&current&&<Text style={{color:palette.muted}}>Last checked · {current.buy_ins} buy-ins · {currency(current.buy_in_total)} · Out {currency(current.cashout)}</Text>}
    {(localOnly||!connected)&&status==='ready'&&current&&<Action label="Reopen saved draft" disabled={off} onPress={()=>restore(d,current)}/>}
    {!localOnly&&connected&&(status==='ready'||status==='partial')&&<Action label="Check server and restore fields" disabled={off} onPress={()=>void run(()=>review(d))}/>}
    {!localOnly&&connected&&status==='ready'&&d.revision!==undefined&&<Action label="Review and synchronise both amounts" disabled={off} onPress={()=>Alert.alert('Synchronise seat '+d.seat+'?', 'Original: '+d.before[0]+' buy-ins / '+currency(d.before[1])+' / Out '+currency(d.before[2])+'\nDraft: '+d.after[0]+' buy-ins / '+currency(d.after[1])+' / Out '+currency(d.after[2])+'. The server must still match the original revision. No payment is made.',[{text:'Cancel'},{text:'Synchronise',onPress:()=>void run(()=>sync(d))}])}/>}
    <Action label="Discard local draft" secondary disabled={off} onPress={()=>Alert.alert('Discard seat '+d.seat+' draft?','Saved club records stay unchanged.',[{text:'Cancel'},{text:'Discard',style:'destructive',onPress:()=>void run(async()=>{await assertIndependentWritable(game.id);await SecureStore.deleteItemAsync(key(d.seat));await load()})}])}/>
   </View>
  })}
  {!!note&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{note}</Text>}
  <Action secondary label="Reload device drafts" disabled={off} onPress={()=>void run(load)}/>
 </Panel>
}
