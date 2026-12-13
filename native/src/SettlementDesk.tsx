import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Alert} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {currency,paymentStatus,type PaymentState} from './records';
import {verifyLive,type LiveDetail} from './host-records';
import {broadcast,reminders,getSettlementControl,getLiveGame,reopenCash,type SettlementControl} from './api';

type Obligation={id:string;game_id:string;from_name:string;to_name:string;amount:number;status:PaymentState;paid_at:number|null};
export function SettlementDesk({game,host,changed,disabled}:{game:LiveDetail;host:boolean;changed:()=>void;disabled:boolean}){
 const {palette}=useTheme();

 const [control,setControl]=useState<SettlementControl>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const alive=useRef(true),lock=useRef(false);
 const rows=game.transfers as Obligation[]|undefined;
 const valid=Array.isArray(rows)&&rows.every(r=>r&&r.id&&r.game_id===game.id&&typeof r.from_name==='string'&&typeof r.to_name==='string'&&Number.isSafeInteger(r.amount)&&r.amount>0&&['owed','payer_claimed','paid','legacy','not_received'].includes(r.status));
 async function check(){
  const data=await getSettlementControl(game.id);
  if(data.game_id!==game.id||data.can_manage!==true||typeof data.enabled!=='boolean'||typeof data.reminders_enabled!=='boolean'||!Number.isSafeInteger(data.outstanding_count))throw Error('Refresh payment permissions.');
  return data;
 }
 async function run(kind:'load'|'broadcast'|'toggle'|'reopen'){
  if(lock.current||!alive.current)return;
  lock.current=true;setBusy(true);setMessage('');
  try{
   const before=await check();
   if(!alive.current)return;
   if(kind==='load'){setControl(before);return}
   if(!control||before.enabled!==control.enabled||before.reminders_enabled!==control.reminders_enabled||before.outstanding_count!==control.outstanding_count)throw Error('Payment settings changed. Review again.');
   const latest=verifyLive(await getLiveGame(game.id),game.event_id,game.id);
   if(!alive.current)return;
   if(!valid||latest.status!=='settled'||latest.results_token!==game.results_token||latest.historical_import||JSON.stringify(latest.transfers)!==JSON.stringify(rows))throw Error('The saved settlement changed. Review it again.');
   if(kind==='reopen'){
    if(!host||before.enabled||!game.results_token||game.format!=='cash'||!rows.every(r=>r.status==='owed'&&r.paid_at===null))throw Error('Only the host can reopen unpaid cash results before collection.');
    const result=await reopenCash(game.id,game.results_token);
    const fresh=verifyLive(await getLiveGame(game.id),game.event_id,game.id);
    if(!result.ok||result.game_id!==game.id||fresh.status!=='active'||fresh.results_token!==null||fresh.transfers?.length||fresh.players.some(p=>p.net!==null||p.settled_at!==null))throw Error('Could not verify the reopened game. Refresh before retrying.');
    if(alive.current)changed();
    return;
   }
   let notice='';
   if(kind==='broadcast'){
    const result=await broadcast(game.id,before.reminders_enabled);
    if(!result.ok)throw Error('Notification request not confirmed.');
    notice=result.push_accepted+' push requests accepted. '+result.recipients_without_accepted_push+' recipient entries had no accepted push. Delivery is unverified.';
   }else{
    const result=await reminders(game.id,!before.reminders_enabled);
    if(!result.ok)throw Error('Reminder change unconfirmed.');
    notice='Daily reminders '+(result.reminders_enabled?'enabled.':'paused.');
   }
   const saved=await check();
   if(!saved.enabled||saved.reminders_enabled!==(kind==='toggle'?!before.reminders_enabled:before.reminders_enabled))throw Error('Review the latest notification settings.');
   if(alive.current){setControl(saved);setMessage(notice)}
  }catch(e){if(alive.current){setControl(undefined);setMessage(e instanceof Error?e.message:'Payment review unavailable.')}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;void run('load');return()=>{alive.current=false}},[]);
 const off=busy||disabled;
 const canReopen=host&&valid&&game.format==='cash'&&game.results_token&&!control?.enabled&&rows.every(r=>r.status==='owed'&&r.paid_at===null);
 return <Panel title="Settlement desk" kicker="SAVED RESULTS">
  {valid?rows.map(r=><View key={r.id} style={{gap:4}}>
   <Text style={{fontWeight:'700',color:palette.ink}}>{r.from_name} → {r.to_name} · {currency(r.amount)}</Text>
   <Text style={{color:palette.muted}}>{paymentStatus(r.status)}</Text>
  </View>):<Text style={{color:palette.negative}}>Check the saved transfers before continuing.</Text>}
  {!!message&&<Text accessibilityRole="alert" style={{color:palette.ink}}>{message}</Text>}
  {control&&valid&&<>
   <Text style={{color:palette.muted}}>{control.outstanding_count} outstanding · Collection {control.enabled?'open':'not started'}</Text>
   {control.outstanding_count>0&&<Action label={control.enabled?'Resend settlement notices':'Start collection and notify players'} disabled={off} onPress={()=>Alert.alert('Notify players?', 'PKR will send individual payment details to the players involved. No funds move.',[{text:'Cancel'},{text:'Send notices',onPress:()=>void run('broadcast')}])}/>}
   {control.enabled&&<Action label={control.reminders_enabled?'Pause daily reminders':'Enable daily reminders'} secondary disabled={off} onPress={()=>Alert.alert('Change daily reminders?','This changes future payment notifications for the game.',[{text:'Cancel'},{text:'Confirm',onPress:()=>void run('toggle')}])}/>}
   {canReopen?<Action label="Reopen cash results for correction" secondary disabled={off} onPress={()=>Alert.alert('Reopen these results?','The old results link and unpaid obligations will be withdrawn. Recorded buy-ins and cash-outs stay available for review. Finalise again after correcting them.',[{text:'Cancel'},{text:'Reopen',style:'destructive',onPress:()=>void run('reopen')}])}/>:<Text style={{color:palette.muted}}>Only the host can reopen a cash game before collection and before any payments are reported.</Text>}
  </>}
  <Action label="Refresh payment controls" disabled={off} secondary onPress={()=>void run('load')}/>
 </Panel>
}
