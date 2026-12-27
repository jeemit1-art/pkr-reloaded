import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {MemberCard} from './MemberCard';
import {UnconfirmedWrite} from './settlement-review';
import React,{useEffect,useRef,useState,useMemo} from 'react';
import {V5NativeIcon} from './V5Home';
import {ActivityIndicator,Alert,Image,Linking,Pressable,ScrollView,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {getGames,getSavedGame,getLeaders,getRoomLedger,getRoomDetail,getSettlementControl,respondToPayment,recordManagerPaid,getMe,nativeWebOrigin,nativeEnvironment} from './api';
import type {Room,RoomMember} from './api';
import {gameNeedsReview,verifyPaymentUpdate,currency,isCents,savedDate,verifyGames,verifyDetail,personalGamesForPeriod,personalResult,personalLedger,paymentStatus,paymentAction,verifiedManagerLedger,canRecordManagerPaid,managerPaidCandidate,verifyManagerPaid} from './records';
import type {SavedGame,SavedDetail,SavedPlayer,Leader,PaymentAction,ProfilePeriod} from './records';
import {v5TrendGeometry} from './v5-performance';
import NativeGameHub from './NativeGameHub';


export function Panel({title,kicker,children}:React.PropsWithChildren<{title:string;kicker?:string}>){
 const {s,palette}=useThemeStyles(styles);

 return <View style={s.panel}>{kicker&&<Text style={s.kicker}>{kicker}</Text>}<Text style={s.heading}>{title}</Text>{children}</View>;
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
 const {s}=useThemeStyles(styles);
 return <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={label} style={s.v5TabScroll} contentContainerStyle={s.v5Tabs}>{options.map(option=><Pressable key={option.id} accessibilityRole="tab" accessibilityState={{selected:option.id===value,disabled}} disabled={disabled} onPress={()=>onChange(option.id)} style={[s.v5Tab,option.id===value&&s.v5TabSelected]}><Text style={[s.v5TabText,option.id===value&&s.v5TabTextSelected]}>{option.label}</Text></Pressable>)}</ScrollView>;
}
const dayText=(t:number,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-AU',{...options,timeZone:'Australia/Brisbane'}).format(new Date(t*1000));
function V5Avatar({name,url,emoji,large=false}:{name:string;url?:string|null;emoji?:string|null;large?:boolean}){
 const {s}=useThemeStyles(styles);const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[url]);
 const size=large?64:38;
 return <View style={[s.v5Avatar,{width:size,height:size,borderRadius:size/2}]}><Text style={[s.v5AvatarText,large&&{fontSize:22}]}>{emoji||name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0).toUpperCase()).join('')||'?'}</Text>{url&&!failed&&<Image source={{uri:url}} style={{position:'absolute',width:size,height:size,borderRadius:size/2}} onError={()=>setFailed(true)}/>}</View>;
}
function V5Heading({title,caption}:{title:string;caption?:string}){const {s}=useThemeStyles(styles);return <View><Text accessibilityRole="header" style={s.v5Heading}>{title}</Text>{caption&&<Text style={s.v5Caption}>{caption}</Text>}</View>}
export function V5SessionFeature({game,club,confirmed,disabled,onOpen}:{game:SavedGame;club:string;confirmed?:number;disabled:boolean;onOpen:()=>void}){
 const {s}=useThemeStyles(styles);
 return <View style={s.v5Session} testID="v5-native-session-feature">
  <Image accessible={false} resizeMode="contain" source={require('../assets/v5-table-art.png')} style={{position:'absolute',right:-44,top:22,width:230,height:192,opacity:.54}}/>
  <View style={s.v5SessionContent}><View style={s.v5SessionMeta}><Text style={s.v5SessionStatus}>{game.status==='active'?'LIVE NOW':game.status==='lobby'?'LOBBY':'SCHEDULED'}</Text><Text style={s.v5SessionDate}>{dayText(game.scheduled_at,{weekday:'short',day:'numeric',month:'short'})}</Text></View>
   <Text style={s.v5SessionTitle}>{game.location?.trim()||club}</Text><Text style={s.v5SessionCaption}>{club} · Scheduled {dayText(game.scheduled_at,{hour:'numeric',minute:'2-digit'})}</Text>
   <View style={s.v5SessionStats}><View><Text style={s.v5SessionValue}>{confirmed===undefined?'—':confirmed}</Text><Text style={s.v5SessionCaption}>Confirmed RSVPs</Text></View><View><Text style={s.v5SessionValue}>{game.seats>0?game.seats:'—'}</Text><Text style={s.v5SessionCaption}>Table seats</Text></View></View>
  </View>
  {game.status!=='active'&&<Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} style={[s.action,s.v5SessionAction,disabled&&s.disabled]} onPress={onOpen}><Text style={s.actionText}>My RSVP</Text><V5NativeIcon name="arrow" size={17} colour="#0B0D14"/></Pressable>}
 </View>;
}
export function V5SavedGameList({title,games,empty,disabled=false,onSelect}:{title:string;games:SavedGame[];empty:string;disabled?:boolean;onSelect:(id:string)=>void}){
 const {s}=useThemeStyles(styles);return <View style={s.v5Section}><V5Heading title={title} caption={games.length+' saved records'}/><View style={s.v5List}>{games.length?games.map(g=><Pressable key={g.id} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={()=>onSelect(g.id)} style={s.v5Row}><View style={s.v5Date}><Text style={s.v5DateDay}>{dayText(g.scheduled_at,{day:'2-digit'})}</Text><Text style={s.v5Caption}>{dayText(g.scheduled_at,{month:'short'})}</Text></View><View style={s.grow}><Text style={s.rowTitle}>{g.location?.trim()||'Venue not recorded'}</Text><Small>{savedDate(g.scheduled_at)}</Small></View><Text style={s.status}>{gameNeedsReview(g)?'Needs review':g.status==='settled'?'Settled':g.status==='active'?'Live':g.status==='lobby'?'Lobby':'Scheduled'}</Text><V5NativeIcon name="chevron" size={16}/></Pressable>):<Small>{empty}</Small>}</View></View>;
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
 const [month,setMonth]=useState({year:today.year,month:today.month}),[selected,setSelected]=useState<number|null>(null);
 const cells=v5CalendarCells(month.year,month.month);
 const dated=useMemo(()=>games.filter(g=>['scheduled','lobby','active','settled'].includes(g.status)).map(g=>({g,date:v5CalendarDate(g.scheduled_at)})),[games]);
 const current=dated.filter(x=>x.date.year===month.year&&x.date.month===month.month);
 const visible=current.filter(x=>selected===null||x.date.day===selected).map(x=>x.g).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const move=(n:number)=>{const d=new Date(Date.UTC(month.year,month.month+n,1));setMonth({year:d.getUTCFullYear(),month:d.getUTCMonth()});setSelected(null)};
 const monthTitle=new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(month.year,month.month,1)));
 return <View style={s.v5Section} testID="v5-native-calendar">
  <View style={s.v5CalendarHead}><V5Heading title={monthTitle} caption="Recorded games and upcoming sessions"/>{onSchedule&&<Action label={selected===null?'Schedule game':'Schedule selected day'} disabled={disabled} onPress={()=>onSchedule(selected===null?undefined:[month.year,String(month.month+1).padStart(2,'0'),String(selected).padStart(2,'0')].join('-'))}/>}</View>
  <View style={s.wrap}><Action label="Previous month" secondary onPress={()=>move(-1)} disabled={disabled}/><Action label="Today" secondary onPress={()=>{setMonth({year:today.year,month:today.month});setSelected(null)}} disabled={disabled}/><Action label="Next month" secondary onPress={()=>move(1)} disabled={disabled}/></View>
  <View style={s.v5CalendarGrid}>{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><View key={d} style={s.v5CalendarCell}><Text style={s.v5CalendarLabel}>{d}</Text></View>)}{cells.map((day,i)=>{const records=day===null?[]:current.filter(x=>x.date.day===day);return <View key={'d'+i} style={s.v5CalendarCell}>{day!==null&&<Pressable accessibilityRole="button" accessibilityState={{selected:selected===day,disabled}} accessibilityLabel={day+' '+monthTitle+', '+records.length+' games'} disabled={disabled} onPress={()=>setSelected(v=>v===day?null:day)} style={[s.v5CalendarDay,selected===day&&s.v5CalendarSelected]}><Text style={[s.v5CalendarNumber,selected===day&&{color:palette.accentOnSurface}]}>{day}</Text>{!!records.length&&<View style={s.v5CalendarMarker}><Text style={s.v5CalendarCount}>{records.length}</Text></View>}</Pressable>}</View>})}</View>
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


