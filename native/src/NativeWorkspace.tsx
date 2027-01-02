import {collectReportingPages} from './batch4-report-pages';
import {NativeCrossClub} from './NativeCrossClub';
import {NativePaymentExport} from './NativePaymentExport';
import {NativeAttendanceHistory} from './NativeAttendanceHistory';
import {monthlyAppearances} from './batch4-cross-club';
import {exportPersonalFile} from './batch4-native-export';
import {useTheme,useThemeStyles} from './theme';
import {orderedDirectory,periodName,reportWindow,tiedRank,periodNames,personalResultsCsv,recordedActivityMatches,type RecordedActivity,type DirectoryOrder,type DateRange} from './batch4-reporting';
import type {Palette} from './theme-tokens';
import {isReferencePalette,referenceLayout} from './reference-presentation';
import {revealSectionOffset} from './section-strip-geometry';
import {paymentSelection,paymentSelectionToken,savedPaymentTone} from './payment-selection-view';
import {MemberCard} from './MemberCard';
import NativePlayerSettlements from './NativePlayerSettlements';
import {activeIssuedInvitations,activeReceivedInvitations,verifiedPlayerAccess,resultSettlementNote} from './player-financial-view';
import {inviteApi} from './invitation-api';
import {checkedRoom,checkedProfiles} from './native-player-admin';
import type {Profile} from './club-tools';
import {profiles as readNativeProfiles} from './api';
import {UnconfirmedWrite} from './settlement-review';
import React,{useEffect,useRef,useState,useMemo} from 'react';
import {V5NativeIcon} from './V5Home';
import {ActivityIndicator,Alert,Image,Linking,Pressable,ScrollView,StyleSheet,Text,TextInput,View,useWindowDimensions,Modal,SafeAreaView,KeyboardAvoidingView,Platform} from 'react-native';
import {getGames,getSavedGame,getReportPage,getLeaders,getRoomLedger,getRoomDetail,getSettlementControl,respondToPayment,recordManagerPaid,recordManagerPaymentStatus,bulkManagerPaymentStatus,getPrivatePaymentContacts,getMe,nativeWebOrigin,nativeEnvironment,getPaymentHistory,getPaymentReminderHistory,getRooms} from './api';
import {verifyPaymentHistory,mergePaymentHistoryPages,historyAction,historyActor,validCorrectionReason,type PaymentHistoryPage,type PaymentHistoryScope} from './payment-history-contract';
import {paymentStateLabel} from './payment-state';
import {paymentReview} from './payment-review';
import {paymentAgeLabel} from './payment-age';
import {homePaymentDestination,type HomePaymentTarget} from './payment-state';
import {verifyReminderReport,reminderSummary,type ReminderReport} from './payment-reminder-contract';
import {paymentFilterOptions,validPaymentFilter} from './payment-filters';
import {reconcileSavedGame,type SavedReconciliation} from './saved-reconciliation';
import type {Room,RoomMember} from './api';
import {gameNeedsReview,verifyPaymentUpdate,currency,isCents,savedDate,verifyGames,verifyDetail,personalGamesForPeriod,nativePeriodContains,personalResult,personalLedger,paymentStatus,paymentAction,verifiedManagerLedger,canRecordManagerPaid,managerPaidCandidate,verifyManagerPaid,savedResultCoverage} from './records';
import type {SavedGame,SavedDetail,SavedPlayer,SavedTransfer,Leader,PaymentAction,ProfilePeriod} from './records';
import {v5TrendGeometry} from './v5-performance';
import {avatarSources,avatarInitials} from './batch4-avatar';
import {privatePaymentDraft,samePaymentDraft,directedDraftLink,maskedDraftPhone,type PaymentDraft} from './batch4-payment-draft';
import NativeGameHub from './NativeGameHub';
import {nativePaymentSummary,nativePaymentRows,initialFilters,validDates,rowKey,isOpen,nativePlayerBalances,samePayment,eligibleCorrection,directedPaymentPhone,exactProfileTransfer,type PaymentSection,type Filters} from './payment-workspace';


export function Panel({title,kicker,children}:React.PropsWithChildren<{title:string;kicker?:string}>){
 const {s,palette}=useThemeStyles(styles);

 const {width}=useWindowDimensions();
 return <View style={[s.panel,isReferencePalette(palette)&&{padding:referenceLayout(width).panelPadding,borderRadius:12}]}>{kicker&&<Text style={s.kicker}>{kicker}</Text>}<Text style={s.heading}>{title}</Text>{children}</View>;
}
export function Action({label,onPress,secondary=false,disabled=false}:{label:string;onPress:()=>void;secondary?:boolean;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[s.action,secondary?s.secondary:null,disabled?s.disabled:null,pressed?s.pressed:null]}><Text style={[s.actionText,secondary?s.secondaryText:null]}>{label}</Text></Pressable>;
}
function Small({children}:React.PropsWithChildren){
 const {s,palette}=useThemeStyles(styles);
 return <Text style={s.muted}>{children}</Text>}
function Failure({message,retry}:{message:string;retry:()=>void}){
 const {s,palette}=useThemeStyles(styles);
 return <View style={s.error}><Text accessibilityRole="alert" style={s.errorText}>{message}</Text><Action label="Try again" onPress={retry} secondary/></View>}
function Spinner(){
 const {s,palette}=useThemeStyles(styles);
 return <View style={s.wait}><ActivityIndicator color={palette.accentOnSurface}/><Small>Checking saved records…</Small></View>}
function Amount({value,sign=false}:{value:unknown;sign?:boolean}){
 const {s,palette}=useThemeStyles(styles);
 return <Text style={[s.amount,sign&&isCents(value)&&value!==0?{color:value>0?palette.positive:palette.negative}:null]}>{currency(value,sign)}</Text>}
function Stat({label,value}:{label:string;value:string}){
 const {s,palette}=useThemeStyles(styles);
 return <View style={s.stat}><Text style={s.statLabel}>{label}</Text><Text style={s.statValue}>{value}</Text></View>}

// The reference's underline tabs; no alternate chip navigation.
export function V5SectionTabs<T extends string>({label,value,options,disabled=false,onChange}:{label:string;value:T;options:readonly {id:T;label:string}[];disabled?:boolean;onChange:(id:T)=>void}){
 const {s,palette}=useThemeStyles(styles),enabled=isReferencePalette(palette);
 const strip=useRef<React.ComponentRef<typeof ScrollView>>(null),offset=useRef(0),viewport=useRef(0),content=useRef(0),items=useRef(new Map<T,{x:number;width:number}>());
 const [overflow,setOverflow]=useState(false);
 const selected=useRef(value);selected.current=value;
 function reveal(){
  if(!enabled)return;
  const item=items.current.get(selected.current);
  setOverflow(content.current>viewport.current+2&&viewport.current>0);
  if(!item)return;
  const next=revealSectionOffset(offset.current,viewport.current,content.current,item.x,item.width);
  if(next!==null&&Math.abs(next-offset.current)>1){offset.current=next;strip.current?.scrollTo({x:next,animated:false})}
 }
 useEffect(()=>{reveal()},[value,enabled]);
 if(!enabled){return <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} style={s.v5TabScroll} contentContainerStyle={s.v5Tabs}>{options.map(option=><Pressable key={option.id} accessibilityRole="tab" accessibilityState={{selected:option.id===value,disabled}} disabled={disabled} onPress={()=>onChange(option.id)} style={[s.v5Tab,option.id===value&&s.v5TabSelected]}><Text style={[s.v5TabText,option.id===value&&s.v5TabTextSelected]}>{option.label}</Text></Pressable>)}</ScrollView>;}
 return <View style={{minWidth:0}}><ScrollView ref={strip} horizontal showsHorizontalScrollIndicator accessibilityLabel={label}
  onLayout={e=>{viewport.current=e.nativeEvent.layout.width;reveal()}} onContentSizeChange={w=>{content.current=w;reveal()}}
  onScroll={e=>{offset.current=e.nativeEvent.contentOffset.x}} scrollEventThrottle={32} keyboardShouldPersistTaps="handled" style={s.v5TabScroll} contentContainerStyle={s.v5Tabs}>
  {options.map(option=><Pressable key={option.id} accessibilityRole="tab" accessibilityState={{selected:option.id===value,disabled}} disabled={disabled}
   onLayout={e=>{const {x,width}=e.nativeEvent.layout;items.current.set(option.id,{x,width});if(option.id===selected.current)reveal()}}
   onPress={()=>onChange(option.id)} style={[s.v5Tab,{minWidth:44},option.id===value&&s.v5TabSelected]}><Text style={[s.v5TabText,option.id===value&&s.v5TabTextSelected]}>{option.label}</Text></Pressable>)}
 </ScrollView>{overflow&&<Text style={s.v5Caption}>Swipe for more sections ↔</Text>}</View>;
}
const dayText=(t:number,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-AU',{...options,timeZone:'Australia/Brisbane'}).format(new Date(t*1000));
export function V5Avatar({name,url,linkedUrl,emoji,large=false}:{name:string;url?:string|null;linkedUrl?:string|null;emoji?:string|null;large?:boolean}){
 const {s,palette}=useThemeStyles(styles),reference=isReferencePalette(palette),sources=avatarSources(url,linkedUrl,emoji),key=JSON.stringify(sources);
 const [attempt,setAttempt]=useState<{key:string;index:number;loaded:boolean}>({key,index:0,loaded:false});
 const current=attempt.key===key?attempt:{key,index:0,loaded:false},src=sources[current.index],size=large?(reference?61:64):38;
 return <View style={[s.v5Avatar,{width:size,height:size,borderRadius:size/2}]}><Text style={[s.v5AvatarText,large&&{fontSize:22},current.loaded&&src?{opacity:0}:null]}>{emoji||avatarInitials(name)}</Text>{src&&<Image key={src} source={{uri:src}} style={{position:'absolute',width:size,height:size,borderRadius:size/2,opacity:current.loaded?1:0}} onLoad={()=>setAttempt({key,index:current.index,loaded:true})} onError={()=>setAttempt({key,index:current.index+1,loaded:false})}/>}</View>;
}

function V5Heading({title,caption}:{title:string;caption?:string}){const {s}=useThemeStyles(styles);return <View><Text accessibilityRole="header" style={s.v5Heading}>{title}</Text>{caption&&<Text style={s.v5Caption}>{caption}</Text>}</View>}
export function V5SessionFeature({game,club,confirmed,disabled,onOpen}:{game:SavedGame;club:string;confirmed?:number;disabled:boolean;onOpen:()=>void}){
 const {s,palette}=useThemeStyles(styles);const reference=isReferencePalette(palette)&&game.status!=='active';
 return <View style={s.v5Session} testID="v5-native-session-feature">
  {reference&&<Image accessible={false} resizeMode="stretch" source={require('../assets/reference-hero-background.png')} style={{position:'absolute',left:0,right:0,top:0,bottom:0,width:'100%',height:'100%'}}/>}
  <Image accessible={false} resizeMode="contain" source={reference?require('../assets/reference-table-art.png'):require('../assets/v5-table-art.png')} style={{position:'absolute',right:reference?10:12,top:12,width:reference?'36%':'32%',height:140,opacity:reference?1:.85}}/>
  <View style={s.v5SessionContent}><View style={s.v5SessionMeta}><Text style={s.v5SessionStatus}>{game.status==='active'?'LIVE NOW':game.status==='lobby'?'LOBBY':'SCHEDULED'}</Text><Text style={s.v5SessionDate}>{dayText(game.scheduled_at,{weekday:'short',day:'numeric',month:'short'})}</Text></View>
   <Text style={s.v5SessionTitle}>{game.location?.trim()||club}</Text><Text style={s.v5SessionCaption}>{club} · Scheduled {dayText(game.scheduled_at,{hour:'numeric',minute:'2-digit'})}</Text>
   <View style={s.v5SessionStats}><View><Text style={s.v5SessionValue}>{confirmed===undefined?'—':confirmed}</Text><Text style={s.v5SessionCaption}>Confirmed RSVPs</Text></View><View><Text style={s.v5SessionValue}>{game.seats>0?game.seats:'—'}</Text><Text style={s.v5SessionCaption}>Table seats</Text></View></View>
  </View>
  {game.status!=='active'&&<Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} style={[s.action,s.v5SessionAction,disabled&&s.disabled]} onPress={onOpen}><Text style={s.actionText}>My RSVP</Text><V5NativeIcon name="arrow" size={17} colour="#0B0D14"/></Pressable>}
 </View>;
}
export function V5SavedGameList({title,games,empty,disabled=false,onSelect}:{title:string;games:SavedGame[];empty:string;disabled?:boolean;onSelect:(id:string)=>void}){
 const {s}=useThemeStyles(styles);return <View style={s.v5Section}><V5Heading title={title} caption={games.length+' saved records'}/><View style={s.v5List}>{games.length?games.map(g=><Pressable key={g.id} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={()=>onSelect(g.id)} style={s.v5Row}><View style={s.v5Date}><Text style={s.v5DateDay}>{dayText(g.scheduled_at,{day:'2-digit'})}</Text><Text style={s.v5Caption}>{dayText(g.scheduled_at,{month:'short'})}</Text></View><View style={s.grow}><Text style={s.rowTitle}>{g.location?.trim()||'Venue not recorded'}</Text><Small>{savedDate(g.scheduled_at)}</Small>{typeof g.player_count==='number'&&Number.isSafeInteger(g.player_count)&&g.player_count>=0&&<Small>{g.player_count} saved player records</Small>}</View><Text style={s.status}>{gameNeedsReview(g)?'Needs review':g.status==='settled'?'Settled':g.status==='cancelled'?'Cancelled':g.status==='active'?'Live':g.status==='lobby'?'Lobby':g.status==='scheduled'?'Scheduled':'Status unavailable'}</Text><V5NativeIcon name="chevron" size={16}/></Pressable>):<Small>{empty}</Small>}</View></View>;
}
export function v5CalendarDate(epoch:number){
 const pieces=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(epoch*1000));
 const part=(type:string)=>Number(pieces.find(p=>p.type===type)?.value);
 return {year:part('year'),month:part('month')-1,day:part('day')};
}
export function v5CalendarCells(year:number,month:number){
 const first=(new Date(Date.UTC(year,month,1)).getUTCDay()+6)%7;
 const count=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 return Array.from({length:Math.ceil((first+count)/7)*7},(_,i)=>i>=first&&i<first+count?i-first+1:null);
}
export function V5Calendar({games,onSelect,onSchedule,disabled=false}:{games:SavedGame[];onSelect:(id:string)=>void;onSchedule?:(day?:string)=>void;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles),today=v5CalendarDate(Math.floor(Date.now()/1000));
 const [month,setMonth]=useState({year:today.year,month:today.month}),[selected,setSelected]=useState<number|null>(null),[calendarMode,setCalendarMode]=useState<'calendar'|'agenda'>('calendar');
 const cells=v5CalendarCells(month.year,month.month);
 const reference=isReferencePalette(palette),{fontScale}=useWindowDimensions(),[calendarWidth,setCalendarWidth]=useState(0);
 const minimumCalendarWidth=7*Math.max(48,Math.ceil(44*Math.min(fontScale,1.8))+4);
 const dated=useMemo(()=>games.filter(g=>['scheduled','lobby','active','settled'].includes(g.status)).map(g=>({g,date:v5CalendarDate(g.scheduled_at)})),[games]);
 const current=dated.filter(x=>x.date.year===month.year&&x.date.month===month.month);
 const visible=current.filter(x=>selected===null||x.date.day===selected).map(x=>x.g).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const move=(n:number)=>{const d=new Date(Date.UTC(month.year,month.month+n,1));setMonth({year:d.getUTCFullYear(),month:d.getUTCMonth()});setSelected(null)};
 const monthTitle=new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(month.year,month.month,1)));
 return <View style={s.v5Section} testID="v5-native-calendar">
  <View style={s.v5CalendarHead}><V5Heading title={monthTitle} caption="Recorded games and upcoming sessions"/>{onSchedule&&<Action label={selected===null?'Schedule game':'Schedule selected day'} disabled={disabled} onPress={()=>onSchedule(selected===null?undefined:[month.year,String(month.month+1).padStart(2,'0'),String(selected).padStart(2,'0')].join('-'))}/>}</View>
  <View style={s.wrap}><Action label="Previous month" secondary onPress={()=>move(-1)} disabled={disabled}/><Action label="Today" secondary onPress={()=>{setMonth({year:today.year,month:today.month});setSelected(null)}} disabled={disabled}/><Action label="Next month" secondary onPress={()=>move(1)} disabled={disabled}/></View>
  <View style={s.wrap}><Action label="Calendar" secondary={calendarMode!=='calendar'} onPress={()=>setCalendarMode('calendar')} disabled={disabled}/><Action label="Agenda" secondary={calendarMode!=='agenda'} onPress={()=>{setCalendarMode('agenda');setSelected(null)}} disabled={disabled}/></View>
  {calendarMode==='calendar'&&(reference?<View onLayout={e=>setCalendarWidth(e.nativeEvent.layout.width)} style={{minWidth:0}}>
   <ScrollView horizontal scrollEnabled={calendarWidth<minimumCalendarWidth} showsHorizontalScrollIndicator={calendarWidth<minimumCalendarWidth} keyboardShouldPersistTaps="handled">
    <View style={[s.v5CalendarGrid,{width:Math.max(calendarWidth,minimumCalendarWidth)}]}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><View key={d} style={s.v5CalendarCell}><Text style={s.v5CalendarLabel}>{d}</Text></View>)}{cells.map((day,i)=>{const records=day===null?[]:current.filter(x=>x.date.day===day);return <View key={'d'+i} style={s.v5CalendarCell}>{day!==null&&<Pressable accessibilityRole="button" accessibilityState={{selected:selected===day,disabled}} accessibilityLabel={day+' '+monthTitle+', '+records.length+' games'} disabled={disabled} onPress={()=>setSelected(v=>v===day?null:day)} style={[s.v5CalendarDay,selected===day&&s.v5CalendarSelected]}><Text style={[s.v5CalendarNumber,selected===day&&{color:palette.accentOnSurface}]}>{day}</Text>{!!records.length&&<View style={s.v5CalendarMarker}><Text style={s.v5CalendarCount}>{records.length}</Text></View>}</Pressable>}</View>})}</View>
   </ScrollView>
   {calendarWidth>0&&calendarWidth<minimumCalendarWidth&&<Text style={s.v5Caption}>Swipe the calendar to see every day ↔</Text>}
  </View>:<View style={s.v5CalendarGrid}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><View key={d} style={s.v5CalendarCell}><Text style={s.v5CalendarLabel}>{d}</Text></View>)}{cells.map((day,i)=>{const records=day===null?[]:current.filter(x=>x.date.day===day);return <View key={'d'+i} style={s.v5CalendarCell}>{day!==null&&<Pressable accessibilityRole="button" accessibilityState={{selected:selected===day,disabled}} accessibilityLabel={day+' '+monthTitle+', '+records.length+' games'} disabled={disabled} onPress={()=>setSelected(v=>v===day?null:day)} style={[s.v5CalendarDay,selected===day&&s.v5CalendarSelected]}><Text style={[s.v5CalendarNumber,selected===day&&{color:palette.accentOnSurface}]}>{day}</Text>{!!records.length&&<View style={s.v5CalendarMarker}><Text style={s.v5CalendarCount}>{records.length}</Text></View>}</Pressable>}</View>})}</View>)}
  {selected!==null&&<Action label="Clear selected day" secondary onPress={()=>setSelected(null)}/>}
  <V5SavedGameList title={selected===null?'This month':String(selected)+' '+monthTitle} games={visible} empty="No recorded games for this selection." disabled={disabled} onSelect={onSelect}/>
 </View>;
}

