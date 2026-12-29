import React,{useEffect,useRef,useState} from 'react';
import {Text,View,Share,StyleSheet} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import * as api from './api';
import {currency} from './records';
import {readSavedSetup,setupCutoffLabel,clockLabel,setupRunSheet,type SavedSetup} from './tournament-create';
type Props={roomId:string;gameId:string;memberId:string;seats:number;disabled:boolean;onPlayers:()=>void};
export function NativeSavedTournamentSetup({roomId,gameId,memberId,seats,disabled,onPlayers}:Props){
 const {s}=useThemeStyles(styles),[data,setData]=useState<SavedSetup|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false}},[]);
 async function read(){
  const access=async()=>{const [me,room,g]=await Promise.all([api.getMe(),api.getRoomDetail(roomId),api.getNativePreGame(gameId)]);if(me.id!==memberId||room.id!==roomId||!room.members.some(m=>m.id===memberId&&['host','cohost'].includes(m.role))||g.event_id!==roomId||g.id!==gameId||g.seats!==seats||!['scheduled','lobby'].includes(g.status)||g.historical_import||!['tournament','rebuy','freezeout'].includes(g.format||''))throw Error('The saved session or host permission changed.');return g};
  const before=await access(),saved=readSavedSetup(await api.getTournament(gameId),gameId,seats),after=await access();if(before.status!==after.status||before.scheduled_at!==after.scheduled_at)throw Error('The saved session changed. Refresh it.');return saved;
 }
 async function refresh(share=false){
  if(lock.current||disabled)return;
  lock.current=true;setBusy(true);setError('');setData(null);
  try{const result=await read();if(!alive.current)return;setData(result);if(share)await Share.share({message:setupRunSheet(result)})}catch(e){if(alive.current){setData(null);setError(e instanceof Error?e.message:'The saved tournament setup could not be verified.')}}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const num=(v:number)=>v.toLocaleString('en-AU');
 return <Panel title="Saved tournament setup" kicker="ACTUAL SAVED RECORDS"><Action label="Refresh setup" secondary disabled={disabled||busy} onPress={()=>void refresh()}/>{error?<Text accessibilityRole="alert" style={s.copy}>{error}</Text>:!data?<Text style={s.copy}>{busy?'Verifying saved tournament structure…':'Refresh setup when connected.'}</Text>:<><View style={s.record}><Text style={s.title}>{num(data.startingChips)} chip units / player</Text><Text style={s.copy}>Recorded entry: {currency(data.entryCents)} · {data.seats} seats</Text><Text style={s.copy}>Total starting chip units: {num(data.totalStartingChips)}</Text><Text style={s.copy}>Full clock: {clockLabel(data.totalSeconds)} · Playing: {clockLabel(data.playingSeconds)} · Breaks: {clockLabel(data.breakSeconds)}</Text><Text style={s.copy}>Late registration: {setupCutoffLabel(data.cutoff)}</Text><Text style={s.copy}>Rebuys: {data.rebuy?setupCutoffLabel(data.rebuyCutoff):'Disabled'}</Text><Text style={s.copy}>Add-on: {data.addon?num(data.addonChips)+' chips':'Disabled'}</Text></View><Text style={s.title}>Saved payout percentages</Text>{data.payouts.map(p=><Text key={p.place} style={s.copy}>Place {p.place} · {p.pct}%</Text>)}<Text style={s.copy}>Percentages only; actual recorded results determine settlement.</Text><Text style={s.title}>Saved blind and break schedule</Text>{data.timeline.map(({stage:l,endSeconds})=><View key={l.level_num} style={s.record}><Text style={s.title}>Stage {l.level_num} · {l.is_break?'Break':num(l.small_blind)+' / '+num(l.big_blind)}</Text><Text style={s.copy}>{l.is_break?'':('Ante '+num(l.ante)+' · ')}{clockLabel(l.duration_secs)} · elapsed {clockLabel(endSeconds)}</Text></View>)}<Text style={s.copy}>Planned clock, not an estimated finishing time. No settings or financial records are changed here.</Text><Action label="Continue to seating" disabled={disabled||busy} onPress={onPlayers}/><Action label="Share verified run sheet" secondary disabled={disabled||busy} onPress={()=>void refresh(true)}/></>}</Panel>
}
const styles=(p:Palette)=>StyleSheet.create({copy:{color:p.muted,fontSize:13,lineHeight:19},title:{color:p.ink,fontWeight:'700',fontSize:15},record:{borderWidth:1,borderColor:p.line,borderRadius:9,padding:10,gap:6,backgroundColor:p.paper}});
