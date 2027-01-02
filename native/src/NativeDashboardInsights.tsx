import React from 'react';
import {Pressable,View,Text,StyleSheet} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {nativeDashboardIO} from './dashboard-insights-native';
import {clubLabel,countLabel,dashboardPerformanceView} from './dashboard-insights';
import {useDashboardInsights} from './use-dashboard-insights';
import {homeDate,type HomeIdentity} from './home-attention-contract';
import {currency} from './records';
type Props={scope:HomeIdentity;revision:number;onPerformance:()=>void;onGame:(id:string)=>void;onGames:()=>void;onPayments:()=>void;onMembers:()=>void;onClub:(id:string,target:'Home'|'Payments')=>void};
export default function NativeDashboardInsights(p:Props){
 const {s}=useThemeStyles(styles),h=useDashboardInsights(nativeDashboardIO,p.scope,p.revision),perf=h.data?.performance,view=dashboardPerformanceView(perf,h.loading,h.slow,h.loadFailed);
 return <View testID="home-insights" style={s.wrap}><Panel title="My performance"><View testID="home-performance" style={s.wrap} accessibilityState={{busy:h.loading}}>
 <Text style={s.copy}>{view.state==='refreshing'?'All time · last verified · updating…':'All time · verified personal game results'}</Text>
 {perf?<View testID="home-performance-summary" style={s.metrics}>
 <View style={s.metric}><Text style={s.copy}>Net result</Text><Text testID="home-performance-net" style={[s.amount,perf.net>0?s.gain:perf.net<0?s.loss:null]}>{currency(perf.net,true)}</Text></View>
 <View style={s.metric}><Text style={s.copy}>Sessions played</Text><Text testID="home-performance-sessions" style={s.amount}>{perf.count}</Text></View>
 <View style={s.latest}><Text style={s.copy}>Latest result</Text><Text testID="home-performance-latest" style={[s.latestAmount,perf.latest&&perf.latest.net>0?s.gain:perf.latest&&perf.latest.net<0?s.loss:null]}>{perf.latest?currency(perf.latest.net,true):'—'}</Text>{perf.latest&&<Text style={s.copy}>{homeDate(perf.latest.scheduled_at)}</Text>}</View>
 </View>:null}
 {view.message&&<Text accessibilityRole={view.state==='failed'?'alert':undefined} accessibilityLiveRegion="polite" style={s.copy}>{view.message}</Text>}
 <Action label="View my results" onPress={()=>void h.openPerformance(p.onPerformance)}/>
 {!h.loading&&!perf&&<Action label="Retry saved results" secondary onPress={h.refresh}/>}</View></Panel>
 <Panel title="Recent activity"><View testID="home-recent-activity" style={s.wrap}>{h.data?.activity?.map(e=><Pressable key={e.id} testID={'home-activity-'+e.kind} accessibilityRole="button" style={s.row} onPress={()=>void h.open(e,d=>{if(d.kind==='game'&&d.gameId)p.onGame(d.gameId);else if(d.kind==='payments')p.onPayments();else if(d.kind==='membership')p.onMembers();else p.onGames()})}><Text style={s.title}>{e.title}</Text><Text style={s.copy}>{e.detail} · {homeDate(e.at)}</Text></Pressable>)}{!h.data?.activity?.length&&<Text style={s.copy}>{h.loading?'Checking saved activity…':h.data?.activity?'No recorded activity available.':'Saved activity unavailable.'}</Text>}{h.data?.activityPartial&&<Text style={s.copy}>Some event dates or records are unavailable.</Text>}</View></Panel>
 <Panel title="My clubs"><View testID="home-all-clubs" style={s.wrap}><Text style={s.copy}>Next game, pending tasks and personal balances by club</Text><Action label={h.expanded?'Hide club overview':'Show all my clubs'} secondary onPress={h.toggle}/>{h.expanded&&<>{h.clubsLoading?<Text style={s.copy}>Checking approved clubs…</Text>:!h.clubs?<Text style={s.copy}>Club overview unavailable.</Text>:!h.clubs.length?<Text style={s.copy}>No active clubs.</Text>:h.clubs.map(r=><View testID={'home-club-'+r.club.id} key={r.club.id} style={s.row}><Text style={s.title}>{clubLabel(r.club,h.clubs!.map(x=>x.club))}{r.club.id===p.scope.roomId?' · Current':''}</Text><Text style={s.copy}>{r.club.role==='host'?'Host':r.club.role==='cohost'?'Co-host':'Player'}</Text><Text style={s.copy}>{r.next===undefined?'Schedule unavailable':r.next?homeDate(r.next.scheduled_at)+' · '+(r.next.location||'Venue not recorded'):'No upcoming session'}</Text><Text style={s.copy}>{countLabel(r.tasks,'pending task')}</Text><Text style={s.copy}>{r.balances?'To pay '+currency(r.balances.payable)+' · To receive '+currency(r.balances.receivable)+' · Awaiting confirmation '+currency(r.balances.confirmation):'Personal balances unavailable'}</Text><Action label="Open club" secondary onPress={()=>void h.openClub(r.club.id,()=>p.onClub(r.club.id,'Home'))}/><Action label="My payments" secondary onPress={()=>void h.openClub(r.club.id,()=>p.onClub(r.club.id,'Payments'))}/></View>)}</>}</View></Panel>
 {h.error&&<Text accessibilityRole="alert" style={s.copy}>{h.error}</Text>}<Action label="Refresh dashboard records" secondary onPress={h.refresh}/></View>
}
const styles=(p:Palette)=>StyleSheet.create({wrap:{gap:12,minWidth:0},metrics:{flexDirection:'row',flexWrap:'wrap',gap:12,minWidth:0},metric:{flexGrow:1,flexBasis:105,minWidth:0,gap:3},latest:{flexBasis:'100%',minWidth:0,borderTopWidth:1,borderTopColor:p.line,paddingTop:10,gap:3},amount:{color:p.ink,fontSize:28,fontWeight:'700',fontVariant:['tabular-nums']},latestAmount:{color:p.ink,fontSize:19,fontWeight:'700',fontVariant:['tabular-nums']},gain:{color:p.positive},loss:{color:p.negative},title:{color:p.ink,fontSize:14,fontWeight:'600'},copy:{color:p.muted,fontSize:13,lineHeight:19},row:{padding:10,gap:6,borderWidth:1,borderColor:p.line,borderRadius:10,minWidth:0}});