const errorText=(e:unknown)=>e instanceof Error?e.message:'Could not verify the saved records.';

export async function openGamePlanning(roomId:string,view:'tools'|'schedule'|'rsvps'|'calendar'){
 if(nativeEnvironment==='unconfigured'){Alert.alert('PKR is not configured','Use an approved native build.');return;}
 const query=view==='tools'?'tab=games&gamesView=tools':view==='schedule'?'tab=games&newGame=1':view==='calendar'?'tab=games&gamesView=calendar':'tab=games&gamesView=rsvps';
 try{await Linking.openURL(nativeWebOrigin+'/events/'+encodeURIComponent(roomId)+'?'+query)}catch{Alert.alert('Could not open PKR','Open mypkr.app in your browser and sign in there.')}
}

export async function openWebWorkspace(roomId:string,gameId?:string){
 // No bearer token, invitation or transfer code is ever appended. The website
 // independently authenticates the user and enforces the room's permissions.
 if(nativeEnvironment==='unconfigured'){Alert.alert('PKR is not configured','Use an approved native build.');return;}
 const url=nativeWebOrigin+(gameId?'/games/'+encodeURIComponent(gameId)+'/play':'/events/'+encodeURIComponent(roomId));
 try{await Linking.openURL(url)}catch{Alert.alert('Could not open PKR','Open mypkr.app in your browser and sign in there.')}
}


