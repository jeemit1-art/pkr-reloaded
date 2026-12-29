import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useState,useEffect} from 'react';
import {AppState,Text,View} from 'react-native';
import {getHands,getTournament} from './api';
import {liveRefresh} from './live-refresh';
import {playSnapshot,clockText} from './live-play';


export default function LivePlay({id,tournament}:{id:string;tournament:boolean}){
 const {palette}=useTheme();

 const [current,setCurrent]=useState<ReturnType<typeof playSnapshot>>(),[tick,setTick]=useState(Date.now()),[warning,setWarning]=useState('');
 useEffect(()=>{
  const poll=liveRefresh(async()=>{
   const [hands,tour]=await Promise.all([getHands(id),tournament?getTournament(id):Promise.resolve(null)]);
   return playSnapshot(id,hands,tour);
  },data=>{setTick(Date.now());setCurrent(data);setWarning('')},()=>{setCurrent(undefined);setWarning('Live play unavailable. Reconnecting…')});
  const foreground=(s:string)=>{poll.foreground(s==='active');if(s!=='active')setCurrent(undefined)};
  const sub=AppState.addEventListener('change',foreground);
  foreground(AppState.currentState??'active');
  return()=>{sub.remove();poll.stop()};
 },[id,tournament]);
 useEffect(()=>{
  if(current?.tour?.state?.status!=='running')return;
  const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer);
 },[current]);
 const h=current?.hand;
 if(!h&&!current?.tour&&!warning)return null;
 return <View style={{backgroundColor:palette.navy,borderRadius:14,padding:14,gap:8}}>
  {!!warning&&<Text style={{color:'#F5F5EF'}}>{warning}</Text>}
  {current?.tour&&<Text style={{color:palette.accent,fontWeight:'800'}}>{clockText(current.tour,tick)}</Text>}
  {h&&<>
   <Text style={{color:'#F5F5EF',fontWeight:'700'}}>Hand {h.hand_no} · Pot {h.pot_chips} chips</Text>
   {!!h.board.length&&<Text style={{color:palette.accent,fontSize:22,fontWeight:'800'}}>{h.board.join('  ')}</Text>}
   {h.actions.slice(-3).map(a=><Text key={a.id} style={{color:'#F5F5EF'}}>{a.display_name} · {a.action} {a.chips||''}</Text>)}
  </>}
 </View>
}
