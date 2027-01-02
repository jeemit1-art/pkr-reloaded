import React,{useEffect,useRef,useState} from 'react';
import {Text,View,StyleSheet} from 'react-native';
import {Panel,Action} from './NativeWorkspace';
import {getMe,getRooms,getGames,getLeaders,getReportPage,getSavedGame} from './api';
import {verifyGames,savedResultCoverage,personalGamesForPeriod,personalResult,currency,nativePeriodContains,isCents,type ProfilePeriod} from './records';
import {collectReportingPages} from './batch4-report-pages';
import {personalContributions,verifyClubList,sameClubScope,type PersonalContribution,type ClubContribution} from './batch4-cross-club';
import {netStatistics,type DateRange} from './batch4-reporting';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
export function NativeCrossClub({viewer,period,range,revision}:{viewer:string;period:ProfilePeriod;range:DateRange;revision:number}){
 const {s}=useThemeStyles(styles),[data,setData]=useState<PersonalContribution|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const scope=JSON.stringify([viewer,period,range,revision]),current=useRef(scope),sequence=useRef(0);
 current.current=scope;
 useEffect(()=>{sequence.current++;setData(null);setBusy(false);setError('');return()=>{sequence.current++}},[scope]);
 async function load(){if(busy)return;const ticket=++sequence.current,active=()=>current.current===scope&&ticket===sequence.current;setBusy(true);setError('');setData(null);
 try{
  const [me,raw]=await Promise.all([getMe(),getRooms()]);if(me.id!==viewer)throw Error('Account changed.');
  const clubs=verifyClubList(raw),results:ClubContribution[]=[];const now=Date.now();
  for(let i=0;i<clubs.length;i+=3){
   if(!active())return;
   const batch=await Promise.all(clubs.slice(i,i+3).map(async club=>{
    try{
     const [listed,leaders]=await Promise.all([getGames(club.id),getLeaders(club.id)]),games=verifyGames(listed,club.id).filter(g=>g.status==='settled');
     const coverage=savedResultCoverage(games,leaders,club.id);
     if(!coverage||coverage.some(g=>nativePeriodContains(g.scheduled_at,period,now,range)))throw Error('Coverage incomplete');
     const matches=leaders.filter(l=>l.user_id===viewer);
     if(!matches.length)return {roomId:club.id,name:club.name,rows:[]};
     if(matches.length!==1)throw Error('Ambiguous player');
     const leader=matches[0],all=personalGamesForPeriod(leader,viewer,games,club.id,'all',now);
     if(all.missing||all.wanted.length!==leader.games_played)throw Error('Linked records incomplete');
     const projected=await collectReportingPages(club.id,games,(offset,version)=>getReportPage(club.id,offset,version),()=>!active()),byId=new Map(projected?.map(g=>[g.id,g])||[]);
     const rows:NonNullable<ClubContribution['rows']>=[];
     for(let start=0;start<all.wanted.length;start+=4){
      if(!active())throw Error('Cancelled');
      const batch=await Promise.all(all.wanted.slice(start,start+4).map(async game=>{
       const p=projected===null?await getSavedGame(game.id):byId.has(game.id)?{...game,players:byId.get(game.id)!.players}:null;
       if(!p||p.scheduled_at!==game.scheduled_at)throw Error('Session changed');
       const saved=personalResult(p,club.id,game.id,all.refs.get(game.id));
       if(!isCents(saved.net))throw Error('Missing result');
       return {gameId:game.id,roomId:game.event_id,ownerId:viewer,date:game.scheduled_at,net:saved.net};
      }));rows.push(...batch);
     }
     const stats=netStatistics(rows.map(r=>r.net));if(!stats||stats.count!==leader.games_played||stats.total!==leader.total_net||stats.wins!==leader.games_won)throw Error('Saved results do not reconcile.');
     return {roomId:club.id,name:club.name,rows:rows.filter(r=>nativePeriodContains(r.date,period,now,range))};
    }catch{return {roomId:club.id,name:club.name,rows:null,reason:'Unverified or unavailable history'};}
   }));results.push(...batch);
  }
  const [after,latest]=await Promise.all([getMe(),getRooms()]);if(after.id!==viewer||!sameClubScope(clubs,latest))throw Error('Approved clubs changed.');
  if(active())setData(personalContributions(clubs,viewer,results));
 }catch(e){if(active())setError(e instanceof Error?e.message:'Personal results unavailable.')}finally{if(active())setBusy(false)}}
 return <Panel title="My results across clubs"><Text style={s.text}>Selected report period · verified linked account only</Text><Action label={busy?'Checking clubs…':data?'Refresh all clubs':'Compare my clubs'} disabled={busy} secondary onPress={()=>void load()}/>{error?<Text accessibilityRole="alert" style={s.text}>{error}</Text>:null}{data&&<><Text style={s.total}>{data.totals?currency(data.totals.total,true):'Combined net withheld'}</Text><Text style={s.text}>{data.complete?data.totals?.count+' verified games':'One or more clubs require review. No missing results are estimated.'}</Text>{data.clubs.map(c=><View key={c.roomId} style={s.row}><View style={{flex:1}}><Text style={s.name}>{c.name}</Text><Text style={s.text}>{c.stats?c.stats.count+' verified games':c.reason}</Text></View><Text style={s.name}>{c.stats?currency(c.stats.total,true):'—'}</Text></View>)}</>}</Panel>;
}
const styles=(p:Palette)=>StyleSheet.create({text:{color:p.muted,fontSize:13,lineHeight:19},total:{color:p.ink,fontSize:22,fontWeight:'700'},name:{color:p.ink,fontSize:15,fontWeight:'600'},row:{flexDirection:'row',gap:8,alignItems:'center',borderBottomWidth:1,borderColor:p.line,paddingVertical:10}});