function V5Performance({rows,complete,title,onRecords,onGame}:{rows:{game:SavedGame;player:SavedPlayer}[];complete:boolean;title:string;onRecords?:()=>void;onGame?:(id:string)=>void}){
 const {s,palette}=useThemeStyles(styles),[measured,setMeasured]=useState(0),[chosen,setChosen]=useState('');
 const ordered=[...rows].sort((a,b)=>a.game.scheduled_at-b.game.scheduled_at||a.game.id.localeCompare(b.game.id));
 const selectionKey=JSON.stringify(ordered.map(r=>[r.game.id,r.game.scheduled_at,r.player.net]));
 useEffect(()=>setChosen(''),[selectionKey,complete]);
 const index=ordered.findIndex(r=>r.game.id===chosen),selectedIndex=index>=0?index:ordered.length-1,selected=ordered[selectedIndex];
 const compact=measured<=480;
 const graph=complete?v5TrendGeometry(ordered.map(r=>({date:r.game.scheduled_at,net:r.player.net as number})),compact):null;
 const scale=graph&&measured>0?measured/graph.width:0;
 return <View style={s.performancePanel} testID="v5-native-performance"><V5Heading title={title} caption="Cumulative net · settled games only"/>
  {!complete?<Small>Verify linked game records before comparing overall results.</Small>:!rows.length?<Small>No settled games in this period.</Small>:!graph?<Small>Performance totals cannot be verified.</Small>:<>
   <View style={s.performanceTotal}><Text style={[s.performanceValue,{color:graph.net>0?palette.positive:graph.net<0?palette.negative:palette.ink}]}>{currency(graph.net,true)}</Text><Small>{graph.count} reconciled saved games</Small></View>
   <View accessible={false} accessibilityRole="image" accessibilityLabel={'Cumulative recorded net result '+currency(graph.net,true)+' across '+graph.count+' settled games. Individual values are in game history.'} onLayout={e=>setMeasured(e.nativeEvent.layout.width)} style={{width:'100%',height:scale?graph.height*scale:214,position:'relative'}}>
    {scale>0&&<>
     {graph.ticks.map(t=><React.Fragment key={t.value}><View style={{position:'absolute',top:t.y*scale,left:graph.left*scale,right:graph.right*scale,borderTopWidth:t.value===0?1.3:1,borderStyle:t.value===0?'dashed':'solid',borderColor:t.value===0?palette.muted:palette.line}}/><Text numberOfLines={1} adjustsFontSizeToFit style={{position:'absolute',textAlign:'right',left:0,width:(graph.left-9)*scale,top:t.y*scale-7*scale,fontSize:12*scale,color:palette.muted}}>{currency(t.value)}</Text></React.Fragment>)}
     {/* Fill the same under-curve polygon using native pixel strips, then
         draw the reference 2.6-unit trend and points on top. */}
     {graph.points.slice(1).flatMap((b,i)=>{const a=graph.points[i],n=Math.max(1,Math.ceil((b.x-a.x)/2));return Array.from({length:n},(_,j)=>{const fraction=(j+.5)/n,y=a.y+(b.y-a.y)*fraction;return <View key={'fill:'+i+':'+j} pointerEvents="none" style={{position:'absolute',left:(a.x+(b.x-a.x)*j/n)*scale,width:(b.x-a.x)/n*scale+.5,top:Math.min(y,graph.zero)*scale,height:Math.abs(y-graph.zero)*scale,backgroundColor:palette.accentOnSurface,opacity:.065}}/>})})}
     {graph.points.slice(1).map((b,i)=>{const a=graph.points[i],dx=(b.x-a.x)*scale,dy=(b.y-a.y)*scale,length=Math.hypot(dx,dy);return <View key={'line:'+i} pointerEvents="none" style={{position:'absolute',left:(a.x+b.x)*scale/2-length/2,top:(a.y+b.y)*scale/2-1.3*scale,width:length,height:2.6*scale,borderRadius:2*scale,backgroundColor:palette.accentOnSurface,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>})}
     {graph.points.map((point,i)=>{const radius=(i===selectedIndex+1?6:i===graph.points.length-1?4.5:2.8)*scale;return <View key={'point:'+i} pointerEvents="none" style={{position:'absolute',left:point.x*scale-radius,top:point.y*scale-radius,width:radius*2,height:radius*2,borderRadius:radius,borderWidth:1.7*scale,borderColor:palette.paper,backgroundColor:palette.accentOnSurface}}/>})}
     {graph.labelIndices.map((i,j)=>{const point=graph.points[i],w=70*scale;return <Text key={'date:'+i} numberOfLines={1} style={{position:'absolute',top:(graph.height-18)*scale,left:j===0?point.x*scale:j===graph.labelIndices.length-1?point.x*scale-w:point.x*scale-w/2,width:w,textAlign:j===0?'left':j===graph.labelIndices.length-1?'right':'center',fontSize:12*scale,color:palette.muted}}>{new Date(point.date*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',timeZone:'Australia/Brisbane'})}</Text>})}
     <Pressable accessibilityRole="button" accessibilityLabel="Choose the nearest saved game point on the performance graph" onPress={e=>{const x=e.nativeEvent.locationX/scale,index=Math.max(0,Math.min(ordered.length-1,Math.round((x-graph.left)/(graph.width-graph.left-graph.right)*ordered.length)-1));setChosen(ordered[index].game.id)}} style={{position:'absolute',left:0,right:0,top:0,bottom:0}}/>
    </>}
   </View>
   {selected&&<View style={{gap:8}}><Text style={s.rowTitle}>{savedDate(selected.game.scheduled_at)} · {selected.game.location||'Venue not recorded'}</Text><Small>Game {selectedIndex+1} of {ordered.length} · net {currency(selected.player.net,true)} · cumulative {currency(graph.points[selectedIndex+1]?.value,true)}</Small><View style={s.wrap}><Action label="Previous game point" secondary disabled={selectedIndex<=0} onPress={()=>setChosen(ordered[selectedIndex-1].game.id)}/><Action label="Next game point" secondary disabled={selectedIndex>=ordered.length-1} onPress={()=>setChosen(ordered[selectedIndex+1].game.id)}/></View>{onGame&&<Action label="Open selected saved game" secondary onPress={()=>onGame(selected.game.id)}/>}</View>}
   {onRecords&&<Pressable accessibilityRole="button" onPress={onRecords} style={s.v5Link}><Text style={s.v5TabTextSelected}>View underlying game records →</Text></Pressable>}
   <Small>Historical records, not predictions. The selected period starts at $0.</Small>
  </>}
 </View>;
}

type ProfileSection='overview'|'history'|'financials'|'settlements';
type ProfileIdentity={viewerId:string;canReviewSettlements?:boolean;club?:string;role?:string;avatarUrl?:string|null;linkedAvatarUrl?:string|null;avatarEmoji?:string|null};
export function ResultsWorkspace({roomId,memberId,refreshKey,player,initialGameId='',presentation='profile',identity,initialProfileTab='overview',onGamePayments}:{onGamePayments?:(id:string)=>void;player?:string;roomId:string;memberId:string;refreshKey:number;initialGameId?:string;presentation?:'profile'|'overview'|'history';identity?:ProfileIdentity;initialProfileTab?:ProfileSection}){
 const {s,palette}=useThemeStyles(styles);

 const [mode,setMode]=useState<'my'|'club'>(initialGameId||presentation==='history'?'club':'my'),[limit,setLimit]=useState(20),[period,setPeriod]=useState<ProfilePeriod>('all'),[reload,setReload]=useState(0),[clubLimit,setClubLimit]=useState(20);
 const [draftRange,setDraftRange]=useState<DateRange>({from:'',to:''}),[range,setRange]=useState<DateRange>({from:'',to:''});
 const periodLabel=period==='all'?'All time':period==='30'||period==='90'?period+' days':periodName(period);
 const [state,setState]=useState<{games:SavedGame[];leaders:Leader[];personal:{game:SavedGame;player:SavedPlayer}[];missing:number}|null>(null);
 const [profileTab,setProfileTab]=useState<ProfileSection>(initialProfileTab==='settlements'&&identity?.viewerId!==memberId&&!identity?.canReviewSettlements?'overview':initialProfileTab),[query,setQuery]=useState(''),[resultFilter,setResultFilter]=useState<'all'|'profit'|'loss'|'even'>('all'),[month,setMonth]=useState('');
 const isProfile=presentation==='profile'&&mode==='my',ownSettlements=!!identity&&identity.viewerId===memberId,canReviewSettlements=!!identity&&(ownSettlements||identity.canReviewSettlements===true);
 const [settlementGame,setSettlementGame]=useState(''),[profileReviewGame,setProfileReviewGame]=useState<{gameId:string;transferId:string}|null>(null);
 const [detailId,setDetailId]=useState(initialGameId),[detail,setDetail]=useState<SavedDetail|null>(null),[detailError,setDetailError]=useState('');
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[historyError,setHistoryError]=useState('');
 useEffect(()=>{
  let active=true;setLoading(true);setState(null);setError('');setHistoryError('');
  async function load(){
   try{
    const games=verifyGames(await getGames(roomId),roomId).filter(g=>g.status==='settled').sort((a,b)=>b.scheduled_at-a.scheduled_at);
    if(!active)return;
    if(mode==='club'){setState({games,leaders:[],personal:[],missing:0});return;}
    const leaders=await getLeaders(roomId);
    if(!active)return;
    if(!Array.isArray(leaders))throw Error('Room standings could not be verified.');
    const self=leaders.filter(p=>p.user_id===memberId);
    let personal:{game:SavedGame;player:SavedPlayer}[]=[],missing=0;
    if(self.length!==1){
     setHistoryError(self.length?'Linked history is ambiguous. Ask your host to review the account links.':'No linked results for this account. Ask your host to link any earlier records.');
    }else{
     try{
      const selection=personalGamesForPeriod(self[0],memberId,games,roomId,period,Date.now(),range);missing=selection.missing;
      const projected=await collectReportingPages(roomId,games,(offset,version)=>getReportPage(roomId,offset,version),()=>!active);
      if(!active)return;
      if(projected!==null){const byId=new Map(projected.map(g=>[g.id,g]));
       for(const game of selection.wanted){try{const saved=byId.get(game.id);if(!saved)throw Error('Saved result unavailable.');const player=personalResult({...game,players:saved.players},roomId,game.id,selection.refs.get(game.id));personal.push({game,player});}catch{missing++;}}
      }
      for(let i=0;projected===null&&i<selection.wanted.length;i+=4){
       if(!active)return;
       const batch=selection.wanted.slice(i,i+4);
       const saved=await Promise.allSettled(batch.map(g=>getSavedGame(g.id)));
       if(!active)return;
       saved.forEach((r,index)=>{
        const game=batch[index];
        try{if(r.status!=='fulfilled')throw Error();const player=personalResult(r.value,roomId,game.id,selection.refs.get(game.id));personal.push({game,player});}catch{missing++}
       });
      }
     }catch(e){setHistoryError(errorText(e))}
    }
    if(active)setState({games,leaders,personal,missing});
   }catch(e){if(active)setError(errorText(e))}
   finally{if(active)setLoading(false)}
  }
  void load();return()=>{active=false};
 },[roomId,memberId,mode,period,range,reload,refreshKey]);
 useEffect(()=>{
  let active=true;setDetail(null);setDetailError('');
  if(!detailId)return;
  getSavedGame(detailId).then(d=>verifyDetail(d,roomId,detailId)).then(d=>{if(active)setDetail(d)}).catch(e=>{if(active)setDetailError(errorText(e))});
  return()=>{active=false};
 },[roomId,detailId,reload,refreshKey]);
 function profileNavigate(value:ProfileSection){if(value==='settlements'&&!canReviewSettlements)return;setProfileReviewGame(null);setSettlementGame('');setProfileTab(value);setDetailId('');setDetail(null);setDetailError('');if(value==='history'){setQuery('');setResultFilter('all');setMonth('')}}
 function historyFilter(value:'all'|'profit'|'loss'|'even',key=''){profileNavigate('history');setResultFilter(value);setMonth(key)}
 function changeMode(value:'my'|'club'){if(value===mode)return;setMode(value);setDetailId('');setDetail(null);setState(null);setLoading(true);}
 const coverage=state&&mode==='my'?savedResultCoverage(state.games,state.leaders,roomId):null;
 const partial=coverage?.filter(g=>nativePeriodContains(g.scheduled_at,period,Date.now(),range)).length??null;
 const net=state?.personal.reduce((sum,r)=>sum+(r.player.net as number),0);
 const complete=!!state&&!historyError&&!state.missing;
 const verified=complete&&!!state?.personal.length;
 const rows=state?.personal||[];
 const sumRecords=(key:'buy_in_total'|'cashout'|'net',subset=rows)=>{
  if(!verified||!subset.length||subset.some(r=>!isCents(r.player[key])||(key==='buy_in_total'&&(r.player.buy_in_total!<0||r.player.buy_in_total===0&&!(r.player.buy_ins===0&&r.player.cashout===r.player.net)))||(key==='cashout'&&r.player.cashout!<0)))return null;
  const n=subset.reduce((n,r)=>n+(r.player[key] as number),0);return isCents(n)?n:null;
 };
 const financialTotal=(key:'buy_in_total'|'cashout')=>partial===0?currency(sumRecords(key)):'—';
 const [exportNote,setExportNote]=useState(''),[exportBusy,setExportBusy]=useState(false);
 const exportScope=JSON.stringify([roomId,memberId,period,range,refreshKey,reload,mode,profileTab,month,query,resultFilter]),exportCurrent=useRef(exportScope);exportCurrent.current=exportScope;
 useEffect(()=>{exportCurrent.current=exportScope;setExportNote('');setExportBusy(false);return()=>{exportCurrent.current=''}},[exportScope]);
 const positives=rows.filter(r=>(r.player.net as number)>0),losses=rows.filter(r=>(r.player.net as number)<0),evens=rows.filter(r=>r.player.net===0);
 const name=player||state?.leaders.find(l=>l.user_id===memberId)?.display_name||'My player information';
 const ranks=state?.leaders.filter(l=>!l.identity_review_required&&isCents(l.total_net)).slice().sort((a,b)=>b.total_net-a.total_net||b.games_played-a.games_played||a.display_name.localeCompare(b.display_name))||[];
 const rank=coverage?.length===0?(tiedRank(ranks,ranks.findIndex(l=>l.user_id===memberId),l=>l.total_net)??0):0;
 const monthOf=(g:SavedGame)=>{const d=v5CalendarDate(g.scheduled_at);return d.year+'-'+String(d.month+1).padStart(2,'0')};
 const monthTitle=(key:string)=>new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T00:00:00Z'));
 const filtered=rows.filter(r=>(!month||monthOf(r.game)===month)&&(!query.trim()||((r.game.location||'')+' '+savedDate(r.game.scheduled_at)).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))&&(resultFilter==='all'||(resultFilter==='profit'?(r.player.net as number)>0:resultFilter==='loss'?(r.player.net as number)<0:r.player.net===0)));
 async function exportResults(){if(exportBusy||!verified||partial!==0||!(presentation==='overview'||identity?.viewerId===memberId))return;setExportBusy(true);setExportNote('');try{const verify=async()=>{if(exportCurrent.current!==exportScope)throw Error('Report selection changed.');await verifiedPlayerAccess(memberId,roomId,memberId,await getMe(),await getRooms());if(exportCurrent.current!==exportScope)throw Error('Report selection changed.');};const selection=period==='Custom'?range.from+' to '+range.to+' (Brisbane)':periodLabel+' (Brisbane)';const selectedRows=isProfile&&profileTab==='history'?filtered:rows;const csv=personalResultsCsv(selectedRows.map(r=>({id:r.game.id,date:r.game.scheduled_at,venue:r.game.location||'',net:r.player.net as number,buyin:isCents(r.player.buy_in_total)&&r.player.buy_in_total!>=0&&(r.player.buy_in_total!>0||r.player.buy_ins===0&&r.player.cashout===r.player.net)?r.player.buy_in_total!:null,cashout:isCents(r.player.cashout)&&r.player.cashout!>=0?r.player.cashout!:null,historical:!!r.game.historical_import})),selection+(isProfile&&profileTab==='history'?' · '+resultFilter+(month?' · '+month:'')+(query.trim()?' · search applied':''):''));if(selectedRows.some(r=>r.game.event_id!==roomId)||!selectedRows.length)throw Error('No verified rows in this selection.');const result=await exportPersonalFile('pkr-my-results','csv',csv,verify);if(exportCurrent.current===exportScope)setExportNote(result)}catch(e){if(exportCurrent.current===exportScope)setExportNote(errorText(e))}finally{if(exportCurrent.current===exportScope)setExportBusy(false)}}
 const metric=(label:string,value:string,description:string,run:()=>void,tone?:number|null)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label+', '+value+', '+description} onPress={run} style={s.profileMetric}><Text style={s.v5Caption}>{label}</Text><Text style={[s.profileMetricValue,tone!=null&&{color:tone<0?palette.negative:tone>0?palette.positive:palette.ink}]}>{value}</Text><Text style={s.v5Caption}>{description}</Text></Pressable>;
 const amounts=(buy:unknown,cashout:unknown,net:unknown)=><View style={s.profileAmounts}><View><Text style={s.v5Caption}>Buy-ins</Text><Text style={s.profileMoney}>{currency(buy)}</Text></View><View><Text style={s.v5Caption}>Cash-out</Text><Text style={s.profileMoney}>{currency(cashout)}</Text></View><View><Text style={s.v5Caption}>Net</Text><Amount value={net} sign/></View></View>;
 const recordRows=(list:typeof rows)=><View style={s.v5List}>{list.map(r=><Pressable key={r.game.id} accessibilityRole="button" onPress={()=>setDetailId(r.game.id)} style={s.profileRecord}><View style={s.grow}><Text style={s.rowTitle}>{r.game.location||'Venue not recorded'}</Text><Small>{savedDate(r.game.scheduled_at)}</Small></View>{amounts(r.player.buy_in_total,r.player.cashout,r.player.net)}<V5NativeIcon name="chevron" size={16}/></Pressable>)}{!list.length&&<Small>No saved records for this selection.</Small>}</View>;
 return <>
  <View style={s.v5Section} testID="v5-native-results">
   {isProfile?<View style={s.profileBanner} testID="v5-native-profile">
    <View style={s.profileIdentity}><V5Avatar name={name} url={identity?.avatarUrl} linkedUrl={identity?.linkedAvatarUrl} emoji={identity?.avatarEmoji} large/><View style={s.grow}>{rank>0&&<Text style={s.profileRank}>Rank #{rank} · All-time</Text>}<Text accessibilityRole="header" style={s.profileName}>{name}</Text><Text style={s.v5SessionCaption}>{[identity?.role,identity?.club].filter(Boolean).join(' · ')||'Linked club records'}</Text></View></View>
    <View style={s.profileNet}><Text style={s.v5SessionCaption}>Recorded net result</Text><Text style={[s.profileNetValue,{color:verified&&isCents(net)?net<0?'#FF837D':net>0?'#47D6A1':'#F5F5EF':'#F5F5EF'}]}>{verified&&isCents(net)?currency(net,true):'—'}</Text><Text style={s.v5SessionCaption}>{periodLabel} · {state?rows.length+' verified games':'Checking saved records'}</Text></View>
   </View>:<V5Heading title={presentation==='history'?'Saved sessions':player?player+' · results':'My performance'} caption="Verified results from settled games."/>}
   {isProfile&&<V5SectionTabs<ProfileSection> label="Player profile sections" value={profileTab} options={[{id:'overview',label:'Overview'},{id:'history',label:'Game history'},{id:'financials',label:'Game totals'},...(canReviewSettlements?[{id:'settlements' as const,label:'Payments'}]:[])]} onChange={profileNavigate}/>}
   {presentation==='profile'&&mode==='club'&&<Action label="Return to player profile" secondary onPress={()=>changeMode('my')}/>}
   {mode==='my'&&(!isProfile||profileTab!=='settlements')&&<View style={s.profilePeriod}><Text style={s.v5Caption}>{periodLabel} · Linked saved records</Text><View style={s.wrap}>{(['30','90','all',...periodNames.filter(p=>p!=='All time'&&p!=='Custom')] as ProfilePeriod[]).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:period===value}} onPress={()=>{if(period!==value){setState(null);setLoading(true);setPeriod(value);setDetailId('');setMonth('');setLimit(20)}}} style={[s.v5Segment,period===value&&s.v5SegmentSelected]}><Text style={[s.v5TabText,period===value&&s.v5TabTextSelected]}>{value==='all'?'All time':value==='30'||value==='90'?value+' days':periodName(value)}</Text></Pressable>)}</View><Small>Custom inclusive dates (Brisbane)</Small><TextInput accessibilityLabel="Results from" placeholder="YYYY-MM-DD" value={draftRange.from} onChangeText={from=>setDraftRange(r=>({...r,from}))} style={s.v5Search}/><TextInput accessibilityLabel="Results to" placeholder="YYYY-MM-DD" value={draftRange.to} onChangeText={to=>setDraftRange(r=>({...r,to}))} style={s.v5Search}/><Action label="Apply custom dates" secondary disabled={!reportWindow('Custom',Date.now()/1000,draftRange)} onPress={()=>{setState(null);setLoading(true);setRange({...draftRange});setPeriod('Custom');setDetailId('');setMonth('');setLimit(20)}}/>{period==='Custom'&&<Small>Applied: {range.from} to {range.to}</Small>}</View>} 
   {isProfile&&profileTab==='settlements'&&canReviewSettlements?<><NativePlayerSettlements key={'profile-payments:'+roomId+':'+memberId+':'+identity!.viewerId} roomId={roomId} viewer={identity!.viewerId} playerId={memberId} revision={refreshKey} gameId={settlementGame||undefined} onClearGame={()=>setSettlementGame('')} onOpenGame={(gameId,transferId)=>setProfileReviewGame({gameId,transferId})}/>{ownSettlements&&!settlementGame&&<PaymentsWorkspace key={'own-payments:'+roomId+':'+memberId} roomId={roomId} memberId={memberId} refreshKey={refreshKey}/>}</>:loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:state&&<>
    {mode==='my'&&<>
     {!!historyError&&<Small>{historyError}</Small>}
     {partial!==null&&partial>0&&<Small>{partial} saved session(s) in this period have missing player results. Only saved amounts are shown; combined results may be incomplete.</Small>}
     {coverage===null&&<Small>Complete club result coverage could not be verified. Complete rankings are withheld.</Small>}
     {state.missing>0&&<Text accessibilityRole="alert" style={s.errorText}>{state.missing} linked game(s) could not be verified. The combined result is withheld.</Text>}
     {isProfile&&profileTab==='overview'?<>
      <View style={s.profileMetrics}>
       {metric('Games played',verified?String(rows.length):'—','Selected verified games',()=>historyFilter('all'))}
       {metric('Profitable games',verified?Math.round(positives.length/rows.length*100)+'%':'—',verified?positives.length+' positive games':'Not verified',()=>historyFilter('profit'))}
       {metric('Total buy-ins',financialTotal('buy_in_total'),'Saved buy-in records',()=>profileNavigate('financials'))}
       {metric('Total cash-outs',financialTotal('cashout'),'Saved cash-out records',()=>profileNavigate('financials'))}
       {metric('Average net / game',verified&&isCents(net)?currency(Math.round(net/rows.length),true):'—','Open game breakdown',()=>historyFilter('all'),net)}
       {metric('Biggest win',verified&&positives.length?currency(Math.max(...positives.map(r=>r.player.net as number)),true):'—','View positive records',()=>historyFilter('profit'),1)}
       {metric('Biggest loss',verified&&losses.length?currency(Math.min(...losses.map(r=>r.player.net as number)),true):'—','View negative records',()=>historyFilter('loss'),-1)}
       {metric('Break-even games',verified?String(evens.length):'—','Open matching records',()=>historyFilter('even'))}
      </View>
      <V5Performance rows={rows} complete={complete} title="Performance over time" onRecords={()=>historyFilter('all')} onGame={id=>{historyFilter('all');setDetailId(id)}}/>
      {identity&&(identity.viewerId===memberId||identity.canReviewSettlements)&&<NativeAttendanceHistory key={roomId+':'+identity.viewerId+':'+memberId} roomId={roomId} playerId={memberId} viewer={identity.viewerId}/>}
      <V5Heading title="Player activity" caption="Linked club records"/>
      <View style={s.v5List}>{[['Club membership',identity?.role||'Not recorded'],['Last played',rows[0]?savedDate(rows[0].game.scheduled_at):'Not verified'],['All-time games',rank>0&&isCents(ranks.find(l=>l.user_id===memberId)?.games_played)?String(ranks.find(l=>l.user_id===memberId)!.games_played):'Not verified'],['Selected profitable games',verified?String(positives.length):'—'],['Selected loss-making games',verified?String(losses.length):'—']].map(([label,value])=><View key={label} style={s.row}><Text style={[s.v5Caption,s.grow]}>{label}</Text><Text style={[s.rowTitle,{textAlign:'right',maxWidth:'62%'}]}>{value}</Text></View>)}</View>
      <View style={s.v5CalendarHead}><V5Heading title="Recent game records" caption="Select a session to inspect its saved figures"/><Pressable accessibilityRole="button" onPress={()=>historyFilter('all')} style={s.v5Link}><Text style={s.v5TabTextSelected}>All history ›</Text></Pressable></View>
      {recordRows(rows.slice(0,4))}
     </>:isProfile&&profileTab==='history'?<>
      <V5Heading title="Saved game history" caption={filtered.length+' matching saved records'}/>
      <TextInput accessibilityLabel="Search player games" placeholder="Search games or dates" placeholderTextColor={palette.muted} value={query} onChangeText={setQuery} style={s.v5Search}/>
      <View style={s.wrap}>{(['all','profit','loss','even'] as const).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:resultFilter===value}} onPress={()=>setResultFilter(value)} style={[s.v5Segment,resultFilter===value&&s.v5SegmentSelected]}><Text style={[s.v5TabText,resultFilter===value&&s.v5TabTextSelected]}>{({all:'All',profit:'Profitable',loss:'Losses',even:'Break-even'})[value]}</Text></Pressable>)}</View>
      {month&&<Action label={'Clear '+monthTitle(month)+' filter'} secondary onPress={()=>setMonth('')}/>}
      <View style={s.wrap}>{[5,10,20].map(n=><Pressable key={n} accessibilityRole="button" accessibilityState={{selected:limit===n}} onPress={()=>setLimit(n)} style={[s.v5Segment,limit===n&&s.v5SegmentSelected]}><Text style={[s.v5TabText,limit===n&&s.v5TabTextSelected]}>Last {n}</Text></Pressable>)}</View>
      {recordRows(filtered.slice(0,limit))}{filtered.length>limit&&<Action label="Show more saved records" secondary onPress={()=>setLimit(n=>n+20)}/>}
      <Action label="Club results" secondary onPress={()=>changeMode('club')}/>
     </>:isProfile&&profileTab==='financials'?<>
      <V5Heading title="Game totals" caption="Saved buy-ins and cash-outs, not payment transfers"/>
      <View style={s.profileMetrics}>{metric('Total buy-ins',financialTotal('buy_in_total'),'Saved entries',()=>historyFilter('all'))}{metric('Total cash-outs',financialTotal('cashout'),'Underlying sessions',()=>historyFilter('all'))}{metric('Net result',verified&&isCents(net)?currency(net,true):'—','Recorded settled results',()=>historyFilter('all'),net)}</View>
      <V5Heading title="Monthly statement" caption="Select a month for its game records"/>
      <View style={s.v5List}>{[...new Set(rows.map(r=>monthOf(r.game)))].map(key=>{const group=rows.filter(r=>monthOf(r.game)===key);return <Pressable key={key} accessibilityRole="button" onPress={()=>historyFilter('all',key)} style={s.profileRecord}><View style={s.grow}><Text style={s.rowTitle}>{monthTitle(key)}</Text><Small>{group.length} verified games</Small></View>{amounts(sumRecords('buy_in_total',group),sumRecords('cashout',group),sumRecords('net',group))}<V5NativeIcon name="chevron" size={16}/></Pressable>})}</View>
      <Small>Game results and payment transfers are different. A positive result does not establish that money has been received. Unverified amounts are not estimated.</Small>
     </>:<>
      <View style={s.stats}><Stat label="Verified games" value={String(rows.length)}/><Stat label="Recorded net" value={verified&&isCents(net)?currency(net,true):'—'}/></View>
      <View style={s.stats}><Stat label="Recorded buy-ins" value={financialTotal('buy_in_total')}/><Stat label="Recorded cash-outs" value={financialTotal('cashout')}/><Stat label="Profitable games" value={verified?String(positives.length):'—'}/><Stat label="Average per game" value={verified&&isCents(net)?currency(Math.round(net/rows.length),true):'—'}/></View>
      <V5Performance rows={rows} complete={complete} title="Your performance" onGame={setDetailId}/>
      {recordRows(rows.slice(0,limit))}{rows.length>limit&&<Action label="Show more saved records" secondary onPress={()=>setLimit(n=>n+20)}/>}
     </>}
     {complete&&rows.length>0&&<><V5Heading title="Monthly recorded appearances" caption="Saved results, not physical check-ins or invitation eligibility"/>{monthlyAppearances(rows.map(r=>({gameId:r.game.id,roomId:r.game.event_id,ownerId:memberId,date:r.game.scheduled_at,net:r.player.net as number}))).map(r=><View key={r.month} style={s.row}><Text style={[s.v5Caption,s.grow]}>{r.month}</Text><Text style={s.rowTitle}>{r.appearances} recorded</Text></View>)}<Small>Unknown eligibility and unanswered or cancelled invitations are not counted as absences.</Small></>}
     {(presentation==='overview'||identity?.viewerId===memberId)&&<><Action label="Export my results (CSV)" secondary disabled={exportBusy||!verified||partial!==0||isProfile&&profileTab==='history'&&!filtered.length} onPress={()=>void exportResults()}/>{exportNote&&<Small>{exportNote}</Small>}</>}
     {(presentation==='overview'||identity?.viewerId===memberId)&&<NativeCrossClub key={memberId+':'+roomId} viewer={memberId} period={period} range={range} revision={refreshKey+reload}/>}
     <Small>{resultSettlementNote}</Small><Small>Only account-linked saved records are counted. No automatic name matching.</Small>
    </>}
    {mode==='club'&&(state.games.length?state.games.slice(0,clubLimit).map(g=><Pressable key={g.id} accessibilityRole="button" onPress={()=>setDetailId(g.id)} style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{savedDate(g.scheduled_at)}</Text><Small>{g.location||'Venue not recorded'}{g.historical_import?' · Imported history':''}</Small></View><Text style={s.link}>View ›</Text></Pressable>):<Small>No completed games yet.</Small>)}
    {mode==='club'&&state.games.length>clubLimit&&<Action label="Show more saved games" secondary onPress={()=>setClubLimit(v=>v+20)}/>}
   </>}
  </View>
  {isProfile&&profileTab==='settlements'&&canReviewSettlements&&identity&&profileReviewGame&&<NativePaymentGameReview key={JSON.stringify([roomId,identity.viewerId,memberId,profileReviewGame])} roomId={roomId} memberId={identity.viewerId} gameId={profileReviewGame.gameId} transferId={profileReviewGame.transferId} playerId={memberId} manager={!ownSettlements} refreshKey={refreshKey} closeLabel="Back to settlements" onClose={()=>setProfileReviewGame(null)}/>}
  {!!detailId&&<Panel title={detail?savedDate(detail.scheduled_at):'Game details'} kicker="SAVED RECORD">
   <Action label="Close details" onPress={()=>{setDetailId('');setDetail(null);setDetailError('')}} secondary/>
   {detailError?<Failure message={detailError} retry={()=>setReload(x=>x+1)}/>:!detail?<Spinner/>:<>
    <NativeGameHub key={'saved-hub:'+roomId+':'+detail.id+':'+memberId} game={detail} viewerId={identity?.viewerId||memberId} refreshKey={refreshKey+reload} onRefresh={()=>setReload(v=>v+1)}/>
    <Small>{detail.location||'Venue not recorded'} · {detail.players.length} players</Small>
    {(detail.historical_import||detail.payment_history==='unverified')&&<Text style={s.notice}>Reviewed historical results. Payment evidence was not imported.</Text>}
    {detail.players.map(p=><View key={p.user_id} style={s.resultRow}>
     <View style={s.row}><Text style={[s.rowTitle,s.grow]}>{p.display_name}</Text><Amount value={p.net} sign/></View>
     <View style={s.stats}><Stat label="Buy-ins" value={String(p.buy_ins)}/><Stat label="Recorded in" value={currency(p.buy_in_total)}/><Stat label="Cash-out" value={currency(p.cashout)}/></View>
    </View>)}
    <Small>{resultSettlementNote}</Small>{onGamePayments&&<Action label="Open payment records for this game" secondary onPress={()=>onGamePayments(detail.id)}/>} {isProfile&&canReviewSettlements&&<Action label="Review settlements for this game" secondary onPress={()=>{const id=detail.id;profileNavigate('settlements');setSettlementGame(id)}}/>}<Small>These are stored results. Missing fields are not estimated.</Small>
   </>}
  </Panel>}
 </>;
}

