import React,{useEffect,useRef,useState} from 'react';
import {Text,TextInput,View,StyleSheet} from 'react-native';
import {getMe,getRooms,getLiveGame,nativeWebOrigin} from './api';
import {verifiedPlayerAccess} from './player-financial-view';
import {gameCalendarText} from './batch4-calendar-export';
import {exportPersonalFile} from './batch4-native-export';
import {Action} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import type {LiveDetail} from './host-records';
export function NativeCalendarExport({game,viewerId,onRefresh}:{game:LiveDetail;viewerId:string;onRefresh:()=>void}){
 const {s}=useThemeStyles(styles),[duration,setDuration]=useState(''),[busy,setBusy]=useState(false),[note,setNote]=useState(''),active=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function exportGame(){if(busy)return;setBusy(true);setNote('');try{const verify=async()=>{if(!active.current)throw Error('Game selection changed.');await verifiedPlayerAccess(viewerId,game.event_id,viewerId,await getMe(),await getRooms());const fresh=await getLiveGame(game.id);if(!active.current||fresh.id!==game.id||fresh.event_id!==game.event_id||fresh.status!==game.status||fresh.scheduled_at!==game.scheduled_at||fresh.location!==game.location)throw Error('Session changed. Refresh before exporting.');};const ics=gameCalendarText(game,game.event_name||'PKR',Math.floor(Date.now()/1000),{durationMinutes:duration.trim()?Number(duration):undefined,origin:nativeWebOrigin});const result=await exportPersonalFile('pkr-game','ics',ics,verify);if(active.current)setNote(result)}catch(e){if(active.current)setNote(e instanceof Error?e.message:'Calendar export not confirmed.')}finally{if(active.current)setBusy(false)}}
 return <View style={{gap:8}}><Text style={s.text}>Optional calendar duration (minutes)</Text><TextInput accessibilityLabel="Expected calendar duration" keyboardType="number-pad" value={duration} editable={!busy} onChangeText={setDuration} placeholder="Unknown finish time" style={s.input}/><Action label="Export calendar entry (.ics)" secondary disabled={busy} onPress={()=>void exportGame()}/>{note&&<Text style={s.text}>{note}</Text>}<Action label="Refresh calendar source" secondary disabled={busy} onPress={onRefresh}/></View>;
}
const styles=(p:Palette)=>StyleSheet.create({text:{color:p.muted,fontSize:13,lineHeight:19},input:{color:p.ink,borderColor:p.line,borderWidth:1,borderRadius:8,padding:8,minHeight:44}});
