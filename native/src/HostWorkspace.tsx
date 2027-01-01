import {prepareOffline,forgetOfflineGame,OfflineTable} from './OfflineTable';
import {OfflineClock,forgetOfflineClock} from './OfflineClock';
import {OfflineHand} from './OfflineHand';
import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import LivePlay from './LivePlay';
import {SettlementDesk} from './SettlementDesk';
import {DraftTray} from './DraftTray';
import {OfflineRead} from './api';
import {liveRefresh} from './live-refresh';
import {finaliseReviewed} from './settlement-review';
import React,{useEffect,useRef,useState} from 'react';
import {AppState,ActivityIndicator,Alert,Pressable,Share,StyleSheet,Text,TextInput,View,ScrollView,useWindowDimensions} from 'react-native';
import {Action,Panel,openWebWorkspace} from './NativeWorkspace';
import GameTools from './GameTools';
import NativeGameHub from './NativeGameHub';
import TournamentWorkspace from './TournamentWorkspace';
import {GamePlanningWorkspace} from './PlanningWorkspace';
import {NativeTemplates} from './NativePlanningTools';
import {NativeTournamentCreate} from './NativeTournamentCreate';
import {initialTournament,buildTournament,assertSavedTournament,type TournamentFormat} from './tournament-create';
import {getTournamentCreateCapabilities,getTournament,getMe} from './api';
import type {GameTemplate} from './host-planning';
import {reviewedCashClose,requestId} from './game-tools-logic';
import {closeSavedCash} from './api';
import {getGames,getLiveGame,getRoomDetail,createGame,startGame,assignSeat,removeSeat,updateBuyin,updateCashout,getActorHistory,nativeWebOrigin} from './api';
import type {Room,RoomMember} from './api';
import {currency,savedDate,verifyGames,upcomingGames,gameNeedsReview,type SavedGame} from './records';
import {verifyLive,canEdit,reviewedPlayer,buyinBody,cashoutBody,totals,scheduleInput,auditChanges,type LiveDetail,type LivePlayer,type AuditRow,type ScheduleInput} from './host-records';

const errorText=(e:unknown)=>e instanceof Error?e.message:'PKR request could not be confirmed.';
const open=(g:SavedGame)=>g.status==='scheduled'||g.status==='lobby'||g.status==='active';
const dollars=(n:number|null|undefined)=>typeof n==='number'?(n/100).toFixed(2):'';
function Field({label,value,onChange,placeholder='',numeric=false,secret=false,disabled=false}:{label:string;value:string;onChange:(s:string)=>void;placeholder?:string;numeric?:boolean;secret?:boolean;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <View style={s.fieldBox}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={palette.muted} keyboardType={numeric?'decimal-pad':'default'} autoCorrect={false} autoCapitalize="none" secureTextEntry={secret} editable={!disabled} style={s.field}/></View>;
}
function Choice({label,selected,onPress,disabled=false}:{label:string;selected:boolean;onPress:()=>void;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress} style={[s.choice,selected?s.selected:null,disabled?s.disabled:null]}><Text style={[s.choiceText,selected?s.selectedText:null]}>{label}</Text></Pressable>;
}
function Body({children}:React.PropsWithChildren){
 const {s,palette}=useThemeStyles(styles);
 return <Text style={s.body}>{children}</Text>}
function Stat({label,value}:{label:string;value:string}){
 const {s,palette}=useThemeStyles(styles);
 return <View style={s.stat}><Text style={s.label}>{label}</Text><Text style={s.amount}>{value}</Text></View>}
function Money({value,signed=false}:{value:number|null|undefined;signed?:boolean}){
 const {s,palette}=useThemeStyles(styles);
 return <Text style={[s.money,signed&&typeof value==='number'&&value!==0?{color:value>0?palette.positive:palette.negative}:null]}>{currency(value,signed)}</Text>}
function confirm(title:string,message:string,action:()=>void){
 Alert.alert(title,message,[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:action}]);
}
function playerEqual(a:LivePlayer,b:LivePlayer){return a.user_id===b.user_id&&a.display_name===b.display_name&&a.seat_number===b.seat_number&&a.buy_ins===b.buy_ins&&a.buy_in_total===b.buy_in_total&&a.cashout===b.cashout&&a.revision===b.revision;}
export function LiveWorkspace({roomId,gameId,memberId,refreshKey}:{roomId:string;gameId:string;memberId:string;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const [game,setGame]=useState<LiveDetail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const watcher=useRef<ReturnType<typeof liveRefresh<LiveDetail>>|null>(null);
 const previousKey=useRef(refreshKey);
 useEffect(()=>{
  setGame(null);setLoading(true);setError('');
  const poll=liveRefresh(async()=>verifyLive(await getLiveGame(gameId),roomId,gameId),
   data=>{setGame(data);setError('');setLoading(false)},
   (e,delay)=>{setGame(null);setError(errorText(e)+' Retrying in '+delay/1000+' seconds.');setLoading(false)});
  watcher.current=poll;
  const foreground=(state:string)=>{
   if(state!=='active'){setGame(null);setLoading(true)}
   poll.foreground(state==='active');
  };
  const subscription=AppState.addEventListener('change',foreground);
  foreground(AppState.currentState??'active');
  return()=>{subscription.remove();poll.stop();watcher.current=null};
 },[roomId,gameId,memberId]);
 useEffect(()=>{
  if(previousKey.current!==refreshKey){previousKey.current=refreshKey;void watcher.current?.refresh()}
 },[refreshKey]);
 const self=game?.players.find(p=>p.user_id===memberId);
 return <Panel title="Live table" kicker="SAVED GAME RECORD">
  {loading?<ActivityIndicator color={palette.accentOnSurface}/>:error?<><Text accessibilityRole="alert" style={s.notice}>{error}</Text><Action label="Retry now" secondary onPress={()=>{setLoading(true);void watcher.current?.refresh()}}/></>:game&&<>
   <Body>{savedDate(game.scheduled_at)} · {game.status}</Body>
   {self?<View style={s.ledger}><Stat label="Your recorded buy-ins" value={currency(self.buy_in_total)}/><Stat label="Your cash-out" value={currency(self.cashout)}/></View>:<Body>Your account is not linked to a seated player yet. Ask your host if your seat is missing.</Body>}
   {game.status==='active'&&<LivePlay key={game.id} id={game.id} tournament={game.format==='tournament'}/>}
   <SeatMap game={game}/>
   <Body>Recorded amounts are refreshed from the server. They are not an inferred live chip stack or a payment confirmation.</Body>
  </>}
 </Panel>;
}
export function v5NativeTableGeometry(viewport:number,count:number){
 const cardWidth=viewport>650?92:64,cardHeight=72;
 const width=Math.max(240,viewport),height=Math.max(width/(viewport>850?1.42:1.15),240);
 const angles=Array.from({length:count},(_,i)=>-Math.PI/2+i*Math.PI*2/count);
 // Uniform expansion only when actual seat cards would intersect. Both
 // original polar coordinates and original aspect ratio are retained.
 let scale=Math.max(1,(cardWidth/2+4)/(.11*width),(cardHeight/2+4)/(.15*height));
 for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
  const dx=Math.abs(Math.cos(angles[i])-Math.cos(angles[j]))*.39*width;
  const dy=Math.abs(Math.sin(angles[i])-Math.sin(angles[j]))*.35*height;
  scale=Math.max(scale,Math.min(dx>1e-8?(cardWidth+6)/dx:Infinity,dy>1e-8?(cardHeight+6)/dy:Infinity));
 }
 const canvasWidth=Math.ceil(width*scale),canvasHeight=Math.ceil(height*scale);
 return {angles,cardWidth,cardHeight,canvasWidth,canvasHeight};
}