const paymentSections:readonly {id:PaymentSection;label:string}[]=[{id:'outstanding',label:'Outstanding'},{id:'confirmations',label:'Confirmations'},{id:'history',label:'History'},{id:'reconciliation',label:'Reconciliation'}];
const paymentHeading=(section:PaymentSection)=>section==='outstanding'?'Outstanding payments':section==='confirmations'?'Awaiting confirmation':section==='history'?'Payment history':'Club settlement records';
function NativePaymentFilters({section,scope,filters,onChange,disabled}:{section:PaymentSection;scope:'mine'|'club';filters:Filters;onChange:(f:Filters)=>void;disabled:boolean}){
 const {s,palette}=useThemeStyles(styles),[expanded,setExpanded]=useState(false);
 const statusOptions:Filters['status'][]=paymentFilterOptions(section);
 return <View style={s.paymentFilters}>
  <TextInput accessibilityLabel="Search payment player" editable={!disabled} value={filters.search} onChangeText={search=>onChange({...filters,search})} placeholder="Search player" placeholderTextColor={palette.muted} style={s.v5Search}/>
  <Action label={expanded?'Hide filters':'Filters & game dates'} disabled={disabled} secondary onPress={()=>setExpanded(v=>!v)}/>
  {expanded&&<>
   {scope==='mine'&&(section==='outstanding'||section==='confirmations')&&<><Small>Direction</Small><View style={s.wrap}>{(['all','pay','receive'] as const).map(direction=><Pressable key={direction} disabled={disabled} accessibilityRole="button" accessibilityState={{selected:filters.direction===direction,disabled}} style={[s.v5Segment,filters.direction===direction&&s.v5SegmentSelected]} onPress={()=>onChange({...filters,direction})}><Text style={s.v5TabText}>{direction==='all'?'All':direction==='pay'?'To pay':'To receive'}</Text></Pressable>)}</View></>}
   {section!=='confirmations'&&<><Small>Status</Small><View style={s.wrap}>{statusOptions.map(status=><Pressable key={status} disabled={disabled} accessibilityRole="button" accessibilityState={{selected:validPaymentFilter(section,filters.status)===status,disabled}} style={[s.v5Segment,filters.status===status&&s.v5SegmentSelected]} onPress={()=>onChange({...filters,status})}><Text style={s.v5TabText}>{status==='all'?'All records':paymentStatus(status)}</Text></Pressable>)}</View></>}
   <Small>Game dates (YYYY-MM-DD)</Small>
   <TextInput accessibilityLabel="Game date from" editable={!disabled} value={filters.from} onChangeText={from=>onChange({...filters,from})} placeholder="From · YYYY-MM-DD" placeholderTextColor={palette.muted} style={s.v5Search}/>
   <TextInput accessibilityLabel="Game date to" editable={!disabled} value={filters.to} onChangeText={to=>onChange({...filters,to})} placeholder="To · YYYY-MM-DD" placeholderTextColor={palette.muted} style={s.v5Search}/>
   {!validDates(filters.from,filters.to)&&<Text accessibilityRole="alert" style={s.notice}>Enter valid dates, with the start on or before the end.</Text>}
  </>}
  <Action label="Clear filters" secondary disabled={disabled} onPress={()=>onChange(initialFilters(section))}/>
 </View>;
}
function NativePaymentMetric({label,value,partial,onPress,disabled,tone}:{label:string;value:number;partial:boolean;onPress:()=>void;disabled:boolean;tone?:'loss'|'gain'}){
 const {s,palette}=useThemeStyles(styles);
 return <Pressable accessibilityRole="button" accessibilityLabel={'View underlying records: '+label} disabled={disabled} onPress={onPress} style={s.profileMetric}><Text style={s.v5Caption}>{label}</Text><Text style={[s.profileMetricValue,tone==='loss'?{color:palette.negative}:tone==='gain'?{color:palette.positive}:null]}>{partial?'—':currency(value)}</Text><Small>View records ›</Small></Pressable>;
}

function NativePaymentHistoryPanel(scope:PaymentHistoryScope){return <><NativePaymentTimeline {...scope}/><NativeReminderHistory {...scope}/></>}
function NativePaymentTimeline(scope:PaymentHistoryScope){
 const {s}=useThemeStyles(styles);
 const key=JSON.stringify([scope.roomId,scope.gameId,scope.transferId,scope.memberId]),current=useRef(key);current.current=key;
 const sequence=useRef(0),lock=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[data,setData]=useState<PaymentHistoryPage|null>(null),[dataKey,setDataKey]=useState('');
 useEffect(()=>{sequence.current++;lock.current=false;setOpen(false);setBusy(false);setError('');setData(null);setDataKey('');return()=>{sequence.current++;lock.current=false}},[key]);
 async function read(append=false){
  if(lock.current)return;const old=append&&dataKey===key?data:null;if(append&&!old?.next_cursor)return;
  const id=++sequence.current;lock.current=true;setOpen(true);setBusy(true);setError('');if(!append){setData(null);setDataKey('')}
  const active=()=>sequence.current===id&&current.current===key;
  try{
   if((await getMe()).id!==scope.memberId||!active())throw Error('The original account changed.');
   const page=verifyPaymentHistory(await getPaymentHistory(scope.gameId,scope.transferId,old?.next_cursor??undefined),scope);
   if((await getMe()).id!==scope.memberId||!active())return;
   setData(old?mergePaymentHistoryPages(old,page):page);setDataKey(key);
  }catch(e){if(active()){setData(null);setDataKey('');setError(errorText(e))}}
  finally{if(active()){lock.current=false;setBusy(false)}}
 }
 const visible=dataKey===key?data:null;
 if(!open)return <Action label="View payment timeline" secondary disabled={busy} onPress={()=>void read()}/>;
 return <View style={s.paymentFilters}><Text style={s.rowTitle}>Recorded payment timeline</Text><Small>Saved status changes only. Not bank receipt evidence.</Small>
  {busy&&<Spinner/>}{error&&<Text accessibilityRole="alert" style={s.notice}>{error}</Text>}
  {visible&&<><Small>Current saved status: {paymentStateLabel(visible.current_status)}</Small>
   {(!visible.metadata_enabled||visible.missing_details)&&<Small>Some actor roles or reasons were not recorded. Missing information is not inferred.</Small>}
   {visible.history_may_be_incomplete&&<Small>Older or unrecorded changes may be missing. An empty timeline does not prove receipt.</Small>}
   {visible.events.map(e=><View key={e.id} style={s.transfer}><Text style={s.rowTitle}>{historyAction(e.action)}</Text><Small>{new Date(e.created_at*1000).toLocaleString('en-AU',{timeZone:'Australia/Brisbane'})} (Brisbane)</Small><Small>{historyActor(e)}</Small><Small>{e.previous_status?paymentStateLabel(e.previous_status):'Previous status not recorded'} → {e.new_status?paymentStateLabel(e.new_status):'New status not recorded'}</Small><Small>Reason: {e.reason||'Not recorded'}</Small></View>)}
   {!visible.events.length&&<Small>No recorded status-change events.</Small>}{visible.next_cursor&&!visible.history_revision&&<Small>More historical events exist, but this server cannot verify a combined timeline. Refresh after the service is updated.</Small>}{visible.next_cursor&&visible.history_revision&&<Action label="Load more history" secondary disabled={busy} onPress={()=>void read(true)}/>}</>}
  <Action label="Refresh history" secondary disabled={busy} onPress={()=>void read()}/><Action label="Close history" secondary disabled={busy} onPress={()=>{setOpen(false);setData(null);setDataKey('');setError('')}}/>
 </View>;
}

function NativeReminderHistory(scope:PaymentHistoryScope){
 const {s}=useThemeStyles(styles),key=JSON.stringify([scope.roomId,scope.gameId,scope.transferId,scope.memberId]),current=useRef(key);current.current=key;
 const sequence=useRef(0),lock=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[data,setData]=useState<{key:string;report:ReminderReport}|null>(null);
 useEffect(()=>{sequence.current++;lock.current=false;setOpen(false);setBusy(false);setError('');setData(null);return()=>{sequence.current++;lock.current=false}},[key]);
 async function read(){
  if(lock.current)return;lock.current=true;const id=++sequence.current;
  const active=()=>sequence.current===id&&current.current===key;
  setOpen(true);setBusy(true);setError('');setData(null);
  try{
   if((await getMe()).id!==scope.memberId||!active())throw Error('The original account changed.');
   const report=verifyReminderReport(await getPaymentReminderHistory(scope.gameId,scope.transferId),scope);
   if((await getMe()).id!==scope.memberId||!active())return;
   setData({key,report});
  }catch(e){if(active())setError(errorText(e))}
  finally{if(active()){lock.current=false;setBusy(false)}}
 }
 if(!open)return <Action label="View reminder history" secondary disabled={busy} onPress={()=>void read()}/>;
 return <View style={s.paymentFilters}><Text style={s.rowTitle}>Payment reminder history</Text>{busy&&<Spinner/>}{error&&<Text accessibilityRole="alert" style={s.notice}>{error}</Text>}{data?.key===key&&reminderSummary(data.report).map((text,i)=><Small key={i}>{text}</Small>)}<Action label="Refresh reminder history" secondary disabled={busy} onPress={()=>void read()}/><Action label="Close reminder history" secondary disabled={busy} onPress={()=>{setOpen(false);setData(null);setError('')}}/></View>;
}

function NativePaymentGameReview({roomId,memberId,gameId,manager,refreshKey,onClose,closeLabel='Back to payments',transferId,playerId}:{roomId:string;memberId:string;gameId:string;manager:boolean;refreshKey:number;onClose:()=>void;closeLabel?:string;transferId?:string;playerId?:string}){
 const {s,palette}=useThemeStyles(styles),[detail,setDetail]=useState<SavedDetail|null>(null),[transfer,setTransfer]=useState<SavedTransfer|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let active=true;setDetail(null);setTransfer(null);setError('');
  const access=async()=>{const [person,room]=await Promise.all([getMe(),getRoomDetail(roomId)]);const membership=room.members.filter(m=>m.id===memberId);if(person.id!==memberId||room.id!==roomId||membership.length!==1||!['host','cohost','member'].includes(membership[0].role)||manager&&!['host','cohost'].includes(membership[0].role)||playerId&&playerId!==memberId&&!manager)throw Error('Game access could not be verified.');return membership[0].role};
  void(async()=>{const role=await access();if(!active)return;const game=verifyDetail(await getSavedGame(gameId),roomId,gameId);let exact:SavedTransfer|null=null;
   if(transferId){if(!playerId)throw Error('Selected transfer is unavailable.');const ledger=personalLedger(await getRoomLedger(roomId),roomId,playerId);exact=exactProfileTransfer(ledger.items,roomId,gameId,transferId,playerId);if(!exact)throw Error('Selected transfer is not available in your authorised records.');}
   if(!active)return;if(await access()!==role)throw Error('Club access changed. Reopen the saved game.');if(active){setTransfer(exact);setDetail(game)}
  })().catch(e=>{if(active)setError(errorText(e))});
  return()=>{active=false};
 },[roomId,memberId,gameId,manager,transferId,playerId,refreshKey,retry]);
 return <Modal visible animationType="slide" onRequestClose={onClose}><SafeAreaView style={[s.grow,{backgroundColor:palette.bg}]} accessibilityViewIsModal><ScrollView contentContainerStyle={{padding:16,paddingBottom:32,gap:12}}>
  <Action label={closeLabel} secondary onPress={onClose}/>
  {error?<Failure message={error} retry={()=>setRetry(n=>n+1)}/>:detail?<>{transfer&&<Panel title="Selected saved transfer"><Text style={s.rowTitle}>{transfer.from_name} → {transfer.to_name}</Text><Amount value={transfer.amount}/><Small>{paymentStateLabel(transfer.status)} · Game {gameId} · Transfer {transfer.id}</Small><Small>Original payment record, read-only. No money is transferred here.</Small><NativePaymentHistoryPanel roomId={roomId} memberId={memberId} gameId={gameId} transferId={transfer.id}/></Panel>}<NativeGameHub game={detail} viewerId={memberId} refreshKey={refreshKey+retry} onRefresh={()=>setRetry(n=>n+1)}/><Panel title="Original saved results"><Small>{detail.location||'Venue not recorded'} · {detail.players.length} players</Small>{(detail.historical_import||detail.payment_history==='unverified')&&<Text style={s.notice}>Reviewed historical results. Payment evidence was not imported.</Text>}{detail.players.map(player=><View key={player.user_id} style={s.resultRow}><View style={s.row}><Text style={[s.rowTitle,s.grow]}>{player.display_name}</Text><Amount value={player.net} sign/></View><View style={s.stats}><Stat label="Buy-ins" value={String(player.buy_ins)}/><Stat label="Recorded in" value={currency(player.buy_in_total)}/><Stat label="Cash-out" value={currency(player.cashout)}/></View></View>)}<Small>{resultSettlementNote}</Small><Small>These are stored results. Missing fields are not estimated.</Small></Panel></>:<Spinner/>}
 </ScrollView></SafeAreaView></Modal>;
}