function V5Performance({rows,complete,title,onRecords}:{rows:{game:SavedGame;player:SavedPlayer}[];complete:boolean;title:string;onRecords?:()=>void}){
 const {s,palette}=useThemeStyles(styles),[measured,setMeasured]=useState(0);
 const compact=measured<=480;
 const graph=complete?v5TrendGeometry(rows.map(r=>({date:r.game.scheduled_at,net:r.player.net as number})),compact):null;
 const scale=graph&&measured>0?measured/graph.width:0;
 return <View style={s.performancePanel} testID="v5-native-performance"><V5Heading title={title} caption="Cumulative net · settled games only"/>
  {!complete?<Small>Verify linked game records before comparing overall results.</Small>:!rows.length?<Small>No settled games in this period.</Small>:!graph?<Small>Performance totals cannot be verified.</Small>:<>
   <View style={s.performanceTotal}><Text style={[s.performanceValue,{color:graph.net>0?palette.positive:graph.net<0?palette.negative:palette.ink}]}>{currency(graph.net,true)}</Text><Small>{graph.count} reconciled saved games</Small></View>
   <View accessible accessibilityRole="image" accessibilityLabel={'Cumulative recorded net result '+currency(graph.net,true)+' across '+graph.count+' settled games. Individual values are in game history.'} onLayout={e=>setMeasured(e.nativeEvent.layout.width)} style={{width:'100%',height:scale?graph.height*scale:214,position:'relative'}}>
    {scale>0&&<>
     {graph.ticks.map(t=><React.Fragment key={t.value}><View style={{position:'absolute',top:t.y*scale,left:graph.left*scale,right:graph.right*scale,borderTopWidth:t.value===0?1.3:1,borderStyle:t.value===0?'dashed':'solid',borderColor:t.value===0?palette.muted:palette.line}}/><Text numberOfLines={1} adjustsFontSizeToFit style={{position:'absolute',textAlign:'right',left:0,width:(graph.left-9)*scale,top:t.y*scale-7*scale,fontSize:12*scale,color:palette.muted}}>{currency(t.value)}</Text></React.Fragment>)}
     {/* Fill the same under-curve polygon using native pixel strips, then
         draw the reference 2.6-unit trend and points on top. */}
     {graph.points.slice(1).flatMap((b,i)=>{const a=graph.points[i],n=Math.max(1,Math.ceil((b.x-a.x)/2));return Array.from({length:n},(_,j)=>{const fraction=(j+.5)/n,y=a.y+(b.y-a.y)*fraction;return <View key={'fill:'+i+':'+j} pointerEvents="none" style={{position:'absolute',left:(a.x+(b.x-a.x)*j/n)*scale,width:(b.x-a.x)/n*scale+.5,top:Math.min(y,graph.zero)*scale,height:Math.abs(y-graph.zero)*scale,backgroundColor:palette.accentOnSurface,opacity:.065}}/>})})}
     {graph.points.slice(1).map((b,i)=>{const a=graph.points[i],dx=(b.x-a.x)*scale,dy=(b.y-a.y)*scale,length=Math.hypot(dx,dy);return <View key={'line:'+i} pointerEvents="none" style={{position:'absolute',left:(a.x+b.x)*scale/2-length/2,top:(a.y+b.y)*scale/2-1.3*scale,width:length,height:2.6*scale,borderRadius:2*scale,backgroundColor:palette.accentOnSurface,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>})}
     {graph.points.map((point,i)=>{const radius=(i===graph.points.length-1?4.5:2.8)*scale;return <View key={'point:'+i} pointerEvents="none" style={{position:'absolute',left:point.x*scale-radius,top:point.y*scale-radius,width:radius*2,height:radius*2,borderRadius:radius,borderWidth:1.7*scale,borderColor:palette.paper,backgroundColor:palette.accentOnSurface}}/>})}
     {graph.labelIndices.map((i,j)=>{const point=graph.points[i],w=70*scale;return <Text key={'date:'+i} numberOfLines={1} style={{position:'absolute',top:(graph.height-18)*scale,left:j===0?point.x*scale:j===graph.labelIndices.length-1?point.x*scale-w:point.x*scale-w/2,width:w,textAlign:j===0?'left':j===graph.labelIndices.length-1?'right':'center',fontSize:12*scale,color:palette.muted}}>{new Date(point.date*1000).toLocaleDateString('en-AU',{day:'numeric',month:'short',timeZone:'Australia/Brisbane'})}</Text>})}
    </>}
   </View>
   {onRecords&&<Pressable accessibilityRole="button" onPress={onRecords} style={s.v5Link}><Text style={s.v5TabTextSelected}>View underlying game records →</Text></Pressable>}
   <Small>Historical records, not predictions. The selected period starts at $0.</Small>
  </>}
 </View>;
}

type ProfileSection='overview'|'history'|'financials'|'settlements';
type ProfileIdentity={viewerId:string;club?:string;role?:string;avatarUrl?:string|null;avatarEmoji?:string|null};
export function ResultsWorkspace({roomId,memberId,refreshKey,player,initialGameId='',presentation='profile',identity,initialProfileTab='overview'}:{player?:string;roomId:string;memberId:string;refreshKey:number;initialGameId?:string;presentation?:'profile'|'overview'|'history';identity?:ProfileIdentity;initialProfileTab?:ProfileSection}){
 const {s,palette}=useThemeStyles(styles);

 const [mode,setMode]=useState<'my'|'club'>(initialGameId||presentation==='history'?'club':'my'),[limit,setLimit]=useState(20),[period,setPeriod]=useState<ProfilePeriod>('all'),[reload,setReload]=useState(0),[clubLimit,setClubLimit]=useState(20);
 const periodLabel=period==='all'?'All time':period+' days';
 const [state,setState]=useState<{games:SavedGame[];leaders:Leader[];personal:{game:SavedGame;player:SavedPlayer}[];missing:number}|null>(null);
 const [profileTab,setProfileTab]=useState<ProfileSection>(initialProfileTab==='settlements'&&identity?.viewerId!==memberId?'overview':initialProfileTab),[query,setQuery]=useState(''),[resultFilter,setResultFilter]=useState<'all'|'profit'|'loss'|'even'>('all'),[month,setMonth]=useState('');
 const isProfile=presentation==='profile'&&mode==='my',ownSettlements=!!identity&&identity.viewerId===memberId;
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
      const selection=personalGamesForPeriod(self[0],memberId,games,roomId,period);missing=selection.missing;
      for(let i=0;i<selection.wanted.length;i+=4){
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
 },[roomId,memberId,mode,period,reload,refreshKey]);
 useEffect(()=>{
  let active=true;setDetail(null);setDetailError('');
  if(!detailId)return;
  getSavedGame(detailId).then(d=>verifyDetail(d,roomId,detailId)).then(d=>{if(active)setDetail(d)}).catch(e=>{if(active)setDetailError(errorText(e))});
  return()=>{active=false};
 },[roomId,detailId,reload,refreshKey]);
 function profileNavigate(value:ProfileSection){if(value==='settlements'&&!ownSettlements)return;setProfileTab(value);setDetailId('');setDetail(null);setDetailError('');if(value==='history'){setQuery('');setResultFilter('all');setMonth('')}}
 function historyFilter(value:'all'|'profit'|'loss'|'even',key=''){profileNavigate('history');setResultFilter(value);setMonth(key)}
 function changeMode(value:'my'|'club'){if(value===mode)return;setMode(value);setDetailId('');setDetail(null);setState(null);setLoading(true);}
 const net=state?.personal.reduce((sum,r)=>sum+(r.player.net as number),0);
 const complete=!!state&&!historyError&&!state.missing;
 const verified=complete&&!!state?.personal.length;
 const rows=state?.personal||[];
 const sumRecords=(key:'buy_in_total'|'cashout'|'net',subset=rows)=>{
  if(!verified||!subset.length||subset.some(r=>!isCents(r.player[key])))return null;
  const n=subset.reduce((n,r)=>n+(r.player[key] as number),0);return isCents(n)?n:null;
 };
 const financialTotal=(key:'buy_in_total'|'cashout')=>currency(sumRecords(key));
 const positives=rows.filter(r=>(r.player.net as number)>0),losses=rows.filter(r=>(r.player.net as number)<0),evens=rows.filter(r=>r.player.net===0);
 const name=player||state?.leaders.find(l=>l.user_id===memberId)?.display_name||'My player information';
 const ranks=state?.leaders.filter(l=>!l.identity_review_required&&isCents(l.total_net)).slice().sort((a,b)=>b.total_net-a.total_net||b.games_played-a.games_played||a.display_name.localeCompare(b.display_name))||[];
 const rank=ranks.findIndex(l=>l.user_id===memberId)+1;
 const monthOf=(g:SavedGame)=>{const d=v5CalendarDate(g.scheduled_at);return d.year+'-'+String(d.month+1).padStart(2,'0')};
 const monthTitle=(key:string)=>new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(key+'-01T00:00:00Z'));
 const filtered=rows.filter(r=>(!month||monthOf(r.game)===month)&&(!query.trim()||((r.game.location||'')+' '+savedDate(r.game.scheduled_at)).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))&&(resultFilter==='all'||(resultFilter==='profit'?(r.player.net as number)>0:resultFilter==='loss'?(r.player.net as number)<0:r.player.net===0)));
 const metric=(label:string,value:string,description:string,run:()=>void,tone?:number|null)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label+', '+value+', '+description} onPress={run} style={s.profileMetric}><Text style={s.v5Caption}>{label}</Text><Text style={[s.profileMetricValue,tone!=null&&{color:tone<0?palette.negative:tone>0?palette.positive:palette.ink}]}>{value}</Text><Text style={s.v5Caption}>{description}</Text></Pressable>;
 const amounts=(buy:unknown,cashout:unknown,net:unknown)=><View style={s.profileAmounts}><View><Text style={s.v5Caption}>Buy-ins</Text><Text style={s.profileMoney}>{currency(buy)}</Text></View><View><Text style={s.v5Caption}>Cash-out</Text><Text style={s.profileMoney}>{currency(cashout)}</Text></View><View><Text style={s.v5Caption}>Net</Text><Amount value={net} sign/></View></View>;
 const recordRows=(list:typeof rows)=><View style={s.v5List}>{list.map(r=><Pressable key={r.game.id} accessibilityRole="button" onPress={()=>setDetailId(r.game.id)} style={s.profileRecord}><View style={s.grow}><Text style={s.rowTitle}>{r.game.location||'Venue not recorded'}</Text><Small>{savedDate(r.game.scheduled_at)}</Small></View>{amounts(r.player.buy_in_total,r.player.cashout,r.player.net)}<V5NativeIcon name="chevron" size={16}/></Pressable>)}{!list.length&&<Small>No saved records for this selection.</Small>}</View>;
 return <>
  <View style={s.v5Section} testID="v5-native-results">
   {isProfile?<View style={s.profileBanner} testID="v5-native-profile">
    <View style={s.profileIdentity}><V5Avatar name={name} url={identity?.avatarUrl} emoji={identity?.avatarEmoji} large/><View style={s.grow}>{rank>0&&<Text style={s.profileRank}>Rank #{rank} · All-time</Text>}<Text accessibilityRole="header" style={s.profileName}>{name}</Text><Text style={s.v5SessionCaption}>{[identity?.role,identity?.club].filter(Boolean).join(' · ')||'Linked club records'}</Text></View></View>
    <View style={s.profileNet}><Text style={s.v5SessionCaption}>Recorded net result</Text><Text style={[s.profileNetValue,{color:verified&&isCents(net)?net<0?'#FF837D':net>0?'#47D6A1':'#F5F5EF':'#F5F5EF'}]}>{verified&&isCents(net)?currency(net,true):'—'}</Text><Text style={s.v5SessionCaption}>{periodLabel} · {state?rows.length+' verified games':'Checking saved records'}</Text></View>
   </View>:<V5Heading title={presentation==='history'?'Saved sessions':player?player+' · results':'My performance'} caption="Verified results from settled games."/>}
   {isProfile&&<V5SectionTabs<ProfileSection> label="Player profile sections" value={profileTab} options={[{id:'overview',label:'Overview'},{id:'history',label:'Game history'},{id:'financials',label:'Financials'},...(ownSettlements?[{id:'settlements' as const,label:'Settlements'}]:[])]} onChange={profileNavigate}/>}
   {presentation==='profile'&&mode==='club'&&<Action label="Return to player profile" secondary onPress={()=>changeMode('my')}/>}
   {mode==='my'&&(!isProfile||profileTab!=='settlements')&&<View style={s.profilePeriod}><Text style={s.v5Caption}>{periodLabel} · Linked saved records</Text><View style={s.wrap}>{(['30','90','all'] as const).map(value=><Pressable key={value} accessibilityRole="button" accessibilityState={{selected:period===value}} onPress={()=>{if(period!==value){setState(null);setLoading(true);setPeriod(value);setDetailId('');setMonth('');setLimit(20)}}} style={[s.v5Segment,period===value&&s.v5SegmentSelected]}><Text style={[s.v5TabText,period===value&&s.v5TabTextSelected]}>{value==='all'?'All time':value+' days'}</Text></Pressable>)}</View></View>} 
   {isProfile&&profileTab==='settlements'&&ownSettlements?<><V5Heading title="Settlement position" caption="Your authorised saved transfer records · all recorded sessions"/><PaymentsWorkspace key={'profile-payments:'+roomId+':'+memberId} roomId={roomId} memberId={memberId} refreshKey={refreshKey}/></>:loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:state&&<>
    {mode==='my'&&<>
     {!!historyError&&<Small>{historyError}</Small>}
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
      <V5Performance rows={rows} complete={complete} title="Performance over time" onRecords={()=>historyFilter('all')}/>
      <V5Heading title="Player activity" caption="Linked club records"/>
      <View style={s.v5List}>{[['Club membership',identity?.role||'Not recorded'],['Last played',rows[0]?savedDate(rows[0].game.scheduled_at):'Not verified'],['All-time games',rank>0&&isCents(ranks[rank-1]?.games_played)?String(ranks[rank-1].games_played):'Not verified'],['Selected profitable games',verified?String(positives.length):'—'],['Selected loss-making games',verified?String(losses.length):'—']].map(([label,value])=><View key={label} style={s.row}><Text style={[s.v5Caption,s.grow]}>{label}</Text><Text style={[s.rowTitle,{textAlign:'right',maxWidth:'62%'}]}>{value}</Text></View>)}</View>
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
      <V5Heading title="Game financials" caption="Saved buy-ins and cash-outs, not payment transfers"/>
      <View style={s.profileMetrics}>{metric('Total buy-ins',financialTotal('buy_in_total'),'Saved entries',()=>historyFilter('all'))}{metric('Total cash-outs',financialTotal('cashout'),'Underlying sessions',()=>historyFilter('all'))}{metric('Net result',verified&&isCents(net)?currency(net,true):'—','Recorded settled results',()=>historyFilter('all'),net)}</View>
      <V5Heading title="Monthly statement" caption="Select a month for its game records"/>
      <View style={s.v5List}>{[...new Set(rows.map(r=>monthOf(r.game)))].map(key=>{const group=rows.filter(r=>monthOf(r.game)===key);return <Pressable key={key} accessibilityRole="button" onPress={()=>historyFilter('all',key)} style={s.profileRecord}><View style={s.grow}><Text style={s.rowTitle}>{monthTitle(key)}</Text><Small>{group.length} verified games</Small></View>{amounts(sumRecords('buy_in_total',group),sumRecords('cashout',group),sumRecords('net',group))}<V5NativeIcon name="chevron" size={16}/></Pressable>})}</View>
      <Small>Game results and payment transfers are different. A positive result does not establish that money has been received. Unverified amounts are not estimated.</Small>
     </>:<>
      <View style={s.stats}><Stat label="Verified games" value={String(rows.length)}/><Stat label="Recorded net" value={verified&&isCents(net)?currency(net,true):'—'}/></View>
      <View style={s.stats}><Stat label="Recorded buy-ins" value={financialTotal('buy_in_total')}/><Stat label="Recorded cash-outs" value={financialTotal('cashout')}/><Stat label="Profitable games" value={verified?String(positives.length):'—'}/><Stat label="Average per game" value={verified&&isCents(net)?currency(Math.round(net/rows.length),true):'—'}/></View>
      <V5Performance rows={rows} complete={complete} title="Your performance"/>
      {recordRows(rows.slice(0,limit))}{rows.length>limit&&<Action label="Show more saved records" secondary onPress={()=>setLimit(n=>n+20)}/>}
     </>}
     <Small>Only account-linked saved records are counted. No automatic name matching.</Small>
    </>}
    {mode==='club'&&(state.games.length?state.games.slice(0,clubLimit).map(g=><Pressable key={g.id} accessibilityRole="button" onPress={()=>setDetailId(g.id)} style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{savedDate(g.scheduled_at)}</Text><Small>{g.location||'Venue not recorded'}{g.historical_import?' · Imported history':''}</Small></View><Text style={s.link}>View ›</Text></Pressable>):<Small>No completed games yet.</Small>)}
    {mode==='club'&&state.games.length>clubLimit&&<Action label="Show more saved games" secondary onPress={()=>setClubLimit(v=>v+20)}/>}
   </>}
  </View>
  {!!detailId&&<Panel title={detail?savedDate(detail.scheduled_at):'Game details'} kicker="SAVED RECORD">
   <Action label="Close details" onPress={()=>{setDetailId('');setDetail(null);setDetailError('')}} secondary/>
   {detailError?<Failure message={detailError} retry={()=>setReload(x=>x+1)}/>:!detail?<Spinner/>:<>
    <NativeGameHub key={'saved-hub:'+roomId+':'+detail.id+':'+memberId} game={detail} viewerId={memberId} refreshKey={refreshKey+reload} onRefresh={()=>setReload(v=>v+1)}/>
    <Small>{detail.location||'Venue not recorded'} · {detail.players.length} players</Small>
    {(detail.historical_import||detail.payment_history==='unverified')&&<Text style={s.notice}>Reviewed historical results. Payment evidence was not imported.</Text>}
    {detail.players.map(p=><View key={p.user_id} style={s.resultRow}>
     <View style={s.row}><Text style={[s.rowTitle,s.grow]}>{p.display_name}</Text><Amount value={p.net} sign/></View>
     <View style={s.stats}><Stat label="Buy-ins" value={String(p.buy_ins)}/><Stat label="Recorded in" value={currency(p.buy_in_total)}/><Stat label="Cash-out" value={currency(p.cashout)}/></View>
    </View>)}
    <Small>These are stored results. Missing fields are not estimated.</Small>
   </>}
  </Panel>}
 </>;
}