function SeatMap({game,onSelect,onEmpty}:{game:LiveDetail;onSelect?:(p:LivePlayer)=>void;onEmpty?:(seat:number)=>void}){
 const {s,palette}=useThemeStyles(styles);
 const {width:windowWidth}=useWindowDimensions(),[measured,setMeasured]=useState(0),[section,setSection]=useState<'table'|'players'>('table');
 const t=totals(game),count=game.seats,cash=game.format==='cash';
 const occupied=new Map(game.players.filter(p=>p.seat_number!==null).map(p=>[p.seat_number,p]));
 const viewport=Math.max(240,measured||windowWidth-94);
 // The approved reference uses polar positions at 39%/35%. Preserve those
 // coordinates. Dense real rosters require a larger scrollable canvas to
 // keep the complete roster accessible, not overlapping touch targets.
 const {angles,cardWidth,cardHeight,canvasWidth,canvasHeight}=v5NativeTableGeometry(viewport,count);
 const bank=t.missingIn?'Not complete':currency(t.difference);
 const canSelect=!!(onSelect||onEmpty);
 const hand=Number.isSafeInteger(game.current_hand_no)?game.current_hand_no:null,dealer=game.current_dealer_seat;
 const act=(n:number,p?:LivePlayer)=>p?onSelect?.(p):onEmpty?.(n);
 return <View style={s.tableWorkspace} testID="v5-native-seat-map" onLayout={e=>setMeasured(e.nativeEvent.layout.width-28)}>
  <View style={s.tableTabs} accessibilityLabel="Live table sections">{(['table','players'] as const).map(v=><Pressable key={v} accessibilityRole="tab" accessibilityState={{selected:section===v}} onPress={()=>setSection(v)} style={[s.tableTab,section===v&&s.tableTabSelected]}><Text style={[s.tableTabText,section===v&&{color:palette.accentOnSurface}]}>{v==='table'?'Table':'Players'}</Text></Pressable>)}</View>
  {section==='table'?<View style={s.table}>
   <View style={s.boardHeader}><Text style={s.boardStatus}>{game.status==='active'?'LIVE':game.status.toUpperCase()}</Text><Text style={s.boardMeta}>{hand!==null?'HAND '+hand:'Hand not recorded'}{dealer?' · DEALER '+dealer:''}</Text></View>
   <ScrollView horizontal showsHorizontalScrollIndicator={canvasWidth>viewport+1} contentContainerStyle={s.boardScroll} accessibilityLabel="Poker table, scroll to view all seats">
    <View style={{width:canvasWidth,height:canvasHeight,position:'relative'}}>
     <View style={[s.felt,{top:canvasHeight*.17,left:canvasWidth*.12,width:canvasWidth*.76,height:canvasHeight*.66}]}>
      <View style={s.feltRing}/><Text style={s.feltSpade}>♠</Text><Text style={s.feltKicker}>{cash?'TABLE BANK':game.format?'TOURNAMENT':'POKER TABLE'}</Text><Text adjustsFontSizeToFit numberOfLines={1} style={s.feltTotal}>{cash?bank:occupied.size+' / '+count}</Text><Text style={s.feltLabel}>{cash?'Recorded balance':'Registered seats'}</Text>
     </View>
     {angles.map((angle,i)=>{
      const n=i+1,p=occupied.get(n),enabled=!!(p?onSelect:onEmpty),cashed=!!p&&p.cashout!==null;
      const name=p?.display_name||'Seat '+n;
      const tag=!p?'Available':cashed?'Cashed out':cash?typeof p.buy_in_total==='number'?currency(p.buy_in_total)+' in':'Not verified':game.eliminated_player_ids?.includes(p.user_id)?'Eliminated':'Registered';
      const initials=p?.display_name.trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0).toUpperCase()).join('')||'+';
      const left=canvasWidth*(.5+.39*Math.cos(angle))-cardWidth/2,top=canvasHeight*(.5+.35*Math.sin(angle))-cardHeight/2;
      return <Pressable key={n} accessibilityRole={enabled?'button':undefined} accessibilityLabel={'Seat '+n+', '+name+', '+tag} disabled={!enabled} onPress={()=>act(n,p)} style={[s.polarSeat,{width:cardWidth,minHeight:cardHeight,left,top},cashed&&s.polarInactive]}>
       <View style={s.polarAvatar}><Text style={s.polarInitial}>{initials}</Text></View><Text numberOfLines={1} style={s.polarName}>{p?name.split(/\s+/)[0]:name}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={s.polarMeta}>{tag}</Text>{dealer===n&&<Text style={s.dealer}>D</Text>}
      </Pressable>
     })}
    </View>
   </ScrollView>
   <View style={s.boardFooter}><Text style={s.boardMeta}>{occupied.size}/{count} seated</Text><Text style={s.boardMeta}>Saved game records</Text></View>
  </View>:<View style={s.tablePlayerList} accessibilityLabel="All saved player and seat records">
   {Array.from({length:count},(_,i)=>i+1).map(n=>{
    const p=occupied.get(n),enabled=!!(p?onSelect:onEmpty);
    return <Pressable key={n} accessibilityRole={enabled?'button':undefined} accessibilityLabel={'Seat '+n+(p?', '+p.display_name:', available')} disabled={!enabled} onPress={()=>act(n,p)} style={s.tablePlayerRow}>
     <Text style={s.tablePlayerNumber}>{n}</Text><View style={s.grow}><Text style={s.name}>{p?p.display_name:'Available'}</Text><Text style={s.label}>{p?(p.buy_ins+' recorded entries · Cash-out '+currency(p.cashout)):enabled?'Assign player':'Vacant'}</Text></View>
     {p?<View><Money value={p.buy_in_total}/>{typeof p.cashout==='number'&&typeof p.buy_in_total==='number'&&<Money value={p.cashout-p.buy_in_total} signed/>}</View>:enabled?<Text style={s.link}>Open ›</Text>:null}
    </Pressable>
   })}
  </View>}
  {game.players.filter(p=>p.seat_number===null).map(p=><Pressable key={p.user_id} disabled={!onSelect} accessibilityRole={onSelect?'button':undefined} onPress={()=>onSelect?.(p)} style={s.tablePlayerRow}><View style={s.grow}><Text style={s.name}>{p.display_name} · Unassigned</Text><Text style={s.label}>{p.buy_ins} entries · Cash-out {currency(p.cashout)}</Text></View><Money value={p.buy_in_total}/></Pressable>)}
  {section==='table'&&<Text style={s.label}>{canSelect?'Select a seat to open its existing controls. ':''}Players contains every full name, entry and saved amount.</Text>}
 </View>;
}
export default function HostWorkspace({room,memberId,refreshKey,onChanged,initialGameId='',initialSchedule=false,initialDate='',scheduleToolRevision=0,onRsvp,onTools,pendingApprovals,onApprovals,onDevice}:{room:Room;memberId:string;refreshKey:number;onChanged:()=>void;initialGameId?:string;initialSchedule?:boolean;initialDate?:string;scheduleToolRevision?:number;onRsvp?:(id:string)=>void;onTools?:()=>void;pendingApprovals?:number|null;onApprovals?:()=>void;onDevice?:()=>void}){
 const {s,palette}=useThemeStyles(styles);

 const [games,setGames]=useState<SavedGame[]>([]),[gameId,setGameId]=useState(initialGameId),[detail,setDetail]=useState<LiveDetail|null>(null),[members,setMembers]=useState<RoomMember[]>([]);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
 const [draftBlock,setDraftBlock]=useState(true),[handBlock,setHandBlock]=useState(true),[offline,setOffline]=useState(false);
 const [schedule,setSchedule]=useState(initialSchedule),[date,setDate]=useState(initialDate),[time,setTime]=useState('19:00'),[location,setLocation]=useState(''),[notes,setNotes]=useState(''),[seats,setSeats]=useState('9'),[format,setFormat]=useState<ScheduleInput['format']>('cash'),[password,setPassword]=useState(''),[startPassword,setStartPassword]=useState('');
 const [arrivalTimes,setArrivalTimes]=useState('19:00, 20:00, 21:00'),[startingChips,setStartingChips]=useState('10000'),[repeat,setRepeat]=useState<ScheduleInput['repeat']>('none'),[seriesCount,setSeriesCount]=useState('4');
 const lastToolRequest=useRef(scheduleToolRevision);
 useEffect(()=>{if(lastToolRequest.current!==scheduleToolRevision){lastToolRequest.current=scheduleToolRevision;setSchedule(true)}},[scheduleToolRevision]);
 const [tournamentCreateUncertain,setTournamentCreateUncertain]=useState(false);
 const [tournamentDraft,setTournamentDraft]=useState(()=>initialTournament((room as Room&{buy_in?:number}).buy_in));
 const [deadlineHours,setDeadlineHours]=useState('0'),[dayReminder,setDayReminder]=useState(true),[soonReminder,setSoonReminder]=useState(true),[deadlineReminder,setDeadlineReminder]=useState(false);
 const [selected,setSelected]=useState<LivePlayer|null>(null),[count,setCount]=useState(''),[buyIn,setBuyIn]=useState(''),[cash,setCash]=useState(''),[destination,setDestination]=useState<number|null>(null);
 const [newSeat,setNewSeat]=useState<number|null>(null),[newMember,setNewMember]=useState('');
 const [audit,setAudit]=useState(false),[auditRows,setAuditRows]=useState<AuditRow[]>([]),[offset,setOffset]=useState<number|null>(0),[auditError,setAuditError]=useState(''),[auditBusy,setAuditBusy]=useState(false),[showCompleted,setShowCompleted]=useState(false);
 const alive=useRef(false),lock=useRef(false),scope=useRef(''),gameRef=useRef(gameId),auditRequest=useRef(0);
 scope.current=room.id+':'+memberId;gameRef.current=gameId;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 async function verifiedHost(){
  const r=await getRoomDetail(room.id);
  if(r.id!==room.id||!Array.isArray(r.members)||!r.members.some(m=>m.id===memberId&&(m.role==='host'||m.role==='cohost')))throw Error('Verified host or co-host access is required.');
  return r.members;
 }
 useEffect(()=>{
  let active=true;setLoading(true);setError('');
  Promise.all([getRoomDetail(room.id),getGames(room.id)]).then(([r,gs])=>{
   if(!active)return;
   if(r.id!==room.id||!Array.isArray(r.members)||!r.members.some(m=>m.id===memberId&&['host','cohost'].includes(m.role)))throw Error('Verified host or co-host access is required.');
   const list=verifyGames(gs,room.id);
   setMembers(r.members);setGames(list);
   if(initialGameId&&list.some(g=>g.id===initialGameId&&g.status==='settled'))setShowCompleted(true);
   setGameId(old=>list.some(g=>g.id===old)?old:upcomingGames(list)[0]?.id||'');
  }).catch(e=>{if(active){setError(errorText(e));if(e instanceof OfflineRead){setOffline(true);return}setGames([]);setMembers([]);setGameId('');setDetail(null)}}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[room.id,memberId,reload,refreshKey]);
 useEffect(()=>{
  auditRequest.current++;setAuditBusy(false);setDetail(null);setSelected(null);setNewSeat(null);setNewMember('');setAudit(false);setAuditRows([]);setOffset(0);setAuditError('');setDraftBlock(true);setHandBlock(true);
 },[gameId,room.id,memberId,reload]);
 const watch=useRef<ReturnType<typeof liveRefresh<LiveDetail>>|null>(null);
 useEffect(()=>{
  if(!gameId)return;
  const poll=liveRefresh(async()=>{
   const [g,roster]=await Promise.all([getLiveGame(gameId),verifiedHost()]);
   const data=verifyLive(g,room.id,gameId);
   return {...data,roster};
  },g=>{
   if(lock.current)return;
   setOffline(false);setError('');setMembers(g.roster);setDetail(g);
   if(g.status==='settled'||g.status==='cancelled')void Promise.all([forgetOfflineGame(g.id),forgetOfflineClock(g.id)]).catch(()=>{});
   setGames(list=>list.map(item=>item.id===g.id?{...item,status:g.status}:item));
  },e=>{
   if(lock.current)return;
   if(e instanceof OfflineRead){setOffline(true);return}
   void Promise.all([forgetOfflineGame(gameId),forgetOfflineClock(gameId)]).catch(()=>{});setDetail(null);setSelected(null);setAuditRows([]);setMembers([]);setError(errorText(e));
  });
  watch.current=poll;
  const sub=AppState.addEventListener('change',state=>poll.foreground(state==='active'));
  poll.foreground((AppState.currentState??'active')==='active');
  return()=>{sub.remove();poll.stop();watch.current=null};
 },[gameId,room.id,memberId,reload]);
 const lastRefresh=useRef(refreshKey);
 useEffect(()=>{if(lastRefresh.current!==refreshKey){lastRefresh.current=refreshKey;void watch.current?.refresh()}},[refreshKey]);
 async function run(work:()=>Promise<void>){
  if(lock.current||!alive.current)return;
  lock.current=true;setBusy(true);setNotice('');setError('');
  const key=scope.current;
  try{
   await verifiedHost();
   if(!alive.current||scope.current!==key)return;
   await work();
   if(alive.current&&scope.current===key){setNotice('Change confirmed by PKR.');setReload(v=>v+1);onChanged()}
  }catch(e){if(alive.current){setNotice(errorText(e)+' Refresh the saved record before trying again.');void watch.current?.refresh()}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function fresh(id:string){const g=verifyLive(await getLiveGame(id),room.id,id);if(!alive.current)throw Error('Workspace closed.');return g;}
 function editPlayer(p:LivePlayer){setNewSeat(null);setSelected(p);setCount(String(p.buy_ins));setBuyIn(dollars(p.buy_in_total));setCash(dollars(p.cashout));setDestination(p.seat_number)}
 function chooseEmpty(n:number){setSelected(null);setNewSeat(n);setNewMember('')}
 function chooseGame(id:string){if(busy||id===gameId)return;auditRequest.current++;gameRef.current=id;setAuditBusy(false);setDetail(null);setSelected(null);setGameId(id);setError('');setNotice('');setStartPassword('')}
 function repeatPrevious(){
  const previous=games.filter(g=>g.status==='settled'&&!g.historical_import&&Number.isInteger(g.seats)&&g.seats>=2&&g.seats<=15&&['cash','tournament'].includes(g.format||'')).sort((a,b)=>b.scheduled_at-a.scheduled_at)[0];
  if(!previous){setNotice('No previous game has a verified reusable format and seat count. Choose a new setup.');return;}
  setDate('');setLocation(previous.location||'');setNotes('');setSeats(String(previous.seats));setFormat(previous.format==='tournament'?'tournament':'cash');setPassword('');setRepeat('none');setStartingChips('10000');setArrivalTimes('19:00, 20:00, 21:00');setDeadlineHours('0');setDayReminder(true);setSoonReminder(true);setDeadlineReminder(false);setSchedule(true);
  setNotice('Venue, seats and format copied. Review the setup and select a new date. Players, passwords and financial records were not copied.');
 }
 function applyTemplate(t:GameTemplate){
  setDate('');setLocation(t.setup.location);setNotes(t.setup.notes);setSeats(t.setup.seats);setFormat(t.setup.format as ScheduleInput['format']);setStartingChips(t.setup.starting_chips||'10000');setArrivalTimes(t.arrivalTimes.join(', '));setRepeat('none');setPassword('');setNotice('Template applied. Choose a new date and review the setup.');
 }
 function prepareSchedule(){
  if(tournamentCreateUncertain)return;
  try{const base=scheduleInput(date,time,location,notes,seats,format,password);
   const arrivals=arrivalTimes.split(',').map(t=>t.trim());
   if(arrivals.length<1||arrivals.length>8||new Set(arrivals).size!==arrivals.length||arrivals.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))throw Error('Set 1–8 distinct arrival times in HH:MM format.');
   const count=repeat==='none'?1:Number(seriesCount);
   if(!Number.isInteger(count)||count<1||count>4||repeat!=='none'&&count<2)throw Error('Choose 2–4 sessions for a repeat.');
   const chips=Number(startingChips);if(format!=='cash'&&(!Number.isSafeInteger(chips)||chips<100||chips>1000000000))throw Error('Enter a starting stack from 100 to 1,000,000,000 chips.');
   const deadline=Number(deadlineHours);
   if(!Number.isInteger(deadline)||deadline<0||deadline>168||deadline>0&&base.scheduled_at-deadline*3600<=Date.now()/1000)throw Error('Choose a future RSVP deadline up to 168 hours before the game.');
   const tournamentConfig=format==='cash'?null:buildTournament(tournamentDraft,format as TournamentFormat,startingChips,Number(seats),count);
   const input:ScheduleInput={...base,...(tournamentConfig||{}),repeat,repeat_count:count,rsvp_arrival_times:arrivals,...(format==='cash'?{}:{starting_chips:chips}),rsvp_deadline_hours:deadline,reminder_day:dayReminder,reminder_soon:soonReminder,reminder_deadline:deadline>0&&deadlineReminder};
   const dates=Array.from({length:count},(_,i)=>input.scheduled_at+i*(repeat==='weekly'?7:repeat==='fortnightly'?14:0)*86400);
   confirm(count===1?'Schedule this game?':'Schedule '+count+' separate games?',dates.map(savedDate).join('\n')+' · '+input.seats+' seats · '+(input.location||'Venue not recorded')+(tournamentConfig?' · '+tournamentConfig.tournament_config.starting_chips+' starting chips · '+currency(tournamentConfig.tournament_config.buy_in_amount)+' entry · '+tournamentConfig.tournament_config.levels.length+' stages · '+tournamentConfig.tournament_config.payout_structure.map(p=>p.pct+'%').join(' / '):'')+'. Existing players may be notified.',()=>void run(async()=>{
    const latest=verifyGames(await getGames(room.id),room.id);
    if(latest.some(g=>g.status!=='cancelled'&&dates.includes(g.scheduled_at)))throw Error('A saved game already exists at this date and time.');
    if(!alive.current)return;
    if(tournamentConfig){const cap=await getTournamentCreateCapabilities(room.id);if(cap.event_id!==room.id||cap.version!==1||cap.atomic_configuration!==true)throw Error('Complete tournament creation is not available. No game was created.');if((await getMe()).id!==memberId)throw Error('Account changed.');await verifiedHost();if(!alive.current)return;}
    if(tournamentConfig)setTournamentCreateUncertain(true);
    const created=await createGame(room.id,input) as SavedGame&{series_games?:{id:string;scheduled_at:number}[]};
    if(!created||created.event_id!==room.id||created.scheduled_at!==input.scheduled_at||!created.id)throw Error('New game response was not verified.');
    if(tournamentConfig){const expected=count===1?[{id:created.id,scheduled_at:dates[0]}]:created.series_games;if(!Array.isArray(expected)||expected.length!==count||expected[0].id!==created.id||new Set(expected.map(x=>x.id)).size!==count||expected.some((x,i)=>!x.id||x.scheduled_at!==dates[i]||latest.some(g=>g.id===x.id)))throw Error('Saved tournament series could not be verified.');const saved=verifyGames(await getGames(room.id),room.id);for(const x of expected){if(!saved.some(g=>g.id===x.id&&g.scheduled_at===x.scheduled_at&&g.status==='scheduled'&&g.format==='tournament'&&g.seats===input.seats))throw Error('Saved tournament could not be verified.');assertSavedTournament(await getTournament(x.id),x.id,tournamentConfig)}if((await getMe()).id!==memberId)throw Error('Account changed during verification.');await verifiedHost();}
    if(!alive.current)return;
    setTournamentCreateUncertain(false);setGameId(created.id);setSchedule(false);setPassword('');
   }));
  }catch(e){setError(errorText(e))}
 }
 function start(){
  if(!detail)return;const id=detail.id,secret=startPassword;
  confirm('Start this game?',savedDate(detail.scheduled_at)+' · Confirmed RSVPs may be assigned seats by PKR.',()=>void run(async()=>{
   const g=await fresh(id);if(g.status!=='scheduled'&&g.status!=='lobby')throw Error('The game is no longer scheduled.');
   const result=await startGame(id,secret);if(!result.ok)throw Error('Start not confirmed.');setStartPassword('');
  }));
 }
 function saveBuy(){
  if(!selected||!detail)return;const p=selected,id=detail.id;
  try{const body=buyinBody(p,count,buyIn);
   confirm('Confirm recorded buy-ins',p.display_name+' · '+p.buy_ins+' / '+currency(p.buy_in_total)+' → '+body.count+' / '+currency(body.total),()=>void run(async()=>{
    reviewedPlayer(await fresh(id),p);if(!alive.current)return;
    const r=await updateBuyin(id,p.user_id,body);const saved=(await fresh(id)).players.find(x=>x.user_id===p.user_id);if(saved?.buy_ins!==body.count||saved.buy_in_total!==body.total||!r.ok||r.buy_ins!==body.count||r.buy_in_total!==body.total)throw Error('Saved buy-in was not confirmed.');
   }));
  }catch(e){setError(errorText(e))}
 }
 function saveCash(clear=false){
  if(!selected||!detail)return;const p=selected,id=detail.id;
  try{const body=cashoutBody(p,cash,clear);
   confirm(clear?'Clear cash-out record?':'Confirm recorded cash-out',p.display_name+' · '+currency(p.cashout)+' → '+currency(body.cashout)+'. This records an amount only.',()=>void run(async()=>{
    reviewedPlayer(await fresh(id),p);if(!alive.current)return;
    const r=await updateCashout(id,p.user_id,body);const saved=(await fresh(id)).players.find(x=>x.user_id===p.user_id);if(saved?.cashout!==body.cashout||!r.ok||r.cashout!==body.cashout)throw Error('Saved cash-out was not confirmed.');
   }));
  }catch(e){setError(errorText(e))}
 }
 function move(){
  if(!selected||!detail)return;const p=selected,id=detail.id,target=destination;
  if(!members.some(m=>m.id===p.user_id)){setError('This seat is not linked to an approved member. Review its identity in the browser console before moving it.');return;}
  confirm('Move player?',p.display_name+' · '+(p.seat_number||'Unassigned')+' → '+(target||'Unassigned'),()=>void run(async()=>{
   const g=await fresh(id);reviewedPlayer(g,p);if(target!==null&&g.players.some(x=>x.user_id!==p.user_id&&x.seat_number===target))throw Error('That seat is now occupied.');
   if(!alive.current)return;
   const r=await assignSeat(id,{display_name:p.display_name,user_id:p.user_id,seat_number:target,expected_seat_number:p.seat_number});if(!r.ok)throw Error('Seat change not confirmed.');
  }));
 }
 function remove(){
  if(!selected||!detail)return;const p=selected,id=detail.id;
  confirm('Remove unused player?',p.display_name+' will be removed only if no recorded money or hand history exists.',()=>void run(async()=>{
   reviewedPlayer(await fresh(id),p);if(!alive.current)return;
   const r=await removeSeat(id,p.user_id,p.seat_number);if(!r.ok)throw Error('Player removal not confirmed.');
  }));
 }
 function add(){
  if(!detail||newSeat===null||!newMember)return;const id=detail.id,seat=newSeat,member=members.find(m=>m.id===newMember);if(!member)return;
  confirm('Assign approved member?',member.name+' · Seat '+seat,()=>void run(async()=>{
   const g=await fresh(id);if(!canEdit(g)||g.players.some(p=>p.seat_number===seat||p.user_id===member.id||p.display_name.toLowerCase()===member.name.toLowerCase()))throw Error('Seat or player already exists. Refresh the table.');
   if(!alive.current)return;
   const r=await assignSeat(id,{display_name:member.name,user_id:member.id,seat_number:seat});if(!r.ok)throw Error('Seat assignment not confirmed.');
  }));
 }
 async function loadAudit(next=0){
  if(auditBusy||!detail)return;const id=detail.id,request=++auditRequest.current;const valid=()=>alive.current&&gameRef.current===id&&auditRequest.current===request;setAuditBusy(true);setAuditError('');
  try{const page=await getActorHistory(id,next);
   if(page.game_id!==id||page.kind!=='actions'||!Array.isArray(page.rows)||page.rows.some(r=>!r||typeof r.action!=='string'||!Number.isSafeInteger(r.id)||!Number.isSafeInteger(r.changed_at)))throw Error('Audit history could not be verified.');
   if(valid()){setAuditRows(old=>next?[...new Map([...old,...page.rows].map(r=>[r.id,r])).values()]:page.rows);setOffset(page.next_offset);setAudit(true);}
  }catch(e){if(valid())setAuditError(errorText(e))}
  finally{if(valid())setAuditBusy(false)}
 }
 function closeCash(){
  if(!detail||draftBlock||handBlock||offline)return;
  try{
   const expected=reviewedCashClose(detail),id=detail.id,key=requestId('native-close-');
   confirm('Finalise cash game?','Record final results and settlement obligations only. No money will be transferred.',()=>void run(async()=>{
    const latest=await fresh(id);
    if(JSON.stringify(reviewedCashClose(latest))!==JSON.stringify(expected))throw Error('Saved amounts or seats changed. Review them again.');
    await finaliseReviewed(expected,()=>closeSavedCash(id,expected,key),()=>fresh(id));
    await forgetOfflineGame(id).catch(()=>{});
   }));
  }catch(e){setNotice(errorText(e));}
 }
 const t=detail?totals(detail):null,editable=!!detail&&canEdit(detail)&&!busy;
 return <>
  <Panel title="Game management" kicker="HOST CONTROL">
   <Body>Schedule games and manage recorded cash-game amounts on your phone. Every financial write uses the existing server safeguards and actor audit.</Body>
   {offline&&<Text accessibilityRole="alert" style={s.notice}>Connection unavailable. Last checked table only. Save cash edits as device drafts and reconnect to review.</Text>}
   {offline&&!detail&&<OfflineTable roomId={room.id} memberId={memberId} retry={()=>setReload(v=>v+1)}/>}
   {loading&&<ActivityIndicator color={palette.accentOnSurface}/>}
   {!!error&&<Text accessibilityRole="alert" style={s.notice}>{error}</Text>}
   {!!notice&&<Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
   <View style={s.wrap}><Choice label="Upcoming & review" selected={!showCompleted} disabled={busy} onPress={()=>setShowCompleted(false)}/><Choice label="Completed" selected={showCompleted} disabled={busy} onPress={()=>setShowCompleted(true)}/></View>
   {games.filter(g=>showCompleted?g.status==='settled':open(g)).sort((a,b)=>showCompleted?b.scheduled_at-a.scheduled_at:Number(gameNeedsReview(a))-Number(gameNeedsReview(b))||Number(b.status==='active')-Number(a.status==='active')||a.scheduled_at-b.scheduled_at).slice(0,50).map(g=><Pressable accessibilityRole="button" accessibilityState={{selected:gameId===g.id}} disabled={busy} onPress={()=>chooseGame(g.id)} style={[s.row,gameId===g.id?s.current:null]} key={g.id}><View style={s.grow}><Text style={s.name}>{savedDate(g.scheduled_at)}</Text><Text style={s.label}>{g.location||'Venue not recorded'} · {g.format||'Format not recorded'} · {gameNeedsReview(g)?'Needs review':g.status}</Text></View><Text style={s.link}>Open ›</Text></Pressable>)}
   {!showCompleted&&!games.some(open)&&!offline&&<Body>No upcoming games. Schedule a new session or reuse a previous verified setup.</Body>}
   {!showCompleted&&games.some(g=>gameNeedsReview(g))&&<Body>Older unfinished games remain available for review.</Body>}
   <Action label="Repeat previous game" secondary disabled={busy||offline} onPress={repeatPrevious}/>
   <Action label={schedule?'Hide schedule form':'Schedule a game'} disabled={busy} onPress={()=>setSchedule(v=>!v)}/>
   {schedule&&<>
    <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} placeholder="2026-12-12" disabled={busy}/>
    <Field label="Time (Brisbane HH:MM)" value={time} onChange={setTime} disabled={busy}/>
    <Field label="Venue" value={location} onChange={setLocation} disabled={busy}/>
    <Field label={format==='cash'?'Notes':'Tournament label / notes (saved with session)'} value={notes} onChange={setNotes} disabled={busy}/>
    <Field label="Seats (2–15)" value={seats} onChange={setSeats} numeric disabled={busy}/>
    <View style={s.wrap}>{(['cash','tournament','rebuy','freezeout'] as const).map(f=><Choice key={f} label={f} selected={format===f} onPress={()=>setFormat(f)} disabled={busy}/>)}</View>
    {format!=='cash'&&<><Field label="Tournament starting chips" value={startingChips} onChange={setStartingChips} numeric disabled={busy}/><NativeTournamentCreate roomId={room.id} memberId={memberId} draft={tournamentDraft} change={setTournamentDraft} format={format as TournamentFormat} chips={startingChips} setChips={setStartingChips} seats={seats} count={repeat==='none'?1:Number(seriesCount)} disabled={busy||offline} apply={v=>{setTournamentDraft(v.draft);setFormat(v.format);setStartingChips(v.chips)}}/></>}
    <Field label="RSVP arrival times (comma separated, Brisbane)" value={arrivalTimes} onChange={setArrivalTimes} disabled={busy}/>
    <Body>Recurring games create separate saved sessions, each with its own attendance, tournament state and results.</Body>
    <View style={s.wrap}>{(['none','weekly','fortnightly'] as const).map(r=><Choice key={r} label={r==='none'?'Once':r==='weekly'?'Weekly':'Fortnightly'} selected={repeat===r} onPress={()=>setRepeat(r)} disabled={busy}/>)}</View>
    {repeat!=='none'&&<View style={s.wrap}>{['2','3','4'].map(n=><Choice key={n} label={n+' games'} selected={seriesCount===n} onPress={()=>setSeriesCount(n)} disabled={busy}/>)}</View>}
    <Field label="RSVP deadline: hours before start (0 = no deadline)" value={deadlineHours} onChange={setDeadlineHours} numeric disabled={busy}/>
    <View style={s.wrap}><Choice label="One-day reminder" selected={dayReminder} onPress={()=>setDayReminder(v=>!v)} disabled={busy}/><Choice label="Two-hour reminder" selected={soonReminder} onPress={()=>setSoonReminder(v=>!v)} disabled={busy}/><Choice label="Deadline reminder" selected={deadlineReminder} onPress={()=>setDeadlineReminder(v=>!v)} disabled={busy||Number(deadlineHours)===0}/></View>
    <NativeTemplates key={room.id+':'+memberId} roomId={room.id} setup={{location,notes,seats,format,small_blind:'',big_blind:'',starting_chips:format==='cash'?'':startingChips}} arrivalTimes={arrivalTimes.split(',').map(t=>t.trim())} onApply={applyTemplate} disabled={busy||offline}/>
    <Field label="Optional start password" value={password} onChange={setPassword} secret disabled={busy}/>
    {tournamentCreateUncertain&&<><Body>The tournament request may have been saved. Refresh and inspect the saved games before creating another.</Body><Action label="Review saved games" secondary disabled={busy} onPress={()=>{setSchedule(false);setReload(v=>v+1);setTournamentCreateUncertain(false)}}/></>}
    <Action label={format==='cash'?'Review and schedule':'Review tournament and continue'} disabled={busy||offline||tournamentCreateUncertain} onPress={prepareSchedule}/>
   </>}
   <Action label="Refresh saved games" secondary disabled={busy} onPress={()=>setReload(v=>v+1)}/>
  </Panel>
  {!!detail&&<>
   <NativeGameHub key={detail.id+':'+memberId} game={detail} isHost viewerId={memberId} refreshKey={refreshKey+reload} onRefresh={()=>setReload(v=>v+1)} onRsvp={onRsvp?()=>onRsvp(detail.id):undefined} onTools={onTools} pendingApprovals={pendingApprovals} onApprovals={onApprovals} onDevice={onDevice}/>
   <Panel title={detail.status==='settled'?'Completed game':'Game control'} kicker={detail.status.toUpperCase()}>
    <Body>{savedDate(detail.scheduled_at)} · {detail.location||'Venue not recorded'}</Body>
    {(detail.status==='scheduled'||detail.status==='lobby')&&<><Field label="Game start password (if set)" value={startPassword} onChange={setStartPassword} secret disabled={busy}/><Action label="Start game" disabled={busy} onPress={start}/></>}
    {!!detail.historical_import&&<Text style={s.notice}>Reviewed historical import. Financial records are locked and payment evidence was not imported.</Text>}
    {t&&<><View style={s.ledger}><Stat label="Recorded in" value={t.missingIn?'Incomplete':currency(t.recordedIn)}/><Stat label="Recorded out" value={currency(t.recordedOut)}/></View><View style={s.ledger}><Stat label="Difference (in − out)" value={t.missingIn?'Incomplete':currency(t.difference,true)}/><Stat label="Cash-outs missing" value={String(t.missingOut)}/></View></>}
    {detail.status==='active'&&<LivePlay key={detail.id} id={detail.id} tournament={detail.format==='tournament'}/>}
    <SeatMap game={detail} onSelect={editable?editPlayer:undefined} onEmpty={editable?chooseEmpty:undefined}/>
    <Body>{editable?'Select a seat to edit recorded amounts, move a player or assign an approved member.':'Seat details are read-only in this game state or format.'}</Body>
    {editable&&<Action label="Prepare 12-hour offline recovery" secondary disabled={offline||busy} onPress={()=>confirm('Save this table on the device?','Prepare or refresh this table independently of your other saved tables. Only seat references and recorded amounts are stored for up to 12 hours.',()=>{
     void verifiedHost().then(()=>fresh(detail.id)).then(g=>prepareOffline(g,memberId)).then(()=>setNotice('This table is prepared for 12-hour offline recovery on this sign-in.')).catch(e=>setNotice(errorText(e)));
    })}/>}
    <Action label="Share game details"  secondary onPress={()=>void Share.share({message:room.name+' · '+savedDate(detail.scheduled_at)+' · '+(detail.location||'Venue not recorded')+'\n'+nativeWebOrigin+'/events/'+encodeURIComponent(room.id)})}/>
   </Panel>
   {detail.status==='settled'&&!detail.historical_import&&<SettlementDesk key={'desk:'+detail.id+':'+detail.results_token} game={detail} host={room.role==='host'} changed={()=>{setShowCompleted(false);setReload(v=>v+1);onChanged()}} disabled={busy||offline}/>}
   {editable&&newSeat!==null&&<Panel title={'Assign seat '+newSeat}>
    <Body>Choose an approved member by account. No automatic name matching.</Body>
    {members.filter(m=>!detail.players.some(p=>p.user_id===m.id||p.display_name.toLowerCase()===m.name.toLowerCase())).map(m=><Choice key={m.id} label={m.name} selected={newMember===m.id} disabled={busy} onPress={()=>setNewMember(m.id)}/>)}
    <Action label="Review seat assignment" disabled={busy||!newMember} onPress={add}/>
    <Action label="Cancel" secondary onPress={()=>{setNewSeat(null);setNewMember('')}}/>
   </Panel>}
   {selected&&detail.status==='active'&&detail.format==='cash'&&<Panel title={selected.display_name} kicker={'SEAT '+(selected.seat_number||'UNASSIGNED')}>
    {!detail.players.some(p=>playerEqual(p,selected))?<Text style={s.notice}>The selected record changed. Reopen the seat before saving.</Text>:<>
     <Field label="Recorded buy-in count" value={count} onChange={setCount} numeric disabled={busy}/>
     <Field label="Total recorded buy-ins ($)" value={buyIn} onChange={setBuyIn} numeric disabled={busy}/>
     <Action label="Review buy-in change" disabled={busy||offline||!buyIn||!count} onPress={saveBuy}/>
     <Field label="Recorded cash-out ($)" value={cash} onChange={setCash} numeric disabled={busy}/>
     <Action label="Review cash-out" disabled={busy||offline||!cash} onPress={()=>saveCash()}/>
     {selected.cashout!==null&&<Action label="Clear recorded cash-out" secondary disabled={busy} onPress={()=>saveCash(true)}/>}
     <Body>Move to a vacant seat</Body><View style={s.wrap}><Choice label="Unassigned" selected={destination===null} onPress={()=>setDestination(null)} disabled={busy}/>{Array.from({length:detail.seats},(_,i)=>i+1).filter(n=>!detail.players.some(p=>p.user_id!==selected.user_id&&p.seat_number===n)).map(n=><Choice key={n} label={'Seat '+n} selected={destination===n} onPress={()=>setDestination(n)} disabled={busy}/>)}</View>
     {!members.some(m=>m.id===selected.user_id)&&<Body>Unlinked guest seats require identity review in the browser console before a move.</Body>}
     <Action label="Review seat move" disabled={busy||destination===selected.seat_number||!members.some(m=>m.id===selected.user_id)} secondary onPress={move}/>
     {selected.buy_ins===0&&selected.buy_in_total===0&&selected.cashout===null&&<Action label="Remove unused player" disabled={busy} secondary onPress={remove}/>}
    </>}
    <Action label="Close player" secondary disabled={busy} onPress={()=>setSelected(null)}/>
   </Panel>}
   {detail.format==='cash'&&!detail.historical_import&&<DraftTray key={'draft:'+detail.id} game={detail} owner={memberId} selected={selected} count={count} total={buyIn} cash={cash} disabled={busy} connected={!offline} onSynced={()=>{setSelected(null);void watch.current?.refresh();onChanged()}} blocked={setDraftBlock} restore={(d,p)=>{
    editPlayer(p);setCount(String(d.after[0]));setBuyIn(dollars(d.after[1]));setCash(dollars(d.after[2]));
   }}/>}
   <GamePlanningWorkspace key={'planning:'+detail.id+':'+memberId} gameId={detail.id} status={detail.status} memberId={memberId} manager={room.role==='host'||room.role==='cohost'} refreshKey={refreshKey}/>
   {detail.format!=='cash'&&!detail.historical_import&&open(detail)&&<TournamentWorkspace key={'tournament:'+detail.id+':'+memberId} game={detail} members={members} disabled={busy||offline||handBlock} onChanged={()=>{setReload(v=>v+1);onChanged()}}/>}
   {detail.status==='active'&&detail.format==='tournament'&&!detail.historical_import&&<OfflineClock key={'clock:'+detail.id+':'+memberId} gameId={detail.id} roomId={room.id} memberId={memberId} connected={!offline} onChanged={()=>{setReload(v=>v+1);onChanged()}}/>}
   {!detail.historical_import&&<OfflineHand key={'hand:'+detail.id+':'+memberId} gameId={detail.id} roomId={room.id} memberId={memberId} connected={!offline} disabled={busy} onBlocked={setHandBlock} onChanged={()=>{void watch.current?.refresh();onChanged()}}/>}
   {detail.status==='active'&&<GameTools key={detail.id+':'+memberId} game={detail} disabled={busy||offline||handBlock}/>}
   {detail.status==='active'&&<Panel title="Review final results" kicker="SETTLEMENT">
    {t?.balanced?<Text style={s.notice}>Recorded totals balance. Review the saved results before finalising.</Text>:<Body>Cash-outs must be recorded and the saved amounts must balance before settlement.</Body>}
    {detail.format==='cash'&&draftBlock&&<Body>Resolve local cash drafts on this device before closing.</Body>}
    {handBlock&&<Body>Resolve local hand observations before closing or editing verified hands.</Body>}
    {detail.format==='cash'&&<Action label="Review and finalise cash game" disabled={!editable||!t?.balanced||draftBlock||handBlock||offline} onPress={closeCash}/>}
    <Body>Cash games close here. Use Tournament records for reviewed tournament finalisation. Reopened or imported records still require the established audited correction workflow.</Body>
    <Action label="Open full game console ↗" secondary onPress={()=>void openWebWorkspace(room.id,detail.id)}/>
   </Panel>}
   <Panel title="Financial change history" kicker="AUDIT">
    <Body>See who made recorded financial adjustments, including before and after values from the server audit.</Body>
    <Action label={audit?'Refresh audit':'View audit history'} secondary disabled={auditBusy||busy} onPress={()=>void loadAudit()}/>
    {auditBusy&&<ActivityIndicator color={palette.accentOnSurface}/>}
    {!!auditError&&<Text accessibilityRole="alert" style={s.notice}>{auditError}</Text>}
    {audit&&<>
     {!auditRows.length&&<Body>No recorded actor events for this game.</Body>}
     {auditRows.map(r=><View key={r.id} style={s.audit}><Text style={s.name}>{r.action.replace(/_/g,' ')}</Text><Body>{r.actor_name||'Actor not recorded'} · {savedDate(r.changed_at)}</Body>{auditChanges(r).map(c=><Text key={c.label} style={s.body}>{c.label}: {c.money?currency(c.before):String(c.before??'Not recorded')} → {c.money?currency(c.after):String(c.after??'Not recorded')}</Text>)}</View>)}
     {offset!==null&&offset>0&&<Action label="More audit records" disabled={auditBusy||busy} secondary onPress={()=>void loadAudit(offset)}/>}
     <Body>Older unattributed transactions remain unattributed. These are saved records, not bank confirmations.</Body>
    </>}
   </Panel>
  </>}
 </>;
}
const styles=(palette:Palette)=>StyleSheet.create({
 fieldBox:{gap:5},label:{fontSize:12,lineHeight:17,fontWeight:'600',color:palette.muted},
 body:{fontSize:14,lineHeight:21,color:palette.muted},field:{minHeight:48,borderWidth:1,borderColor:palette.line,borderRadius:12,backgroundColor:palette.bg,color:palette.ink,paddingHorizontal:12,fontSize:16},
 wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},choice:{minHeight:44,justifyContent:'center',padding:11,borderWidth:1,borderColor:palette.line,borderRadius:11},choiceText:{color:palette.ink,fontSize:14,fontWeight:'700'},
 selected:{backgroundColor:palette.navy,borderColor:palette.navy},selectedText:{color:'#fff'},disabled:{opacity:.5},
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,padding:12,borderWidth:1,borderColor:palette.line,borderRadius:12},
 current:{backgroundColor:palette.soft,borderColor:'#7D9DAA'},grow:{flex:1,minWidth:0,gap:4},name:{fontSize:15,color:palette.ink,fontWeight:'800',flexShrink:1},link:{fontSize:14,color:palette.ink,fontWeight:'700'},
 ledger:{flexDirection:'row',flexWrap:'wrap',gap:8},stat:{flex:1,minWidth:110,padding:12,backgroundColor:palette.bg,borderRadius:11,gap:5},
 amount:{fontSize:19,fontWeight:'800',color:palette.ink,fontVariant:['tabular-nums']},
 notice:{color:palette.ink,backgroundColor:palette.soft,borderRadius:10,padding:12,fontSize:14,lineHeight:20},
 tableWorkspace:{gap:12,minWidth:0},
 tableTabs:{flexDirection:'row',gap:24,borderBottomWidth:1,borderColor:palette.line},
 tableTab:{minHeight:44,justifyContent:'center',borderBottomWidth:2,borderBottomColor:'transparent'},
 tableTabSelected:{borderBottomColor:palette.accentOnSurface},tableTabText:{color:palette.muted,fontSize:12,fontWeight:'600'},
 table:{backgroundColor:'#101B2C',borderWidth:1,borderColor:'#405477',borderRadius:17,padding:13,gap:10,overflow:'hidden'},
 boardHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'},
 boardStatus:{fontSize:10,fontWeight:'700',color:'#72F2B1',letterSpacing:.8},
 boardMeta:{fontSize:11,color:'#C6D3E7'},boardFooter:{flexDirection:'row',justifyContent:'space-between',gap:8,borderTopWidth:1,borderColor:'#405477',paddingTop:13},
 boardScroll:{justifyContent:'center',flexGrow:1},
 felt:{position:'absolute',backgroundColor:'#255F51',borderWidth:8,borderColor:'#2A4361',borderRadius:200,alignItems:'center',justifyContent:'center',padding:7,gap:3},
 feltRing:{position:'absolute',top:'9%',bottom:'9%',left:'9%',right:'9%',borderWidth:1,borderStyle:'dashed',borderColor:'#719F91',borderRadius:180},
 feltSpade:{fontSize:25,color:'#B6D6BB'},
 feltKicker:{color:'#E9F7E9',fontWeight:'600',letterSpacing:1.4,fontSize:10},
 feltTotal:{fontSize:30,lineHeight:34,fontWeight:'700',color:'#E9F7E9',fontVariant:['tabular-nums'],maxWidth:'94%'},
 feltLabel:{fontSize:11,color:'#C9E1D5',textAlign:'center'},
 polarSeat:{position:'absolute',borderWidth:1,borderColor:'#647D9A',borderRadius:10,backgroundColor:'#101C2D',alignItems:'center',justifyContent:'center',gap:3,padding:4},
 polarInactive:{borderStyle:'dashed',opacity:.76},polarAvatar:{width:28,height:28,borderRadius:14,backgroundColor:'#284358',alignItems:'center',justifyContent:'center'},
 polarInitial:{fontSize:10,color:'#D7E8FB',fontWeight:'600'},polarName:{fontSize:10,lineHeight:13,maxWidth:'100%',fontWeight:'600',color:'#F5F5EF'},
 polarMeta:{fontSize:9,lineHeight:12,maxWidth:'100%',color:'#C6D3E7'},dealer:{position:'absolute',right:-5,top:-6,width:19,height:19,borderRadius:10,textAlign:'center',lineHeight:19,fontWeight:'700',fontSize:10,color:'#0B0D14',backgroundColor:'#C7FF3A'},
 tablePlayerList:{borderTopWidth:1,borderColor:palette.line},tablePlayerRow:{flexDirection:'row',gap:10,alignItems:'center',borderBottomWidth:1,borderColor:palette.line,paddingVertical:14,minHeight:64},tablePlayerNumber:{width:26,textAlign:'center',fontSize:12,color:palette.muted},
 seats:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:8},seat:{padding:11,borderRadius:12,backgroundColor:palette.paper,gap:4,minHeight:92},emptySeat:{backgroundColor:palette.soft},
 seatHeading:{flexDirection:'row',alignItems:'center',gap:7},seatBadge:{backgroundColor:palette.raised,color:palette.ink,borderRadius:6,padding:5,fontWeight:'900',fontSize:12},seatName:{flex:1,fontSize:14,fontWeight:'800',color:palette.ink},money:{fontSize:16,fontWeight:'800',color:palette.ink,fontVariant:['tabular-nums']},
 audit:{borderBottomWidth:1,borderBottomColor:palette.line,paddingVertical:10,gap:5}
});
