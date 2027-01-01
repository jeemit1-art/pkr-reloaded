import React,{useEffect,useState} from 'react';
import {View,Text,Pressable,StyleSheet} from 'react-native';
import {getMe,getRooms,getGames,getNativeHistory,getRoomLedger} from './api';
import {personalLedger,verifyGames,currency,savedDate} from './records';
import {verifiedPlayerAccess,playerSettlementProjection,resultSettlementNote} from './player-financial-view';
import {paymentStateLabel} from './payment-state';
import {nativePaymentCoverage} from './payment-workspace';
import type {SavedGame} from './records';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
type Props={roomId:string;viewer:string;playerId:string;revision:number;gameId?:string;onOpenGame:(gameId:string,transferId:string)=>void;onClearGame:()=>void};
type Loaded={key:string;ledger:ReturnType<typeof personalLedger>;all:SavedGame[];history:SavedGame[];ledgerGames:SavedGame[]};
export default function NativePlayerSettlements(p:Props){
 const {s}=useThemeStyles(styles),[state,setState]=useState<Loaded|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[limit,setLimit]=useState(20);
 const key=JSON.stringify([p.roomId,p.viewer,p.playerId,p.revision,retry]);
 useEffect(()=>{let active=true;setState(null);setError('');const access=async()=>verifiedPlayerAccess(p.viewer,p.roomId,p.playerId,await getMe(),await getRooms());
  void(async()=>{const role=await access();const [raw,games,history]=await Promise.all([getRoomLedger(p.roomId),getGames(p.roomId),getNativeHistory(p.roomId)]);const ledger=personalLedger(raw,p.roomId,p.playerId);
   const all=verifyGames(games,p.roomId).filter(g=>g.status==='settled'),saved=verifyGames(history,p.roomId);
   if(await access()!==role)throw Error('Club access changed. Reopen this player.');
   if(active)setState({key,ledger,all,history:saved,ledgerGames:raw.games});
  })().catch(e=>{if(active)setError(e instanceof Error?e.message:'Settlement records unavailable.')});return()=>{active=false}},[key]);
 useEffect(()=>setLimit(20),[key,p.gameId]);
 const data=state?.key===key?state:null,items=data?.ledger.items.filter(r=>!p.gameId||r.game.id===p.gameId)||[];
 const coverage=!!data&&nativePaymentCoverage(data.all,data.history,data.ledgerGames,p.roomId,p.gameId);
 const total=data?playerSettlementProjection(data.ledger.items.map(r=>r.transfer),p.playerId,coverage,p.gameId):null;
 return <View style={s.root} testID="player-settlement-balances"><Text accessibilityRole="header" style={s.title}>Verified settlement records</Text><Text style={s.copy}>{resultSettlementNote}</Text>
 {p.gameId&&<><Text style={s.copy}>{data?data.all.some(g=>g.id===p.gameId)?'Selected saved game · '+savedDate(data.all.find(g=>g.id===p.gameId)!.scheduled_at):'Selected game is unavailable in verified club records.':'Checking selected game…'}</Text><Pressable accessibilityRole="button" style={s.button} onPress={p.onClearGame}><Text style={s.title}>Show all games</Text></Pressable></>}
 {error?<Text accessibilityRole="alert" style={s.copy}>{error}</Text>:!data?<Text style={s.copy}>Checking saved records…</Text>:<>
 {([['To pay',total?.payable],['To receive',total?.receivable],['Awaiting confirmation',total?.confirmation],['Reported not received (included in due)',total?.disputed]] as const).map(([label,value])=><View key={label} style={s.row}><Text style={s.copy}>{label}</Text><Text style={s.title}>{value===undefined?'—':currency(value)}</Text></View>)}
 {!total&&<Text style={s.copy}>Some payment evidence is unavailable or unverified. Complete totals are withheld.</Text>}
 {items.slice(0,limit).map(({game,transfer:t,direction,counterparty})=><Pressable key={t.id} accessibilityRole="button" style={s.button} onPress={()=>p.onOpenGame(game.id,t.id)}><Text style={s.title}>{direction==='pay'?'To ':'From '}{counterparty} · {currency(t.amount)}</Text><Text style={s.copy}>{savedDate(game.scheduled_at)} · {paymentStateLabel(t.status)}</Text><Text style={s.copy}>Game {game.id} · Transfer {t.id}</Text><Text style={s.copy}>View saved transfer and game results</Text></Pressable>)}
 {items.length>limit&&<Pressable accessibilityRole="button" style={s.button} onPress={()=>setLimit(n=>n+20)}><Text style={s.title}>Show more records · {items.length-limit} remaining</Text></Pressable>}
 {!items.length&&<Text style={s.copy}>No matching verified transfers.</Text>}</>}
 <Pressable accessibilityRole="button" style={s.button} onPress={()=>setRetry(v=>v+1)}><Text style={s.title}>Refresh settlement records</Text></Pressable></View>
}
const styles=(p:Palette)=>StyleSheet.create({root:{gap:9,minWidth:0},row:{padding:10,gap:4,borderWidth:1,borderColor:p.line,borderRadius:9},button:{minHeight:44,padding:11,gap:4,borderWidth:1,borderColor:p.line,borderRadius:10},title:{color:p.ink,fontSize:14,fontWeight:'600'},copy:{color:p.muted,fontSize:13,lineHeight:19}});