export function PaymentsWorkspace({roomId,memberId,refreshKey,initialTarget,initialGameId='',onClearGame}:{roomId:string;memberId:string;refreshKey:number;onReviewGame?:(id:string)=>void;initialTarget?:HomePaymentTarget;initialGameId?:string;onClearGame?:(id:string)=>void}){
 const destination=initialGameId?{section:'history' as const,direction:'all' as const}:homePaymentDestination(initialTarget);
 const [gameFilter,setGameFilter]=useState(initialGameId),[reviewGame,setReviewGame]=useState('');
 const {s,palette}=useThemeStyles(styles);
 type Projection=ReturnType<typeof personalLedger>&{games:SavedGame[]};
 const [data,setData]=useState<Projection|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [section,setSection]=useState<PaymentSection>(destination.section),[filters,setFilters]=useState<Filters>({...initialFilters(destination.section),...(initialGameId?{status:'all' as const}:{}),direction:destination.direction}),[limit,setLimit]=useState(20);
 const [controls,setControls]=useState<Record<string,'enabled'|'not_started'|'unavailable'>>({});
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  let active=true;setData(null);setLoading(true);setError('');setControls({});
  getRoomLedger(roomId).then(r=>({...personalLedger(r,roomId,memberId),games:r.games})).then(async p=>{
   if(!active)return;setData(p);setLoading(false);
   const ids=[...new Set(p.items.filter(r=>isOpen(r.transfer.status)).map(r=>r.game.id))];
   for(let i=0;i<ids.length;i+=4){if(!active)return;const batch=ids.slice(i,i+4),results=await Promise.allSettled(batch.map(getSettlementControl));if(!active)return;
    setControls(previous=>{const next={...previous};results.forEach((result,index)=>{next[batch[index]]=result.status==='fulfilled'&&result.value.game_id===batch[index]&&typeof result.value.enabled==='boolean'?result.value.enabled?'enabled':'not_started':'unavailable';});return next;});}
  }).catch(e=>{if(active)setError(errorText(e))}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[roomId,memberId,refreshKey,reload]);
 function navigate(next:PaymentSection,status?:Filters['status'],direction?:Filters['direction']){
  if(lock.current||next==='reconciliation')return;setSection(next);setFilters({...initialFilters(next),...(status?{status}:{}),...(direction?{direction}:{})});setLimit(20);
 }
 function changeFilters(f:Filters){if(!lock.current){setFilters(f);setLimit(20);}}
 async function perform(expected:Projection['items'][number],action:PaymentAction){
  if(lock.current||!alive.current)return;
  const id=expected.transfer.id,gameId=expected.game.id;
  lock.current=true;setBusy(true);setNotice('');
  try{
   const [records,control]=await Promise.all([getRoomLedger(roomId),getSettlementControl(gameId)]);
   if(!alive.current)return;
   const projection=personalLedger(records,roomId,memberId),row=projection.items.find(r=>r.transfer.id===id&&r.game.id===gameId);
   if(!row||control.game_id!==gameId||row.transfer.amount!==expected.transfer.amount||row.transfer.status!==expected.transfer.status||row.transfer.from!==expected.transfer.from||row.transfer.to!==expected.transfer.to||!paymentAction(row.transfer,memberId,control.enabled).includes(action))throw Error('This payment is not available for that action. Refresh or ask your host.');
   const result=await respondToPayment(gameId,id,action,paymentReview(expected.game,expected.transfer)).catch(e=>{
    if(e instanceof UnconfirmedWrite)return null;
    throw e;
   });
   if(!alive.current)return;
   const updated=await getRoomLedger(roomId).catch(()=>{throw Error('Could not verify the payment update. Refresh before trying again.')});
   verifyPaymentUpdate(row.transfer,action,memberId,result,updated,roomId);
   if(alive.current)setNotice('Payment status recorded. No money was transferred by PKR.');
  }catch(e){if(alive.current)setNotice(errorText(e))}
  finally{lock.current=false;if(alive.current){setBusy(false);setReload(n=>n+1)}}
 }
 function confirm(row:Projection['items'][number],action:PaymentAction){
  if(busy||controls[row.game.id]!=='enabled')return;
  const title=action==='sent'?'Confirm money already sent':action==='received'?'Confirm money actually received':'Report money not received';
  Alert.alert(title,currency(row.transfer.amount)+' · '+row.counterparty+'. This updates the PKR record only. It does not transfer funds.',[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:()=>void perform(row,action)}]);
 }
 
 const scoped=nativePaymentSummary(data?.items||[],data?.games||[],roomId,gameFilter,memberId),summary=scoped.projection,partial=!data||scoped.partial;
 const visible=nativePaymentRows(scoped.rows,memberId,'mine',section,filters);
 return <View style={s.v5Section} testID="v5-native-payments">
  <Small>Settlement records and confirmations · AUD</Small>
  {gameFilter&&<View><Text style={s.rowTitle}>{scoped.game?.location||'Selected saved game'}</Text><Small>{loading?'Checking selected game…':scoped.game?'Showing this game’s saved records and amounts only.':'Selected game is not available in your authorised records.'}</Small><Action label="Show all club games" secondary disabled={busy} onPress={()=>{onClearGame?.(gameFilter);setGameFilter('');setLimit(20)}}/></View>}
  {reviewGame&&<NativePaymentGameReview key={roomId+':'+memberId+':'+reviewGame} roomId={roomId} memberId={memberId} gameId={reviewGame} manager={false} refreshKey={refreshKey} onClose={()=>setReviewGame('')}/>}

  {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(n=>n+1)}/>:data&&<>
   <V5SectionTabs<PaymentSection> label="Payment sections" value={section} options={paymentSections.filter(t=>t.id!=='reconciliation')} disabled={busy} onChange={navigate}/>
   <View style={s.profileMetrics}>
    {section==='outstanding'&&<><NativePaymentMetric label="You owe" value={summary?.payable??0} partial={partial} tone="loss" disabled={busy} onPress={()=>navigate('outstanding','all','pay')}/><NativePaymentMetric label="You’re owed" value={summary?.receivable??0} partial={partial} tone="gain" disabled={busy} onPress={()=>navigate('outstanding','all','receive')}/></>}
    {section==='confirmations'&&<NativePaymentMetric label="Awaiting confirmation" value={summary?.confirmation??0} partial={partial} disabled={busy} onPress={()=>navigate('confirmations')}/>}
    {section==='history'&&<NativePaymentMetric label="Recorded paid" value={summary?.paid??0} partial={partial} disabled={busy} onPress={()=>navigate('history','paid')}/>}
   </View>
   {section==='outstanding'&&<><Small>{partial?'Reported non-receipt count is unavailable.':(summary?.disputedCount??0)+' reported non-receipt record(s), included in amounts awaiting payment.'} Confirmations are separate.</Small><View style={s.profileMetrics}><Action label="Reset filters" secondary disabled={busy} onPress={()=>navigate('outstanding')}/><Action label="Review non-receipt" secondary disabled={busy} onPress={()=>navigate('outstanding','not_received')}/></View></>}
   {partial&&<Text style={s.notice}>Selected payment evidence is incomplete or unavailable. Totals are withheld until the records are verified.</Text>}
   <V5Heading title={paymentHeading(section)} caption={visible.length+' saved records'}/>
   <NativePaymentFilters section={section} scope="mine" filters={filters} onChange={changeFilters} disabled={busy}/>
   <NativePaymentExport key={JSON.stringify([roomId,memberId,section,filters,gameFilter,refreshKey,reload])} selection={{roomId,viewer:memberId,scope:'mine',section,filters,gameId:gameFilter}} rows={visible} disabled={busy||loading||!!error}/>
   {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}
   {!visible.length&&<Small>{partial?'No matching verified transfers. Historical evidence may be incomplete.':'No matching saved payment records.'}</Small>}
   <View style={s.v5List}>{visible.slice(0,limit).map(row=><View style={s.transfer} key={rowKey(row)}>
    <View style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{row.direction==='pay'?'To ':'From '}{row.counterparty}</Text><Small>{savedDate(row.game.scheduled_at)}</Small></View><Text style={[s.amount,{color:savedPaymentTone('mine',memberId,row.transfer)==='loss'?palette.negative:savedPaymentTone('mine',memberId,row.transfer)==='gain'?palette.positive:palette.ink}]}>{currency(row.transfer.amount)}</Text></View>
    <Small>{row.transfer.from_name} → {row.transfer.to_name}</Small><Text style={s.status}>{paymentStatus(row.transfer.status)}</Text>{row.transfer.status==='not_received'&&<Small>Review actual receipt with the other player before updating.</Small>}
    {paymentAgeLabel(row.game,row.transfer)&&<Small>{paymentAgeLabel(row.game,row.transfer)}</Small>}
    {row.transfer.status==='paid'&&typeof row.transfer.paid_at==='number'&&row.transfer.paid_at>0&&<Small>Recorded {savedDate(row.transfer.paid_at)}</Small>}
    {row.transfer.status==='legacy'&&<Small>Historical evidence requires host review.</Small>}
    {isOpen(row.transfer.status)&&controls[row.game.id]!=='enabled'&&<Small>{controls[row.game.id]==='not_started'?'The host has not started confirmations.':controls[row.game.id]==='unavailable'?'Confirmation controls unavailable. Refresh or review the game.':'Checking payment confirmation controls…'}</Small>}
    {row.direction==='pay'&&row.transfer.status==='payer_claimed'&&<Small>Waiting for the recipient to confirm receipt.</Small>}
    {paymentAction(row.transfer,memberId,controls[row.game.id]==='enabled').map(a=><Action key={a} secondary disabled={busy} label={a==='sent'?'Mark as sent':a==='received'?'Confirm received':'Not received'} onPress={()=>confirm(row,a)}/>)}
    <NativePaymentHistoryPanel key={roomId+':'+memberId+':'+rowKey(row)+':'+row.transfer.status} roomId={roomId} memberId={memberId} gameId={row.game.id} transferId={row.transfer.id}/>
    <Action label="View game" secondary disabled={busy} onPress={()=>setReviewGame(row.game.id)}/>
   </View>)}</View>
   {visible.length>limit&&<Action label={'Show more records · '+(visible.length-limit)+' remaining'} secondary disabled={busy} onPress={()=>setLimit(n=>n+20)}/>}
   <Action label="Refresh payment records" secondary disabled={busy} onPress={()=>setReload(n=>n+1)}/>
   <Small>PKR records settlement status only. Verify the actual payment before confirming.</Small>
  </>}
 </View>;
}