export function PaymentsWorkspace({roomId,memberId,refreshKey}:{roomId:string;memberId:string;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 type Projection=ReturnType<typeof personalLedger>;
 const [data,setData]=useState<Projection|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[reload,setReload]=useState(0),[filter,setFilter]=useState<'open'|'all'>('open');
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  let active=true;setData(null);setLoading(true);setError('');
  getRoomLedger(roomId).then(r=>personalLedger(r,roomId,memberId)).then(p=>{if(active)setData(p)}).catch(e=>{if(active)setError(errorText(e))}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[roomId,memberId,refreshKey,reload]);
 async function perform(expected:Projection['items'][number],action:PaymentAction){
  if(lock.current||!alive.current)return;
  const id=expected.transfer.id,gameId=expected.game.id;
  lock.current=true;setBusy(true);setNotice('');
  try{
   const [records,control]=await Promise.all([getRoomLedger(roomId),getSettlementControl(gameId)]);
   if(!alive.current)return;
   const projection=personalLedger(records,roomId,memberId),row=projection.items.find(r=>r.transfer.id===id&&r.game.id===gameId);
   if(!row||control.game_id!==gameId||row.transfer.amount!==expected.transfer.amount||row.transfer.status!==expected.transfer.status||row.transfer.from!==expected.transfer.from||row.transfer.to!==expected.transfer.to||!paymentAction(row.transfer,memberId,control.enabled).includes(action))throw Error('This payment is not available for that action. Refresh or ask your host.');
   const result=await respondToPayment(gameId,id,action).catch(e=>{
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
  if(busy)return;
  const title=action==='sent'?'Confirm money already sent':action==='received'?'Confirm money actually received':'Report money not received';
  Alert.alert(title,currency(row.transfer.amount)+' · '+row.counterparty+'. This updates the PKR record only. It does not transfer funds.',[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:()=>void perform(row,action)}]);
 }
 const visible=data?.items.filter(r=>filter==='all'||r.transfer.status!=='paid')||[];
 return <View style={s.v5Section} testID="v5-native-payments">
  <Small>Only transfers recorded against your verified account are included. The host must start settlement before confirmations are available. PKR does not send money.</Small>
  {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(n=>n+1)}/>:data&&<>
   <View style={s.v5Balance}><Text style={s.v5SessionStatus}>YOUR OUTSTANDING SETTLEMENTS</Text><Text style={s.v5BalanceValue}>{isCents(data.payable+data.receivable+data.awaiting)?currency(data.payable+data.receivable+data.awaiting):'Not recorded'}</Text><Text style={s.v5SessionCaption}>Verified personal settlement records</Text><View style={s.v5BalanceMetrics}><View style={s.grow}><Text style={s.v5SessionCaption}>Recorded to pay</Text><Text style={s.v5SessionValue}>{currency(data.payable)}</Text></View><View style={s.grow}><Text style={s.v5SessionCaption}>Recorded to receive</Text><Text style={s.v5SessionValue}>{currency(data.receivable)}</Text></View></View><Text style={s.v5SessionCaption}>Awaiting receipt confirmation · {currency(data.awaiting)}</Text><Pressable accessibilityRole="button" style={[s.action,s.v5SessionAction,busy&&s.disabled]} disabled={busy} onPress={()=>setFilter('all')}><Text style={s.actionText}>View ledger</Text><V5NativeIcon name="arrow" size={17} colour="#0B0D14"/></Pressable></View>
   {!!(data.historicalGames||data.unverified)&&<Text style={s.notice}>Historical payment evidence is unverified for {data.historicalGames} imported game(s) and {data.unverified} legacy transfer(s). Those amounts are excluded from totals.</Text>}
   <V5SectionTabs<'open'|'all'> label="Payment sections" value={filter} options={[{id:'open',label:'Balances'},{id:'all',label:'Ledger'}]} disabled={busy} onChange={setFilter}/><V5Heading title={filter==='open'?'Outstanding balances':'Transaction ledger'} caption={visible.length+' saved records'}/>
   {!visible.length&&<Small>No matching recorded transfers for this account. This does not establish that all historical games were paid.</Small>}
   {visible.map(row=><View style={s.transfer} key={row.transfer.id}>
    <View style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{row.direction==='pay'?'To ':'From '}{row.counterparty}</Text><Small>{savedDate(row.game.scheduled_at)}</Small></View><Text style={[s.amount,{color:row.direction==='pay'?palette.negative:palette.positive}]}>{currency(row.transfer.amount)}</Text></View>
    <Text style={s.status}>{paymentStatus(row.transfer.status)}</Text>
    {paymentAction(row.transfer,memberId,true).map(a=><Action key={a} secondary disabled={busy} label={a==='sent'?'Mark as already sent':a==='received'?'Confirm received':'Report not received'} onPress={()=>confirm(row,a)}/>)}
   </View>)}
   {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}
   <Action label="Refresh payment records" secondary disabled={busy} onPress={()=>setReload(n=>n+1)}/>
  </>}
 </View>;
}


export function V5ClubPayments({roomId,memberId,refreshKey,onReviewGame}:{roomId:string;memberId:string;refreshKey:number;onReviewGame:(id:string)=>void}){
 const {s,palette}=useThemeStyles(styles);
 const [data,setData]=useState<ReturnType<typeof verifiedManagerLedger>|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
 const [filter,setFilter]=useState<'open'|'pay'|'receipt'|'all'|'disputes'|'paid'>('open');
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const alive=useRef(false),lock=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 type Row=ReturnType<typeof verifiedManagerLedger>['items'][number];
 async function verifiedRoster(){
  const [identity,roster]=await Promise.all([getMe(),getRoomDetail(roomId)]);
  if(identity.id!==memberId||roster.id!==roomId||!Array.isArray(roster.members)||
   !roster.members.some(m=>m.id===memberId&&['host','cohost'].includes(m.role)))throw Error('Verified host or co-host access is required.');
  return roster;
 }
 async function confirmPaid(expected:Row){
  if(lock.current||!alive.current)return;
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
   const response=await recordManagerPaid(current.game.id,current.transfer.id).catch(e=>{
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
  Alert.alert('Record this as paid?',currency(row.transfer.amount)+' · '+row.transfer.from_name+' to '+row.transfer.to_name+'. Check that the recipient has actually received this amount. This updates the saved PKR record only; no funds move.',[{text:'Cancel',style:'cancel'},{text:'Record paid',onPress:()=>void confirmPaid(row)}]);
 }
 useEffect(()=>{let active=true;setData(null);setLoading(true);setError('');
  async function load(){try{
   await verifiedRoster();
   if(!active)return;
   const ledger=await getRoomLedger(roomId);
   const fresh=await verifiedRoster();
   const verified=verifiedManagerLedger(ledger,roomId,memberId,fresh);
   if(active)setData(verified);
  }catch(e){if(active)setError(errorText(e))}finally{if(active)setLoading(false)}}
  void load();return()=>{active=false};
 },[roomId,memberId,refreshKey,reload]);
 const visible=data?.items.filter(({transfer:t})=>filter==='all'||(filter==='open'?['owed','not_received','payer_claimed'].includes(t.status):filter==='pay'?['owed','not_received'].includes(t.status):filter==='receipt'?t.status==='payer_claimed':filter==='paid'?t.status==='paid':t.status==='not_received'))||[];
 return <View style={s.v5Section} testID="v5-native-club-payments">
  {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(n=>n+1)}/>:data&&<>
   <View style={s.v5Balance}><Text style={s.v5SessionStatus}>OUTSTANDING SETTLEMENTS</Text><Text style={s.v5BalanceValue}>{currency(data.outstanding)}</Text><Text style={s.v5SessionCaption}>{data.historicalGames||data.unverified?'Partial recorded history · unverified amounts excluded':'Verified saved club transfers'}</Text><Action label="View ledger" disabled={busy} onPress={()=>setFilter('all')}/></View>
   <View style={s.profileMetrics}>{([{label:'Awaiting payment',value:data.awaitingPayment,filter:'pay'},{label:'Awaiting receipt',value:data.awaitingReceipt,filter:'receipt'},{label:'Reported not received',value:data.disputed,filter:'disputes'},{label:'Confirmed transfers',value:data.confirmed,filter:'paid'}] as const).map(m=><Pressable key={m.label} accessibilityRole="button" disabled={busy} onPress={()=>setFilter(m.filter)} style={s.profileMetric}><Text style={s.v5Caption}>{m.label}</Text><Text style={s.profileMetricValue}>{currency(m.value)}</Text><Small>View records ›</Small></Pressable>)}</View>
   <V5SectionTabs<'open'|'pay'|'receipt'|'all'|'disputes'> label="Payment sections" value={filter==='paid'?'all':filter} disabled={busy} options={[{id:'open',label:'Balances'},{id:'pay',label:'Awaiting payment'},{id:'receipt',label:'Awaiting receipt'},{id:'all',label:'Ledger'},{id:'disputes',label:'Disputes'}]} onChange={setFilter}/>
   <V5Heading title={filter==='paid'?'Confirmed transfers':filter==='all'?'Transfer ledger':filter==='disputes'?'Disputes':'Saved settlement obligations'} caption={visible.length+' saved records'}/>
   <View style={s.v5List}>{visible.map(row=>{const {transfer:t,game:g}=row;const own=t.from===memberId||t.to===memberId;return <View key={t.id} style={s.managerTransfer}><Pressable accessibilityRole="button" disabled={busy} accessibilityLabel={'Review '+t.from_name+' to '+t.to_name+', '+currency(t.amount)+', '+paymentStatus(t.status)} onPress={()=>onReviewGame(g.id)} style={s.v5Row}><View style={s.grow}><Text style={s.rowTitle}>{t.from_name} → {t.to_name}</Text><Small>{savedDate(g.scheduled_at)} · {paymentStatus(t.status)}</Small></View><Text style={s.amount}>{currency(t.amount)}</Text><V5NativeIcon name="chevron" size={16}/></Pressable>{canRecordManagerPaid(row)&&!own&&<Pressable accessibilityRole="button" accessibilityLabel={'Record paid: '+t.from_name+' to '+t.to_name+', '+currency(t.amount)} disabled={busy} onPress={()=>reviewPaid(row)} style={s.managerPaidAction}><V5NativeIcon name="wallet" size={17}/><Text style={s.v5TabTextSelected}>Record paid</Text></Pressable>}{canRecordManagerPaid(row)&&own&&<Small>For your own payment or receipt, use My records.</Small>}</View>})}{!visible.length&&<Small>No matching saved transfers.</Small>}</View>
   <Small>Select a transfer to open its actual saved game and settlement administration controls. PKR does not transfer funds.</Small>
   <Action label="Refresh payment records" secondary disabled={busy} onPress={()=>setReload(n=>n+1)}/>
  </>}
  {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}
 </View>;
}

export function ClubWorkspace({room,refreshKey,viewer,section='all',preview=false,onAllStandings}:{viewer:string;room:Room;refreshKey:number;section?:'players'|'standings'|'all';preview?:boolean;onAllStandings?:()=>void}){
 const {s,palette}=useThemeStyles(styles);

 const [focus,setFocus]=useState(''),[leaderFocus,setLeaderFocus]=useState('');
 const [query,setQuery]=useState(''),[roleFilter,setRoleFilter]=useState<'all'|'admins'|'players'>('all'),[rankQuery,setRankQuery]=useState('');
 const [members,setMembers]=useState<RoomMember[]|null>(null),[leaders,setLeaders]=useState<Leader[]|null>(null),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const showPlayers=section!=='standings',showStandings=section!=='players';
 useEffect(()=>{
  let active=true;setMembers(null);setLeaders(null);setError('');
  Promise.all([showPlayers?getRoomDetail(room.id):Promise.resolve(null),showStandings?getLeaders(room.id):Promise.resolve(null)]).then(([r,ls])=>{
   if(!active)return;
   if(showPlayers&&(!r||r.id!==room.id||!Array.isArray(r.members)))throw Error('Club member records could not be verified.');
   if(showStandings&&!Array.isArray(ls))throw Error('Club standings could not be verified.');
   if(r)setMembers(r.members);
   if(ls)setLeaders(ls.filter(l=>!l.identity_review_required&&isCents(l.games_played)&&l.games_played>=0&&isCents(l.total_net)));
  }).catch(e=>{if(active)setError(errorText(e))});
  return()=>{active=false};
 },[room.id,refreshKey,reload,showPlayers,showStandings]);
 const visibleMembers=(members||[]).filter(m=>(!query.trim()||m.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))&&(roleFilter==='all'||(roleFilter==='admins'?m.role==='host'||m.role==='cohost':m.role!=='host'&&m.role!=='cohost')));
 const orderedLeaders=(leaders||[]).slice().sort((a,b)=>b.total_net-a.total_net||b.games_played-a.games_played||a.display_name.localeCompare(b.display_name));
 const visibleLeaders=preview?orderedLeaders.slice(0,5):orderedLeaders.filter(l=>l.display_name.toLocaleLowerCase().includes(rankQuery.trim().toLocaleLowerCase()));
 const selectedMember=showPlayers?members?.find(m=>m.id===focus):undefined,selectedLeader=showStandings?leaders?.find(l=>l.user_id===leaderFocus):undefined;
 if(selectedMember)return <View style={s.v5Section}><Pressable accessibilityRole="button" onPress={()=>setFocus('')} style={s.v5Link}><Text style={s.v5TabTextSelected}>‹ Back to Players</Text></Pressable><MemberCard key={room.id+':'+selectedMember.id} member={selectedMember} room={room} viewer={viewer} refreshKey={refreshKey}/></View>;
 if(selectedLeader)return <View style={s.v5Section}><Pressable accessibilityRole="button" onPress={()=>setLeaderFocus('')} style={s.v5Link}><Text style={s.v5TabTextSelected}>‹ Back to Results</Text></Pressable><ResultsWorkspace key={room.id+':'+selectedLeader.user_id} roomId={room.id} memberId={selectedLeader.user_id} refreshKey={refreshKey} player={selectedLeader.display_name} identity={{viewerId:viewer,club:room.name}}/></View>;
 return <>
  {showPlayers&&<View style={s.v5Section} testID="v5-native-directory">
   <V5Heading title="Club directory" caption={members?members.length+' approved members · Select a player for details':'Checking approved members'}/>
   <TextInput accessibilityLabel="Search players" value={query} onChangeText={setQuery} placeholder="Search players" placeholderTextColor={palette.muted} style={s.v5Search}/>
   <View style={s.wrap}>{(['all','admins','players'] as const).map(role=><Pressable key={role} accessibilityRole="button" accessibilityState={{selected:role===roleFilter}} onPress={()=>setRoleFilter(role)} style={[s.v5Segment,role===roleFilter&&s.v5SegmentSelected]}><Text style={[s.v5TabText,role===roleFilter&&s.v5TabTextSelected]}>{role==='all'?'All':role==='admins'?'Admins':'Players'}</Text></Pressable>)}</View>
   {error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!members?<Spinner/>:<View style={s.v5List}>{visibleMembers.map(m=><View key={m.id}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:focus===m.id}} onPress={()=>setFocus(focus===m.id?'':m.id)} style={s.v5Row}>
     <V5Avatar name={m.name} url={m.avatar_url}/><View style={s.grow}><Text style={s.rowTitle}>{m.name}</Text><Small>{m.role==='host'?'Host':m.role==='cohost'?'Co-host':'Player'}</Small></View><V5NativeIcon name="chevron" size={16}/>
    </Pressable>
   </View>)}{!visibleMembers.length&&<Small>No members match this selection.</Small>}</View>}
  </View>}
  {showStandings&&<View style={s.v5Section} testID="v5-native-standings">
   <View style={s.v5CalendarHead}><V5Heading title="Club leaderboard" caption="All-time saved standings"/>{preview&&onAllStandings&&<Pressable accessibilityRole="button" onPress={onAllStandings} style={s.v5Link}><Text style={s.v5TabTextSelected}>All players ›</Text></Pressable>}</View>
   {!preview&&<TextInput accessibilityLabel="Search standings by player" value={rankQuery} onChangeText={setRankQuery} placeholder="Search players" placeholderTextColor={palette.muted} style={s.v5Search}/>}
   {error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!leaders?<Spinner/>:!visibleLeaders.length?<Small>No verified standings to show.</Small>:<View style={s.v5List}>{visibleLeaders.map(l=><View key={l.user_id}><Pressable style={s.v5Row} accessibilityRole="button" accessibilityState={{expanded:leaderFocus===l.user_id}} onPress={()=>setLeaderFocus(leaderFocus===l.user_id?'':l.user_id)}><Text style={[s.v5Rank,orderedLeaders[0]?.user_id===l.user_id&&s.v5RankFirst]}>{String(orderedLeaders.findIndex(x=>x.user_id===l.user_id)+1).padStart(2,'0')}</Text><V5Avatar name={l.display_name}/><View style={s.grow}><Text style={s.rowTitle}>{l.display_name}</Text><Small>{l.games_played} games · {l.games_won} profitable</Small></View><Amount value={l.total_net} sign/><V5NativeIcon name="chevron" size={16}/></Pressable></View>)}</View>}
   <Small>Entries requiring identity review are excluded. Historical results only.</Small>
  </View>}
  {section==='all'&&(room.role==='host'||room.role==='cohost')&&<Panel title="Host workspace">
   <Small>Native host controls include planning, hand records, the tournament clock and reviewed cash-game finalisation. Remaining advanced settings and settlement reviews are available in the existing browser console.</Small>
   <Action label="Open PKR host console ↗" onPress={()=>void openWebWorkspace(room.id)}/>
  </Panel>}
 </>;
}