export function V5ClubPayments({roomId,memberId,refreshKey,onReviewGame,initialGameId='',onClearGame}:{roomId:string;memberId:string;refreshKey:number;onReviewGame:(id:string)=>void;initialGameId?:string;onClearGame?:(id:string)=>void}){
 const [gameFilter,setGameFilter]=useState(initialGameId),[reviewGame,setReviewGame]=useState('');
 const {s,palette}=useThemeStyles(styles);
 const [data,setData]=useState<(ReturnType<typeof verifiedManagerLedger>&{games:SavedGame[]})|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
 const initialSection:PaymentSection=initialGameId?'reconciliation':'outstanding';
 const [section,setSection]=useState<PaymentSection>(initialSection),[filters,setFilters]=useState<Filters>(initialFilters(initialSection)),[limit,setLimit]=useState(20);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[selection,setSelection]=useState<string[]>([]),[balancesOpen,setBalancesOpen]=useState(false);
 const [historical,setHistorical]=useState<SavedGame[]>([]);
 const [reconcileGames,setReconcileGames]=useState<SavedGame[]>([]),[reconcileOpen,setReconcileOpen]=useState(false),[reconcileReport,setReconcileReport]=useState<SavedReconciliation|null>(null),[reconcileError,setReconcileError]=useState(''),[reconcileBusy,setReconcileBusy]=useState(false);
 const reconcileRequest=useRef(0);
 useEffect(()=>{reconcileRequest.current++;setReconcileGames([]);setReconcileOpen(false);setReconcileReport(null);setReconcileError('');setReconcileBusy(false);return()=>{reconcileRequest.current++}},[roomId,memberId]);
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 type Row=ReturnType<typeof verifiedManagerLedger>['items'][number];
 const [review,setReview]=useState<{rows:Row[];status:'owed'|'paid'|'not_received';bulk:boolean;quick:boolean;scope:string;excluded?:number}|null>(null),[reason,setReason]=useState('');
 const reviewScope=roomId+':'+memberId;
 const [reminderDraft,setReminderDraft]=useState<{row:Row;value:PaymentDraft;scope:string}|null>(null),[reminderConfirmed,setReminderConfirmed]=useState(false);
 const reminderScope=JSON.stringify([roomId,memberId,gameFilter,section,filters,refreshKey,reload]);const reminderCurrent=useRef(reminderScope);reminderCurrent.current=reminderScope;
 useEffect(()=>{setReminderDraft(null);setReminderConfirmed(false)},[reminderScope]);
 useEffect(()=>{setReview(null);setReason('')},[reviewScope]);
 function navigate(next:PaymentSection,status?:Filters['status']){
  if(lock.current)return;setSection(next);setFilters({...initialFilters(next),...(status?{status}:{})});setLimit(20);setSelection([]);
 }
 function changeFilters(f:Filters){if(!lock.current){setFilters(f);setLimit(20);setSelection([]);}}
 async function verifiedRoster(){
  const [identity,roster]=await Promise.all([getMe(),getRoomDetail(roomId)]);
  if(identity.id!==memberId||roster.id!==roomId||!Array.isArray(roster.members)||
   !roster.members.some(m=>m.id===memberId&&['host','cohost'].includes(m.role)))throw Error('Verified host or co-host access is required.');
  return roster;
 }
 async function inspectSettlement(game:SavedGame){
  if(lock.current||reconcileBusy)return;
  const request=++reconcileRequest.current;setReconcileBusy(true);setReconcileReport(null);setReconcileError('');
  const active=()=>alive.current&&reconcileRequest.current===request;
  try{
   await verifiedRoster();
   const [saved,ledger]=await Promise.all([getSavedGame(game.id).catch(()=>null),getRoomLedger(roomId)]);
   const roster=await verifiedRoster();verifiedManagerLedger(ledger,roomId,memberId,roster);
   const current=ledger.games.find(g=>g.id===game.id&&g.results_token===game.results_token&&g.scheduled_at===game.scheduled_at);
   const same=saved&&current&&saved.results_token===game.results_token&&saved.scheduled_at===game.scheduled_at?saved:null;
   if(active())setReconcileReport(reconcileSavedGame(same,roomId,game.id,current?ledger.transfers.filter(t=>t.game_id===game.id):null));
  }catch(e){if(active())setReconcileError(errorText(e))}
  finally{if(active())setReconcileBusy(false)}
 }
 async function confirmPaid(expected:Row,reason:string){
  if(lock.current||!alive.current||!validCorrectionReason(reason))return;
  lock.current=true;setBusy(true);setNotice('');
  try{
   await verifiedRoster();
   const ledger=await getRoomLedger(roomId),roster=await verifiedRoster();
   const current=managerPaidCandidate(expected,ledger,roomId,memberId,roster);
   // Retain the ordinary participant acknowledgement whenever it is available.
   if(current.transfer.from===memberId||current.transfer.to===memberId){
    const control=await getSettlementControl(current.game.id);
    if(control.game_id!==current.game.id||control.can_manage!==true||typeof control.enabled!=='boolean')
     throw Error('Refresh the saved payment permissions.');
    if(paymentAction(current.transfer,memberId,control.enabled).length)
     throw Error('Use My records to confirm your own payment or receipt.');
   }
   if(!alive.current)return;
   const response=await recordManagerPaid(current.game.id,current.transfer.id,reason.trim(),paymentReview(expected.game,expected.transfer)).catch(e=>{
    if(e instanceof UnconfirmedWrite)return null;
    throw e;
   });
   if(!alive.current)return;
   const saved=await getRoomLedger(roomId),fresh=await verifiedRoster();
   verifyManagerPaid(current,response,saved,roomId,memberId,fresh);
   if(alive.current)setNotice('The saved transfer is recorded as paid. PKR did not transfer funds.');
  }catch(e){if(alive.current)setNotice(errorText(e))}
  finally{lock.current=false;if(alive.current){setBusy(false);setReload(n=>n+1)}}
 }
 function reviewPaid(row:Row){
  if(busy||!canRecordManagerPaid(row))return;
  setReason('');setReview({rows:[row],status:'paid',bulk:false,quick:true,scope:reviewScope});
 }
 
 async function correctStatus(expected:Row[],status:'owed'|'paid'|'not_received',bulk:boolean,reason:string){
  if(lock.current||!alive.current||!expected.length||!validCorrectionReason(reason))return;
  lock.current=true;setBusy(true);setNotice('');let attempted=false;
  try{
   const roster=await verifiedRoster(),initial=verifiedManagerLedger(await getRoomLedger(roomId),roomId,memberId,roster);
   const rows=expected.map(before=>{const row=initial.items.find(r=>rowKey(r)===rowKey(before));if(!row||!samePayment(before,row)||!eligibleCorrection(row)||row.transfer.status===status)throw Error('A selected record changed. Refresh before correcting it.');return row;});
   if(!alive.current)return;
   if(bulk){
    if(status==='not_received')throw Error('Bulk correction supports paid or unpaid only.');
    const groups=new Map<string,string[]>();for(const row of rows){const ids=groups.get(row.game.id)||[];ids.push(row.transfer.id);groups.set(row.game.id,ids);}
    for(const [id,ids] of groups){for(let offset=0;offset<ids.length;offset+=100){if(!alive.current)throw Error('Screen changed during update.');attempted=true;const batch=ids.slice(offset,offset+100),result=await bulkManagerPaymentStatus(id,batch,status,reason.trim(),batch.map(tid=>{const original=expected.find(r=>r.game.id===id&&r.transfer.id===tid);return original?paymentReview(original.game,original.transfer):undefined}));if(result.ok!==true||result.status!==status||result.updated!==batch.length)throw Error('Bulk correction may be incomplete.');}}
   }else{attempted=true;const result=await recordManagerPaymentStatus(rows[0].game.id,rows[0].transfer.id,status,reason.trim(),paymentReview(expected[0].game,expected[0].transfer));if(result.ok!==true||result.status!==status)throw Error('The response could not be verified.');}
   const fresh=await verifiedRoster(),savedLedger=await getRoomLedger(roomId),saved=verifiedManagerLedger(savedLedger,roomId,memberId,fresh);
   if(rows.some(row=>!saved.items.some(item=>samePayment(row,item,status)&&(status==='paid'?typeof item.transfer.paid_at==='number'&&item.transfer.paid_at>0:item.transfer.paid_at==null))))throw Error('Saved correction could not be verified.');
   if(alive.current){setData({...saved,games:savedLedger.games});setNotice('Verified saved status for '+rows.length+' record(s).');setSelection([]);}
  }catch(e){if(alive.current){setNotice(errorText(e)+(attempted?' Review latest records before retrying; some changes may have been applied.':''));setSelection([]);}}
  finally{lock.current=false;if(alive.current){setBusy(false);setReload(n=>n+1)}}
 }
 function confirmCorrection(rows:Row[],status:'owed'|'paid'|'not_received',bulk=false){
  if(busy||!rows.length)return;
  setReason('');setReview({rows,status,bulk,quick:false,scope:reviewScope,excluded:bulk?selectedView.selected.length-rows.length:0});
 }
 async function prepareReminder(expected:Row):Promise<PaymentDraft>{
  if(!eligibleCorrection(expected)||!isOpen(expected.transfer.status))throw Error('This payment is no longer outstanding.');
  const roster=await verifiedRoster(),[ledger,detail,contacts]=await Promise.all([getRoomLedger(roomId),getSavedGame(expected.game.id),getPrivatePaymentContacts(roomId).catch(()=>({contacts:[]}))]);
  const checked=verifiedManagerLedger(ledger,roomId,memberId,roster),row=checked.items.find(r=>rowKey(r)===rowKey(expected));
  if(!row||!samePayment(expected,row)||row.transfer.paid_at!==expected.transfer.paid_at||row.transfer.payment_revision!==expected.transfer.payment_revision||detail.event_id!==roomId||detail.id!==expected.game.id||detail.status!=='settled'||detail.results_token!==expected.game.results_token||detail.scheduled_at!==row.game.scheduled_at||reconcileSavedGame(detail,roomId,row.game.id,ledger.transfers.filter(t=>t.game_id===row.game.id)).state!=='verified')throw Error('Payment or original game reconciliation changed. Refresh before reminding.');
  const fresh=await verifiedRoster(),t=row.transfer;
  return privatePaymentDraft(roomId,memberId,detail,t,fresh.members,contacts.contacts,directedPaymentPhone,url=>[
   t.status==='payer_claimed'?'Hi '+t.to_name+',':'Hi '+t.from_name+',',
   t.status==='payer_claimed'?t.from_name+' has marked '+currency(t.amount)+' as sent. Please check actual receipt.':'Your recorded outstanding payment is '+currency(t.amount)+' to '+t.to_name+'.',
   savedDate(detail.scheduled_at),'Review your authorised payment records in PKR:',url,'Private reminder · PKR does not transfer funds.'
  ].join('\n'),nativeWebOrigin);
 }
 async function privateReminder(expected:Row){
  if(lock.current||!alive.current)return;const scope=reminderScope;
  lock.current=true;setBusy(true);setNotice('');setReminderDraft(null);setReminderConfirmed(false);
  try{const value=await prepareReminder(expected);if(alive.current&&reminderCurrent.current===scope)setReminderDraft({row:expected,value,scope})}
  catch(e){if(alive.current&&reminderCurrent.current===scope)setNotice('No reminder was sent by PKR. '+errorText(e))}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function openReminder(){
  const draft=reminderDraft;if(!draft||!reminderConfirmed||!draft.value.phone||lock.current||draft.scope!==reminderCurrent.current)return;
  lock.current=true;setBusy(true);setNotice('');
  try{const latest=await prepareReminder(draft.row);if(!alive.current||draft.scope!==reminderCurrent.current)return;
   if(!samePaymentDraft(draft.value,latest))throw Error('Saved payment or recipient changed. Review a fresh draft.');
   const url=directedDraftLink(latest);if(!await Linking.canOpenURL(url))throw Error('WhatsApp link unavailable. Nothing was sent.');
   if(!alive.current||draft.scope!==reminderCurrent.current)return;
   await Linking.openURL(url);if(alive.current){setReminderDraft(null);setReminderConfirmed(false);setNotice('Private WhatsApp link opened. PKR cannot confirm sending or delivery.')}
  }catch(e){if(alive.current){setReminderDraft(null);setReminderConfirmed(false);setNotice('No reminder was sent by PKR. '+errorText(e))}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }

 useEffect(()=>{let active=true;setData(null);setLoading(true);setError('');setHistorical([]);setSelection([]);
  async function load(){try{
   await verifiedRoster();if(!active)return;
   const ledger=await getRoomLedger(roomId),fresh=await verifiedRoster(),verified=verifiedManagerLedger(ledger,roomId,memberId,fresh);
   if(active){setData({...verified,games:ledger.games});setReconcileGames(ledger.games);setHistorical(ledger.games.filter(g=>g.historical_import||g.payment_history==='unverified'));}
  }catch(e){if(active)setError(errorText(e))}finally{if(active)setLoading(false)}}
  void load();return()=>{active=false};
 },[roomId,memberId,refreshKey,reload]);
 const scoped=nativePaymentSummary(data?.items||[],data?.games||[],roomId,gameFilter),summary=scoped.projection,partial=!data||scoped.partial;
 const visible=nativePaymentRows(scoped.rows,memberId,'club',section,filters),page=visible.slice(0,limit),balances=nativePlayerBalances(scoped.rows);
 const scopedHistorical=historical.filter(g=>!gameFilter||g.id===gameFilter),scopedReconcileGames=reconcileGames.filter(g=>!gameFilter||g.id===gameFilter);
 const visibleReport=reconcileReport&&(!gameFilter||reconcileReport.gameId===gameFilter)?reconcileReport:null;
 const selectionScope=JSON.stringify([roomId,memberId,section,filters,gameFilter,refreshKey,reload]);
 const selectedView=paymentSelection(page,roomId,selectionScope,selection,!!data&&!loading&&!error&&section==='reconciliation',eligibleCorrection);
 const selected=selectedView.selected,selectedTokens=new Set(selected.map(r=>paymentSelectionToken(selectionScope,r)));
 return <View style={s.v5Section} testID="v5-native-club-payments">
  <Small>Club settlement records and confirmations · AUD</Small>
  {gameFilter&&<View><Text style={s.rowTitle}>{scoped.game?.location||'Selected saved game'}</Text><Small>{loading?'Checking selected game…':scoped.game?'Amounts, player balances and integrity review are for this game only.':'Selected game is not available in your authorised records.'}</Small><Action label="Show all club games" secondary disabled={busy} onPress={()=>{onClearGame?.(gameFilter);setGameFilter('');setLimit(20);setSelection([])}}/></View>}
  {reviewGame&&<NativePaymentGameReview key={roomId+':'+memberId+':'+reviewGame} roomId={roomId} memberId={memberId} gameId={reviewGame} manager refreshKey={refreshKey} onClose={()=>setReviewGame('')}/>}

  <Modal visible={!!reminderDraft&&reminderDraft.scope===reminderScope} animationType="slide" presentationStyle="fullScreen" onRequestClose={()=>{if(!lock.current){setReminderDraft(null);setReminderConfirmed(false)}}}><SafeAreaView accessibilityViewIsModal style={{flex:1,backgroundColor:palette.bg}}><ScrollView contentContainerStyle={{padding:16,paddingBottom:40}}>{reminderDraft&&<Panel title="Review private payment reminder"><Small>{maskedDraftPhone(reminderDraft.value)} · Check the exact intended recipient. A draft is not a sent message.</Small><Text selectable style={{color:palette.ink,lineHeight:23}}>{reminderDraft.value.text}</Text>{!reminderDraft.value.phone&&<Small>No unique joined contact. Independently verify the intended recipient before contacting them.</Small>}<Action label={reminderConfirmed?'Confirmed recipient and draft':'I reviewed the recipient and draft'} secondary={!reminderConfirmed} disabled={busy} onPress={()=>setReminderConfirmed(v=>!v)}/><Action label="Open private WhatsApp draft" disabled={busy||!reminderConfirmed||!reminderDraft.value.phone} onPress={()=>void openReminder()}/><Action label="Cancel reminder" secondary disabled={busy} onPress={()=>{setReminderDraft(null);setReminderConfirmed(false)}}/></Panel>}</ScrollView></SafeAreaView></Modal>
  <Modal visible={!!review&&review.scope===reviewScope} animationType="slide" presentationStyle="fullScreen" onRequestClose={()=>{if(!lock.current)setReview(null)}}>
   <SafeAreaView accessibilityViewIsModal style={{flex:1,backgroundColor:palette.bg}}><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1}}><ScrollView accessibilityLabel="Review saved payment correction" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{flexGrow:1,padding:16,paddingBottom:40}}>{review&&<Panel title="Review administrative correction">
    {review.bulk&&<><Text style={s.rowTitle}>{review.rows.length} original records · {currency(review.rows.reduce((total,r)=>total+r.transfer.amount,0))}</Text><Small>Proposed: {paymentStatus(review.status)}. {review.excluded?review.excluded+' selected records already have that status and are excluded.':'All selected records require this change.'} No other record is included.</Small></>}
    {review.rows.map(r=><View key={rowKey(r)} style={s.transfer}><Text style={s.rowTitle}>{r.transfer.from_name} → {r.transfer.to_name}</Text><Small>{currency(r.transfer.amount)} · {paymentStatus(r.transfer.status)} → {paymentStatus(review.status)}</Small></View>)}
    <Text accessibilityRole="header" style={s.rowTitle}>Check the actual payment</Text><Small>Enter the reason for changing the saved record. It is visible to the transfer participants and authorised managers; do not include sensitive information. PKR does not move funds.</Small>
    <TextInput accessibilityLabel="Correction reason" editable={!busy} multiline maxLength={500} value={reason} onChangeText={setReason} placeholder="Verified correction reason" placeholderTextColor={palette.muted} style={[s.v5Search,{minHeight:96,textAlignVertical:'top'}]}/>
    <Action label={busy?'Verifying saved correction…':'Confirm administrative correction'} disabled={busy||!validCorrectionReason(reason)} onPress={()=>{if(!review||review.scope!==reviewScope||lock.current||!validCorrectionReason(reason))return;void (async()=>{if(review.quick)await confirmPaid(review.rows[0],reason);else await correctStatus(review.rows,review.status,review.bulk,reason);if(alive.current){setReview(null);setReason('')}})()}}/>
    {busy&&<Text accessibilityLiveRegion="polite" style={s.muted}>Checking the saved payment record. Do not submit again.</Text>}<Action label="Cancel correction" secondary disabled={busy} onPress={()=>{setReview(null);setReason('')}}/>
   </Panel>}</ScrollView></KeyboardAvoidingView></SafeAreaView>
  </Modal>
  {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(n=>n+1)}/>:data&&<>
   <V5SectionTabs<PaymentSection> label="Payment sections" value={section} disabled={busy} options={paymentSections} onChange={navigate}/>
   <View style={s.profileMetrics}>
    {(section==='outstanding'||section==='reconciliation')&&<NativePaymentMetric label="Awaiting payment" value={summary?.due??0} partial={partial} tone="loss" disabled={busy} onPress={()=>navigate('outstanding')}/>}
    {section==='confirmations'&&<NativePaymentMetric label="Awaiting confirmation" value={summary?.confirmation??0} partial={partial} disabled={busy} onPress={()=>navigate('confirmations')}/>}
    {section==='history'&&<NativePaymentMetric label="Recorded paid" value={summary?.paid??0} partial={partial} tone="gain" disabled={busy} onPress={()=>navigate('history','paid')}/>}
   </View>
   {section==='outstanding'&&<><Small>{partial?'Reported non-receipt count is unavailable.':(summary?.disputedCount??0)+' reported non-receipt record(s), included in Awaiting payment.'} Confirmations are separate.</Small><Action label="Review non-receipt" secondary disabled={busy} onPress={()=>navigate('reconciliation','not_received')}/></>}
   {partial&&<Text style={s.notice}>Selected payment evidence is incomplete or unavailable. Review it in Reconciliation.</Text>}
   {section==='reconciliation'&&<View style={s.paymentFilters}>
    <V5Heading title="Host reconciliation" caption="Review saved records only"/>
    <Action label="Disputed payments" secondary disabled={busy} onPress={()=>navigate('reconciliation','not_received')}/>
    <Action label="Historical review" secondary disabled={busy} onPress={()=>navigate('reconciliation','legacy')}/>
    <Action label={balancesOpen?'Hide player balances':'Player balances'} secondary disabled={busy} onPress={()=>setBalancesOpen(v=>!v)}/>
    {balancesOpen&&<View style={s.v5List}>{balances.map(p=><Pressable key={p.id} accessibilityRole="button" accessibilityState={{selected:filters.playerId===p.id,disabled:busy}} disabled={busy} onPress={()=>changeFilters({...initialFilters('reconciliation'),playerId:p.id})} style={s.v5Row}><View style={s.grow}><Text style={s.rowTitle}>{p.name}</Text><Small>To pay {partial?'—':currency(p.payable)} · To receive {partial?'—':currency(p.receivable)} · Awaiting confirmation {partial?'—':currency(p.awaiting)}</Small><Small>{p.count} open records {partial?'· incomplete':''}</Small></View><V5NativeIcon name="chevron" size={16}/></Pressable>)}</View>}
    {scopedHistorical.map(g=><Action key={g.id} label={'Review historical game · '+savedDate(g.scheduled_at)} secondary disabled={busy} onPress={()=>setReviewGame(g.id)}/>)}
    <Action label={reconcileOpen?'Hide saved settlement integrity':'Saved settlement integrity'} secondary disabled={busy||reconcileBusy} onPress={()=>{setReconcileOpen(v=>!v);setReconcileReport(null);setReconcileError('')}}/>
    {reconcileOpen&&<View style={s.paymentFilters}><Small>Read-only original game reconciliation. No guessed buy-ins or payment instructions.</Small>{scopedReconcileGames.map(g=><Action key={g.id} label={'Check '+savedDate(g.scheduled_at)} secondary disabled={busy||reconcileBusy} onPress={()=>void inspectSettlement(g)}/>)}{reconcileBusy&&<Spinner/>}{reconcileError&&<Text accessibilityRole="alert" style={s.notice}>{reconcileError}</Text>}{visibleReport&&<><Text style={s.rowTitle}>{visibleReport.state==='verified'?'Original amounts and transfers reconcile.':visibleReport.state==='incomplete'?'Original evidence incomplete.':'Original settlement requires review.'}</Text><Small>Game {visibleReport.gameId} · Buy-ins {visibleReport.state==='incomplete'?'—':currency(visibleReport.buyins)} · Cash-outs {visibleReport.state==='incomplete'?'—':currency(visibleReport.cashouts)} · Net {visibleReport.state==='incomplete'?'—':currency(visibleReport.net)} · Transfers {visibleReport.state==='incomplete'?'—':currency(visibleReport.transferTotal)} · Variance {currency(visibleReport.variance)}</Small>{visibleReport.excludedUnusedSeats.length>0&&<Small>{visibleReport.excludedUnusedSeats.length} verified unused seats excluded.</Small>}{visibleReport.issues.map((issue,i)=><Small key={i}>{issue.message}{issue.playerId?' · Player '+issue.playerId:''}{issue.transferId?' · Transfer '+issue.transferId:''}{issue.differenceCents!==undefined?' · '+currency(issue.differenceCents):''}</Small>)}<Small>Not proof of bank receipt.</Small><Action label="Retry reconciliation" secondary disabled={reconcileBusy||busy} onPress={()=>{const game=scopedReconcileGames.find(g=>g.id===visibleReport.gameId);if(game)void inspectSettlement(game)}}/></>}</View>}
    <Small>Use the filters below to review and export saved club payment records directly on this device.</Small>
   </View>}
   <V5Heading title={paymentHeading(section)} caption={visible.length+' saved records'}/>
   <NativePaymentFilters section={section} scope="club" filters={filters} onChange={changeFilters} disabled={busy}/>
   <NativePaymentExport key={JSON.stringify([roomId,memberId,section,filters,gameFilter,refreshKey,reload])} selection={{roomId,viewer:memberId,scope:'club',section,filters,gameId:gameFilter}} rows={visible} disabled={busy||loading||!!error}/>
   {section==='reconciliation'&&selectedView.options.length>0&&<View style={s.paymentFilters}>
    <Text accessibilityLiveRegion="polite" style={s.rowTitle}>{selected.length} selected · {selectedView.amount===null?'Amount unavailable':currency(selectedView.amount)}</Text>
    <Small>{selectedView.options.length} eligible visible records{selectedView.excluded?' · '+selectedView.excluded+' excluded':''}. Changing club, filters or refreshing clears selection.</Small>
    <Pressable accessibilityRole="checkbox" accessibilityLabel="Select visible records" accessibilityState={{checked:selectedView.mixed?'mixed':selectedView.all,disabled:busy}} disabled={busy} style={[s.action,s.secondary]} onPress={()=>setSelection(selectedView.all?[]:selectedView.tokens)}><Text style={s.secondaryText}>{selectedView.all?'Clear visible selection':'Select visible records'}</Text></Pressable>
    <Action label="Record selected paid" disabled={busy||selectedView.amount===null||!selectedView.paid.length} onPress={()=>confirmCorrection(selectedView.paid,'paid',true)}/>
    <Action label="Record selected unpaid" secondary disabled={busy||selectedView.amount===null||!selectedView.owed.length} onPress={()=>confirmCorrection(selectedView.owed,'owed',true)}/>
    <Action label="Clear selection" secondary disabled={busy||!selected.length} onPress={()=>setSelection([])}/>
   </View>}
   <View style={s.v5List}>{page.map(row=>{const {transfer:t,game:g}=row,own=t.from===memberId||t.to===memberId,key=rowKey(row),editable=eligibleCorrection(row),token=paymentSelectionToken(selectionScope,row),checked=selectedTokens.has(token),selectable=selectedView.options.includes(row);
    return <View key={key} style={s.managerTransfer}>
     <Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={'Review '+t.from_name+' to '+t.to_name+', '+currency(t.amount)+', '+paymentStatus(t.status)} onPress={()=>setReviewGame(g.id)} style={s.v5Row}><View style={s.grow}><Text style={s.rowTitle}>{t.from_name} → {t.to_name}</Text><Small>{savedDate(g.scheduled_at)} · {paymentStatus(t.status)}</Small>{paymentAgeLabel(g,t)&&<Small>{paymentAgeLabel(g,t)}</Small>}{t.status==='paid'&&typeof t.paid_at==='number'&&t.paid_at>0&&<Small>Recorded {savedDate(t.paid_at)}</Small>}</View><Text style={s.amount}>{currency(t.amount)}</Text><V5NativeIcon name="chevron" size={16}/></Pressable>
     <NativePaymentHistoryPanel key={reviewScope+':'+key+':'+t.status} roomId={roomId} memberId={memberId} gameId={g.id} transferId={t.id}/>
     {section==='reconciliation'&&editable&&<View style={s.paymentFilters}>
      {selectable&&<Pressable accessibilityRole="checkbox" accessibilityLabel={'Select '+t.from_name+' to '+t.to_name+', '+currency(t.amount)} accessibilityState={{checked,disabled:busy}} disabled={busy} onPress={()=>setSelection(prev=>prev.includes(token)?prev.filter(id=>id!==token):[...prev,token])} style={[s.v5Segment,{minHeight:44},checked&&s.v5SegmentSelected]}><Text style={s.v5TabText}>{checked?'Selected':'Select record'}</Text></Pressable>}
      <Small>Correct saved status</Small><View style={s.wrap}>{(['owed','paid','not_received'] as const).filter(status=>status!==t.status).map(status=><Pressable accessibilityRole="button" key={status} disabled={busy} style={s.v5Segment} onPress={()=>confirmCorrection([row],status)}><Text style={s.v5TabText}>{paymentStatus(status)}</Text></Pressable>)}</View>
      {isOpen(t.status)&&g.results_token&&<Action label="Private reminder" secondary disabled={busy} onPress={()=>void privateReminder(row)}/>}
     </View>}
     {section!=='reconciliation'&&canRecordManagerPaid(row)&&!own&&<Action label="Record paid" secondary disabled={busy} onPress={()=>reviewPaid(row)}/>}
     {canRecordManagerPaid(row)&&own&&<Small>For your own payment or receipt, use My payments.</Small>}
     {editable&&isOpen(t.status)&&<Action label="Game reminders & controls" secondary disabled={busy} onPress={()=>onReviewGame(g.id)}/>}
    </View>;
   })}{!visible.length&&<Small>No matching saved transfers.</Small>}</View>
   {visible.length>limit&&<Action label={'Show more records · '+(visible.length-limit)+' remaining'} secondary disabled={busy} onPress={()=>setLimit(n=>n+20)}/>}
   <Action label="Refresh payment records" secondary disabled={busy} onPress={()=>setReload(n=>n+1)}/>
   <Small>Verify actual receipts before confirming or correcting any saved record.</Small>
  </>}
  {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}
 </View>;
}

export function ClubWorkspace({room,refreshKey,viewer,section='all',preview=false,onAllStandings,onInvitations}:{viewer:string;room:Room;refreshKey:number;section?:'players'|'standings'|'all';preview?:boolean;onAllStandings?:()=>void;onInvitations?:()=>void}){
 const {s,palette}=useThemeStyles(styles);

 const [focus,setFocus]=useState(''),[leaderFocus,setLeaderFocus]=useState('');
 const [query,setQuery]=useState(''),[roleFilter,setRoleFilter]=useState<'all'|'admins'|'players'>('all'),[rankQuery,setRankQuery]=useState(''),[order,setOrder]=useState<DirectoryOrder>('name'),[recordedFilter,setRecordedFilter]=useState<RecordedActivity>('all'),[directoryFiltersOpen,setDirectoryFiltersOpen]=useState(false);
 const activeDirectoryFilters=Number(roleFilter!=='all')+Number(order!=='name')+Number(recordedFilter!=='all');
 const [directoryProfiles,setDirectoryProfiles]=useState<Profile[]>([]);
 const [members,setMembers]=useState<RoomMember[]|null>(null),[leaders,setLeaders]=useState<Leader[]|null>(null),[coverage,setCoverage]=useState<SavedGame[]|null>(null),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const showPlayers=section!=='standings',showStandings=section!=='players';
 const [inviteCount,setInviteCount]=useState<number|null>(null),[inviteLoading,setInviteLoading]=useState(true);
 useEffect(()=>{if(!showPlayers)return;let active=true,seq=0;const refresh=async()=>{const run=++seq;setInviteLoading(true);setInviteCount(null);try{const access=async()=>verifiedPlayerAccess(viewer,room.id,viewer,await getMe(),await getRooms());const role=await access();if(role!==room.role||!(await inviteApi.capabilities()).enabled)throw Error('Invitation access unavailable');const raw=role==='host'?await inviteApi.centre(room.id):await inviteApi.inbox();if(await access()!==role)throw Error('Club access changed');if(active&&run===seq)setInviteCount(role==='host'?activeIssuedInvitations(raw,room.id):activeReceivedInvitations(raw,room.id,viewer))}catch{if(active&&run===seq)setInviteCount(null)}finally{if(active&&run===seq)setInviteLoading(false)}};void refresh();const timer=setInterval(()=>void refresh(),15000);return()=>{active=false;seq++;clearInterval(timer)}},[room.id,room.role,viewer,refreshKey,reload,showPlayers]);
 useEffect(()=>{
  let active=true;setMembers(null);setLeaders(null);setCoverage(null);setDirectoryProfiles([]);setError('');
  Promise.all([showPlayers?getRoomDetail(room.id):Promise.resolve(null),showStandings?getLeaders(room.id):Promise.resolve(null),showPlayers?getMe():Promise.resolve(null),showPlayers?readNativeProfiles(room.id).catch(()=>null):Promise.resolve(null),showStandings?getGames(room.id).catch(()=>null):Promise.resolve(null)]).then(([r,ls,me,pr,games])=>{
   if(!active)return;
   if(showPlayers&&(!r||r.id!==room.id||!Array.isArray(r.members)))throw Error('Club member records could not be verified.');
   if(showStandings&&!Array.isArray(ls))throw Error('Club standings could not be verified.');
   if(r&&me){const a=checkedRoom(r,me,room.id,viewer);setMembers(a.room.members);if(pr)setDirectoryProfiles(checkedProfiles(pr.profiles,viewer,false).map(p=>({...p,phone:null,private_notes:null,preferred_contact:'none'})))}
   if(ls){setLeaders(ls.filter(l=>!l.identity_review_required&&isCents(l.games_played)&&l.games_played>=0&&isCents(l.total_net)));setCoverage(games?savedResultCoverage(games,ls,room.id):null);}
  }).catch(e=>{if(active)setError(errorText(e))});
  return()=>{active=false};
 },[room.id,viewer,refreshKey,reload,showPlayers,showStandings]);
 const [sortLeaders,setSortLeaders]=useState<Leader[]|null>(null);
 useEffect(()=>{let active=true;setSortLeaders(null);if(!showPlayers)return;void getLeaders(room.id).then(async ls=>{const a=checkedRoom(await getRoomDetail(room.id),await getMe(),room.id,viewer);if(a.role!==room.role||!Array.isArray(ls))throw Error('Scope changed');if(active)setSortLeaders(ls)}).catch(()=>{if(active)setSortLeaders(null)});return()=>{active=false}},[room.id,room.role,viewer,refreshKey,reload,showPlayers]);
 const profileFor=(id:string)=>directoryProfiles.find(p=>p.profile_key==='member:'+id);
 const verifiedCount=(id:string)=>{const matches=sortLeaders?.filter(l=>l.user_id===id)||[];return matches.length===1&&!matches[0].identity_review_required&&Number.isSafeInteger(matches[0].games_played)&&matches[0].games_played>=0&&Number.isSafeInteger(matches[0].total_net)?matches[0].games_played:null};
 const visibleMembers=orderedDirectory((members||[]).filter(m=>recordedActivityMatches(recordedFilter,sortLeaders,m.id)&&(!query.trim()||(m.name+' '+(profileFor(m.id)?.screen_name||'')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))&&(roleFilter==='all'||(roleFilter==='admins'?m.role==='host'||m.role==='cohost':m.role!=='host'&&m.role!=='cohost'))),sortLeaders,order,m=>profileFor(m.id)?.screen_name||m.name);
 const orderedLeaders=(leaders||[]).slice().sort((a,b)=>b.total_net-a.total_net||b.games_played-a.games_played||a.display_name.localeCompare(b.display_name));
 const visibleLeaders=preview?orderedLeaders.slice(0,5):orderedLeaders.filter(l=>l.display_name.toLocaleLowerCase().includes(rankQuery.trim().toLocaleLowerCase()));
 const selectedMember=showPlayers?members?.find(m=>m.id===focus):undefined,selectedLeader=showStandings?leaders?.find(l=>l.user_id===leaderFocus):undefined;
 if(selectedMember)return <View style={s.v5Section}><Pressable accessibilityRole="button" onPress={()=>setFocus('')} style={s.v5Link}><Text style={s.v5TabTextSelected}>‹ Back to Players</Text></Pressable><MemberCard key={room.id+':'+selectedMember.id} member={selectedMember} room={room} viewer={viewer} refreshKey={refreshKey} onRosterChanged={()=>{setFocus('');setReload(x=>x+1)}}/></View>;
 if(selectedLeader)return <View style={s.v5Section}><Pressable accessibilityRole="button" onPress={()=>setLeaderFocus('')} style={s.v5Link}><Text style={s.v5TabTextSelected}>‹ Back to Results</Text></Pressable><ResultsWorkspace key={room.id+':'+selectedLeader.user_id} roomId={room.id} memberId={selectedLeader.user_id} refreshKey={refreshKey} player={selectedLeader.display_name} identity={{viewerId:viewer,club:room.name,canReviewSettlements:room.role==='host'||room.role==='cohost'}}/></View>;
 return <>
  {showPlayers&&<View style={s.v5Section} testID="v5-native-directory">
   <V5Heading title="Club directory" caption={members?members.length+' approved members · Select a player for details':'Checking approved members'}/>
   <View style={[s.row,{flexWrap:'wrap'}]}><Small>{inviteLoading?'Checking invitations…':inviteCount===null?'Invitation count unavailable':inviteCount+' active '+(inviteCount===1?'invitation':'invitations')}</Small>{onInvitations&&<Action label={room.role==='host'?'Invitations':'My invitations'} secondary onPress={onInvitations}/>}</View><View style={[s.row,{gap:8}]}><TextInput accessibilityLabel="Search players" value={query} onChangeText={setQuery} placeholder="Search players" placeholderTextColor={palette.muted} style={[s.v5Search,{flex:1,minWidth:110}]}/><Pressable accessibilityRole="button" accessibilityState={{expanded:directoryFiltersOpen}} onPress={()=>setDirectoryFiltersOpen(v=>!v)} style={[s.v5Segment,{minHeight:48,justifyContent:'center'}]}><Text style={s.v5TabText}>Filters{activeDirectoryFilters?' ('+activeDirectoryFilters+')':''}</Text></Pressable></View>
   {directoryFiltersOpen&&<><View style={s.wrap}>{(['all','admins','players'] as const).map(role=><Pressable key={role} accessibilityRole="button" accessibilityState={{selected:role===roleFilter}} onPress={()=>setRoleFilter(role)} style={[s.v5Segment,role===roleFilter&&s.v5SegmentSelected]}><Text style={[s.v5TabText,role===roleFilter&&s.v5TabTextSelected]}>{role==='all'?'All':role==='admins'?'Admins':'Players'}</Text></Pressable>)}</View>
   <View style={s.wrap}>{(['name','activity','games','net'] as DirectoryOrder[]).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:order===value}} onPress={()=>setOrder(value)} style={[s.v5Segment,order===value&&s.v5SegmentSelected]}><Text style={[s.v5TabText,order===value&&s.v5TabTextSelected]}>{({name:'Name',activity:'Last recorded game',games:'Saved games',net:'Recorded net'})[value]}</Text></Pressable>)}</View><View style={s.wrap}>{(['all','recorded','zero','unknown'] as RecordedActivity[]).map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:recordedFilter===v}} onPress={()=>setRecordedFilter(v)} style={[s.v5Segment,recordedFilter===v&&s.v5SegmentSelected]}><Text style={[s.v5TabText,recordedFilter===v&&s.v5TabTextSelected]}>{({all:'All activity records',recorded:'Has saved games',zero:'Verified zero games',unknown:'Records unverified'})[v]}</Text></Pressable>)}</View>{(query.trim()||roleFilter!=='all'||order!=='name'||recordedFilter!=='all')&&<Action label="Clear player selection" secondary onPress={()=>{setQuery('');setRoleFilter('all');setOrder('name');setRecordedFilter('all')}}/>}</>}
{(order!=='name'||recordedFilter!=='all')&&<Small>{sortLeaders===null?'Saved activity evidence unavailable or still checking.':'Saved activity evidence only; unknown records are not no-shows.'}</Small>}{members&&<Small>{visibleMembers.length} of {members.length} approved players</Small>}{error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!members?<Spinner/>:<View style={s.v5List}>{visibleMembers.map(m=><View key={m.id}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:focus===m.id}} onPress={()=>setFocus(focus===m.id?'':m.id)} style={s.v5Row}>
     <V5Avatar name={profileFor(m.id)?.screen_name||m.name} url={profileFor(m.id)?.avatar_data} linkedUrl={m.avatar_url} emoji={profileFor(m.id)?.avatar_emoji}/><View style={s.grow}><Text style={s.rowTitle}>{profileFor(m.id)?.screen_name||m.name}</Text>{!!profileFor(m.id)?.screen_name&&profileFor(m.id)?.screen_name!==m.name&&<Small>{m.name}</Small>}<Small>{m.role==='host'?'Host':m.role==='cohost'?'Co-host':'Player'} · {verifiedCount(m.id)===null?'Saved game count unavailable':verifiedCount(m.id)+' saved games'}</Small></View><V5NativeIcon name="chevron" size={16}/>
    </Pressable>
   </View>)}{!visibleMembers.length&&<View style={{gap:8,paddingVertical:12}}><Small>{members.length?'No members match this selection.':'No approved members are recorded for this club.'}</Small>{members.length>0&&(query.trim()||roleFilter!=='all'||order!=='name'||recordedFilter!=='all')&&<Action label="Clear player filters" secondary onPress={()=>{setQuery('');setRoleFilter('all');setOrder('name');setRecordedFilter('all')}}/>}</View>}</View>}
  </View>}
  {showStandings&&<View style={s.v5Section} testID="v5-native-standings">
   <View style={s.v5CalendarHead}><V5Heading title={coverage?.length===0?'Club leaderboard':'Recorded player results'} caption={coverage?.length===0?'All-time saved standings':'Saved net amounts only · complete ranking withheld'}/>{preview&&onAllStandings&&<Pressable accessibilityRole="button" onPress={onAllStandings} style={s.v5Link}><Text style={s.v5TabTextSelected}>All players ›</Text></Pressable>}</View>
   {!preview&&<TextInput accessibilityLabel="Search standings by player" value={rankQuery} onChangeText={setRankQuery} placeholder="Search players" placeholderTextColor={palette.muted} style={s.v5Search}/>}
   {error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!leaders?<Spinner/>:!visibleLeaders.length?<View style={{gap:8}}><Small>{leaders.length?'No players match this search.':'No verified standings to show.'}</Small>{leaders.length>0&&rankQuery.trim()&&<Action label="Clear standings search" secondary onPress={()=>setRankQuery('')}/>}</View>:<View style={s.v5List}>{visibleLeaders.map(l=><View key={l.user_id}><Pressable style={s.v5Row} accessibilityRole="button" accessibilityState={{expanded:leaderFocus===l.user_id}} onPress={()=>setLeaderFocus(leaderFocus===l.user_id?'':l.user_id)}><Text style={[s.v5Rank,orderedLeaders[0]?.user_id===l.user_id&&s.v5RankFirst]}>{coverage?.length===0?String(tiedRank(orderedLeaders,orderedLeaders.findIndex(x=>x.user_id===l.user_id),r=>r.total_net)??'—').padStart(2,'0'):'—'}</Text><V5Avatar name={l.display_name}/><View style={s.grow}><Text style={s.rowTitle}>{l.display_name}</Text><Small>{l.games_played} games · {l.games_won} profitable</Small></View><Amount value={l.total_net} sign/><V5NativeIcon name="chevron" size={16}/></Pressable></View>)}</View>}
   {coverage&&coverage.length>0?<Small>{coverage.length} saved session(s) have missing player results. Recorded amounts are shown; complete rankings are withheld.</Small>:coverage===null?<Small>Complete club result coverage could not be verified. Complete rankings are withheld.</Small>:null}<Small>Entries requiring identity review are excluded. Historical results only.</Small>
  </View>}
  {section==='all'&&(room.role==='host'||room.role==='cohost')&&<Panel title="Host workspace">
   <Small>Native host controls include planning, hand records, the tournament clock and reviewed cash-game finalisation. Remaining advanced settings and settlement reviews are available in the existing browser console.</Small>
   <Action label="Open PKR host console ↗" onPress={()=>void openWebWorkspace(room.id)}/>
  </Panel>}
 </>;
}