const styles=(palette:Palette)=>StyleSheet.create({
 managerTransfer:{gap:6,paddingBottom:10,minWidth:0},managerPaidAction:{alignSelf:'flex-end',flexDirection:'row',alignItems:'center',gap:6,minHeight:44,paddingHorizontal:10,borderRadius:8,borderWidth:1,borderColor:palette.line},
 performancePanel:{backgroundColor:palette.paper,borderColor:palette.line,borderWidth:1,borderRadius:14,padding:17,gap:12,minWidth:0},
 performanceTotal:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',gap:8},
 performanceValue:{fontSize:29,lineHeight:35,fontWeight:'700',letterSpacing:-1.45,fontVariant:['tabular-nums']},

 profileBanner:{backgroundColor:'#18243A',borderColor:'#34466A',borderWidth:1,borderRadius:16,padding:19,gap:18},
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
 v5Section:{gap:17,minWidth:0},v5Heading:{fontSize:19,lineHeight:24,fontWeight:'700',letterSpacing:-.5,color:palette.ink},v5Caption:{fontSize:11,lineHeight:16,color:palette.muted},
 v5List:{borderTopWidth:1,borderColor:palette.line,minWidth:0},v5Row:{minHeight:72,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12,borderBottomWidth:1,borderColor:palette.line},
 v5Avatar:{width:38,height:38,borderRadius:19,backgroundColor:'#284358',borderWidth:1,borderColor:'#59718C',alignItems:'center',justifyContent:'center',overflow:'hidden'},v5AvatarText:{color:'#D7E8FB',fontSize:12,fontWeight:'600'},
 v5Rank:{width:24,fontSize:12,color:palette.muted,fontVariant:['tabular-nums']},v5RankFirst:{color:palette.accentOnSurface,fontWeight:'700'},
 v5Search:{minHeight:44,paddingHorizontal:12,borderRadius:8,borderWidth:1,borderColor:palette.line,backgroundColor:palette.paper,color:palette.ink,fontSize:16},
 v5Segment:{minHeight:44,justifyContent:'center',alignItems:'center',paddingHorizontal:14,borderWidth:1,borderColor:palette.line,borderRadius:8},v5SegmentSelected:{backgroundColor:palette.raised,borderColor:palette.accentOnSurface},
 v5Link:{minHeight:44,justifyContent:'center'},
 v5Date:{width:48,minHeight:48,alignItems:'center',justifyContent:'center',gap:1,borderWidth:1,borderColor:palette.line,borderRadius:9,backgroundColor:palette.paper},v5DateDay:{fontSize:18,fontWeight:'700',color:palette.ink},
 v5CalendarHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'},
 v5CalendarGrid:{flexDirection:'row',flexWrap:'wrap'},v5CalendarCell:{width:'14.285714%',padding:2},v5CalendarLabel:{textAlign:'center',fontSize:10,paddingVertical:8,color:palette.muted},v5CalendarDay:{borderWidth:1,borderColor:palette.line,borderRadius:8,backgroundColor:palette.paper,minHeight:48,padding:4,gap:4},v5CalendarSelected:{borderColor:palette.accentOnSurface,backgroundColor:palette.raised},v5CalendarNumber:{fontSize:12,fontWeight:'600',color:palette.ink},v5CalendarMarker:{alignSelf:'flex-start',borderRadius:6,paddingHorizontal:5,paddingVertical:1,backgroundColor:palette.raised},v5CalendarCount:{fontSize:10,color:palette.ink,fontWeight:'600'},
 v5Session:{position:'relative',borderWidth:1,borderColor:'#34466A',backgroundColor:'#18243A',borderRadius:14,padding:19,gap:17,overflow:'hidden'},v5SessionContent:{maxWidth:'74%',gap:7},v5SessionMeta:{flexDirection:'row',gap:7,alignItems:'center',flexWrap:'wrap'},v5SessionStatus:{color:'#C6D3E7',fontSize:10,fontWeight:'700',letterSpacing:.8},v5SessionDate:{color:'#C6D3E7',fontSize:11},v5SessionTitle:{color:'#F5F5EF',fontSize:29,lineHeight:32,fontWeight:'700',letterSpacing:-1},v5SessionCaption:{color:'#C6D3E7',fontSize:11,lineHeight:17},v5SessionStats:{flexDirection:'row',gap:18,flexWrap:'wrap',marginTop:9},v5SessionValue:{color:'#F5F5EF',fontSize:22,fontWeight:'700',fontVariant:['tabular-nums'],letterSpacing:-.6},v5SessionAction:{flexDirection:'row',justifyContent:'space-between',gap:10,alignSelf:'flex-start',borderRadius:8},
 v5Balance:{backgroundColor:'#18243A',borderWidth:1,borderColor:'#34466A',borderRadius:16,padding:19,gap:11},v5BalanceValue:{color:'#F5F5EF',fontSize:36,lineHeight:40,letterSpacing:-1.6,fontWeight:'700',fontVariant:['tabular-nums']},v5BalanceMetrics:{flexDirection:'row',flexWrap:'wrap',gap:13},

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