const originalStyles=(palette:Palette)=>StyleSheet.create({
 paymentFilters:{gap:9,minWidth:0},
 managerTransfer:{gap:6,paddingBottom:10,minWidth:0},managerPaidAction:{alignSelf:'flex-end',flexDirection:'row',alignItems:'center',gap:6,minHeight:44,paddingHorizontal:10,borderRadius:8,borderWidth:1,borderColor:palette.line},
 performancePanel:{backgroundColor:palette.paper,borderColor:palette.line,borderWidth:1,borderRadius:14,padding:17,gap:12,minWidth:0},
 performanceTotal:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',gap:8},
 performanceValue:{fontSize:29,lineHeight:35,fontWeight:'700',letterSpacing:-1.45,fontVariant:['tabular-nums']},

 profileBanner:{backgroundColor:'#142129',borderColor:'#354B43',borderWidth:1,borderRadius:16,padding:19,gap:18},
 profileIdentity:{flexDirection:'row',alignItems:'center',gap:14,minWidth:0},
 profileRank:{fontSize:11,color:'#C6D3E7',fontWeight:'600'},
 profileName:{fontSize:28,lineHeight:32,fontWeight:'700',color:'#F5F5EF',letterSpacing:-1},
 profileNet:{gap:3,minWidth:0},profileNetValue:{fontSize:34,lineHeight:40,fontWeight:'700',letterSpacing:-1.3,fontVariant:['tabular-nums']},
 profilePeriod:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:12},
 profileMetrics:{flexDirection:'row',flexWrap:'wrap',borderTopWidth:1,borderBottomWidth:1,borderColor:palette.line},
 profileMetric:{width:'50%',minHeight:98,borderBottomWidth:1,borderRightWidth:1,borderColor:palette.line,paddingVertical:15,paddingHorizontal:12,gap:6},
 profileMetricValue:{fontSize:22,lineHeight:27,fontWeight:'600',color:palette.ink,fontVariant:['tabular-nums']},
 profileRecord:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10,minHeight:75,borderBottomWidth:1,borderColor:palette.line,paddingVertical:12},
 profileAmounts:{flexDirection:'row',alignItems:'center',gap:12,flexWrap:'wrap',minWidth:0},profileMoney:{fontSize:12,fontWeight:'600',color:palette.ink,fontVariant:['tabular-nums']},

 v5TabScroll:{flexGrow:0,borderBottomWidth:1,borderColor:palette.line},v5Tabs:{flexDirection:'row',gap:23,alignItems:'stretch'},
 v5Tab:{minHeight:44,paddingVertical:10,justifyContent:'center',borderBottomWidth:2,borderBottomColor:'transparent'},v5TabSelected:{borderBottomColor:palette.accentOnSurface},
 v5TabText:{fontSize:12,fontWeight:'600',color:palette.muted},v5TabTextSelected:{fontSize:12,fontWeight:'700',color:palette.accentOnSurface},
 v5Section:{gap:20,minWidth:0},v5Heading:{fontSize:19,lineHeight:24,fontWeight:'700',letterSpacing:-.5,color:palette.ink},v5Caption:{fontSize:12,lineHeight:18,color:palette.muted},
 v5List:{borderTopWidth:1,borderColor:palette.line,minWidth:0},v5Row:{minHeight:72,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12,borderBottomWidth:1,borderColor:palette.line},
 v5Avatar:{width:38,height:38,borderRadius:19,backgroundColor:'#284358',borderWidth:1,borderColor:'#59718C',alignItems:'center',justifyContent:'center',overflow:'hidden'},v5AvatarText:{color:'#D7E8FB',fontSize:12,fontWeight:'600'},
 v5Rank:{width:24,fontSize:12,color:palette.muted,fontVariant:['tabular-nums']},v5RankFirst:{color:palette.accentOnSurface,fontWeight:'700'},
 v5Search:{minHeight:44,paddingHorizontal:12,borderRadius:8,borderWidth:1,borderColor:palette.line,backgroundColor:palette.paper,color:palette.ink,fontSize:16},
 v5Segment:{minHeight:44,justifyContent:'center',alignItems:'center',paddingHorizontal:14,borderWidth:1,borderColor:palette.line,borderRadius:8},v5SegmentSelected:{backgroundColor:palette.raised,borderColor:palette.accentOnSurface},
 v5Link:{minHeight:44,justifyContent:'center'},
 v5Date:{width:48,minHeight:48,alignItems:'center',justifyContent:'center',gap:1,borderWidth:1,borderColor:palette.line,borderRadius:9,backgroundColor:palette.paper},v5DateDay:{fontSize:18,fontWeight:'700',color:palette.ink},
 v5CalendarHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'},
 v5CalendarGrid:{flexDirection:'row',flexWrap:'wrap'},v5CalendarCell:{width:'14.285714%',padding:2},v5CalendarLabel:{textAlign:'center',fontSize:10,paddingVertical:8,color:palette.muted},v5CalendarDay:{borderWidth:1,borderColor:palette.line,borderRadius:8,backgroundColor:palette.paper,minHeight:48,padding:4,gap:4},v5CalendarSelected:{borderColor:palette.accentOnSurface,backgroundColor:palette.raised},v5CalendarNumber:{fontSize:12,fontWeight:'600',color:palette.ink},v5CalendarMarker:{alignSelf:'flex-start',borderRadius:6,paddingHorizontal:5,paddingVertical:1,backgroundColor:palette.raised},v5CalendarCount:{fontSize:10,color:palette.ink,fontWeight:'600'},
 v5Session:{position:'relative',borderWidth:1,borderColor:'#354B43',backgroundColor:'#142129',borderRadius:14,padding:19,gap:17,overflow:'hidden'},v5SessionContent:{maxWidth:'65%',gap:7},v5SessionMeta:{flexDirection:'row',gap:7,alignItems:'center',flexWrap:'wrap'},v5SessionStatus:{color:'#C6D3E7',fontSize:10,fontWeight:'700',letterSpacing:.8},v5SessionDate:{color:'#C6D3E7',fontSize:11},v5SessionTitle:{color:'#F5F5EF',fontSize:29,lineHeight:32,fontWeight:'700',letterSpacing:-1},v5SessionCaption:{color:'#C6D3E7',fontSize:11,lineHeight:17},v5SessionStats:{flexDirection:'row',gap:18,flexWrap:'wrap',marginTop:9},v5SessionValue:{color:'#F5F5EF',fontSize:22,fontWeight:'700',fontVariant:['tabular-nums'],letterSpacing:-.6},v5SessionAction:{flexDirection:'row',justifyContent:'space-between',gap:10,alignSelf:'flex-start',borderRadius:8},
 v5Balance:{backgroundColor:'#142129',borderWidth:1,borderColor:'#354B43',borderRadius:16,padding:19,gap:11},v5BalanceValue:{color:'#F5F5EF',fontSize:36,lineHeight:40,letterSpacing:-1.6,fontWeight:'700',fontVariant:['tabular-nums']},v5BalanceMetrics:{flexDirection:'row',flexWrap:'wrap',gap:13},

 panel:{backgroundColor:palette.paper,borderColor:palette.line,borderWidth:1,borderRadius:14,padding:19,gap:12},
 kicker:{fontSize:11,fontWeight:'800',letterSpacing:1.4,color:palette.muted},
 heading:{fontSize:19,fontWeight:'700',color:palette.ink,letterSpacing:-0.4},
 muted:{fontSize:14,lineHeight:20,color:palette.muted,flexShrink:1},
 row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10,paddingVertical:11,borderBottomWidth:1,borderBottomColor:palette.line},
 rowTitle:{fontSize:14,fontWeight:'600',color:palette.ink,flexShrink:1},
 grow:{flex:1,minWidth:0,gap:4},
 amount:{fontSize:14,fontWeight:'700',color:palette.ink,fontVariant:['tabular-nums'],flexShrink:1,textAlign:'right'},
 stats:{flexDirection:'row',flexWrap:'wrap',gap:8},
 stat:{flex:1,minWidth:95,paddingVertical:13,paddingHorizontal:10,borderBottomWidth:1,borderColor:palette.line,gap:5},
 statLabel:{fontSize:12,lineHeight:16,color:palette.muted,fontWeight:'600'},
 statValue:{fontSize:17,color:palette.ink,fontWeight:'800',fontVariant:['tabular-nums']},
 action:{minHeight:44,justifyContent:'center',alignItems:'center',padding:12,borderRadius:8,backgroundColor:palette.accent},
 actionText:{fontSize:12,fontWeight:'700',color:palette.accentText,textAlign:'center'},
 secondary:{backgroundColor:palette.bg,borderWidth:1,borderColor:palette.line},
 secondaryText:{color:palette.ink},
 pressed:{opacity:.75},disabled:{opacity:.5},
 wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
 pill:{minHeight:44,justifyContent:'center',paddingHorizontal:13,paddingVertical:8,borderRadius:12,borderWidth:1,borderColor:palette.line},
 pillText:{fontSize:14,fontWeight:'700',color:palette.muted},
 selected:{backgroundColor:palette.navy,borderColor:palette.navy},selectedText:{color:'#fff'},
 link:{color:palette.ink,fontSize:14,fontWeight:'700'},
 status:{fontSize:13,color:palette.muted,fontWeight:'600'},
 resultRow:{gap:8,paddingBottom:8},
 transfer:{borderBottomWidth:1,borderColor:palette.line,paddingVertical:14,gap:10},
 notice:{backgroundColor:palette.soft,color:palette.ink,padding:12,borderRadius:10,fontSize:14,lineHeight:20},
 error:{backgroundColor:palette.soft,padding:12,borderRadius:12,gap:8},
 errorText:{fontSize:14,lineHeight:20,color:palette.negative},
 wait:{gap:8,alignItems:'center',padding:15},
 rank:{width:30,height:30,alignItems:'center',justifyContent:'center',borderRadius:9,backgroundColor:palette.bg},
 rankText:{color:palette.ink,fontWeight:'800',fontSize:13}
});

// Shared controls are also used by gameplay. Only change their appearance
// when the enclosing scope explicitly selects the reference palette.
const styles=(p:Palette)=>{
 const base=originalStyles(p);if(!isReferencePalette(p))return base;
 return {...base,...StyleSheet.create({panel:{...base.panel,borderRadius:12,padding:17},heading:{...base.heading,fontSize:19},action:{...base.action,borderRadius:9,minHeight:44,borderWidth:1,borderColor:p.accent},profileMetricValue:{...base.profileMetricValue,flexShrink:1},actionText:{...base.actionText,fontSize:14},secondary:{...base.secondary,backgroundColor:p.raised,borderColor:p.line},selected:{...base.selected,backgroundColor:p.selected,borderColor:p.line},selectedText:{...base.selectedText,color:p.selectedInk},v5Row:{...base.v5Row,minHeight:62,paddingVertical:9},v5Tabs:{...base.v5Tabs,gap:4},v5Tab:{...base.v5Tab,paddingHorizontal:9},v5Date:{...base.v5Date,width:45,minHeight:49,backgroundColor:p.raised},v5Avatar:{...base.v5Avatar,backgroundColor:'#2d465a',borderColor:p.line}})};
};
