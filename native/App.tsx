import {clubLabel} from './src/dashboard-insights';
import {OfflineTable,clearOffline} from './src/OfflineTable';
import {assertNoRetainedRecovery} from './src/batch6-account-safety';
import {NativeSupportSummary,NativeVersionInformation} from './src/NativeSupportSummary';
import {OfflineRead} from './src/api';
import {ThemeProvider,Wordmark,Hero,AppearanceControl} from './src/theme';
import V5Home,{V5NativeIcon} from './src/V5Home';
import type {HomePaymentTarget} from './src/payment-state';
import {paymentGameEntry,paymentGameSelection,clearPaymentGame,type PaymentGameTarget} from './src/native-payment-navigation';
import {nativeRsvpChoices,scopedRsvpBoard,reviewNativeRsvp,verifiedNativeRsvp} from './src/native-rsvp-readback';
import {useTheme,useThemeStyles,ReferencePresentation} from './src/theme';
import {applyReferenceFonts} from './src/reference-fonts';
import {keepOriginalPresentation,presentationPalette,referenceLayout} from './src/reference-presentation';
import type {Palette} from './src/theme-tokens';
import {attendance} from './src/club-tools';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Alert,Image,Linking,Platform,Pressable,RefreshControl,ScrollView,Share,StatusBar,StyleSheet,Text,TextInput,View,SafeAreaView,useWindowDimensions} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import {
 type Room,type Player,type Game,type RsvpBoard,type NativeRsvpReceipt,
 getSession,getOfflineScope,clearSession,ensureApprovedDeviceSession,redeemTransferCode,getMe,getHostAccess,getRooms,getGames,getRsvp,
 saveRsvp,getApprovalQueue,reviewApproval,inviteMember,registerNative,unregisterNative,testNative,nativePushAvailability,nativePushStatus,
 nativeOptInKey,nativeRsvpKey,nativeDeviceKey,nativeEnvironment,nativeWebOrigin,isExpiredSession,beginNativeGoogle,finishNativeGoogle,isGoogleReturn
} from './src/api';
import {ResultsWorkspace,PaymentsWorkspace,ClubWorkspace,Panel,Action,openWebWorkspace,V5SectionTabs,V5SessionFeature,V5SavedGameList,V5Calendar,V5ClubPayments} from './src/NativeWorkspace';
import {NativeMemberGameHub} from './src/NativeGameHub';
import {verifyGames,savedDate,upcomingGames} from './src/records';
import {rsvpCutoff} from './src/batch4-schedule';
import HostWorkspace,{LiveWorkspace} from './src/HostWorkspace';
import NotificationWorkspace from './src/NotificationWorkspace';
import {NativeNotificationDiagnostics} from './src/NotificationDeliveryPanels';
import {NativeNotificationRooms} from './src/NativeNotificationRooms';
import {restorePreferredRegistration} from './src/batch5-notification-rooms';
import {permissionLabel,registrationLabel,evidenceLabel,setupHelp,type Permission,type DeliveryEvidence} from './src/device-delivery';
import {readNativeEvidence,recordNativeEvidence,confirmNativeEvidence} from './src/native-delivery';
import {resolveNotification,nativeNotificationDestination,deferNativeAlert,unavailableAlert,type AlertInput} from './src/notification-link';
import PrivacyWorkspace from './src/PrivacyWorkspace';
import MembershipWorkspace from './src/MembershipWorkspace';
import {readOwnEntitlement,type Membership} from './src/membership-access';
import {ClubPlanningWorkspace,GamePlanningWorkspace} from './src/PlanningWorkspace';
import {NativeClubExperience} from './src/NativeClubExperience';
import {NativeInvitationCentre,NativeInvitationInbox,NativePhoneInvitation,NativeInvitedGame} from './src/NativeInvitations';
import {approvalScope,approvalSource,approvalOutcome,type ApprovalRequest} from './src/approval-queue-contract';
import {NativePlanningTools,NativeRsvpPolicy} from './src/NativePlanningTools';
import {NativePreGameDesk} from './src/NativePreGameDesk';
import {NativeAdvancedTournamentTools} from './src/NativeAdvancedTournamentTools';
import {NativeHistoryDesk} from './src/NativeHistoryDesk';
import {NativePlayerAdmin} from './src/NativePlayerAdmin';
import {inviteApi,invitationToken} from './src/invitation-api';
import {AccountLayout,AccountHeading,AccountRow,AccountPortrait,AccountText,AccountChoice,AccountRecordSummary,type AccountView} from './src/NativeAccount';
import NativeClubManagement from './src/NativeClubManagement';
import {MemberCard} from './src/MemberCard';
import {saveVerifiedSharedLayout,sharedLayoutName,verifiedSharedLayout} from './src/shared-layout-choice';
import {NativeSharedLayoutPreview} from './src/NativeAccount';
import {NativeMembershipLifecycle} from './src/NativeMembershipLifecycle';
import {NativeIdentityEvidence} from './src/NativeIdentityEvidence';
import {getDashboardLayout,putDashboardLayout,getPushRegistrations,type AccountDashboardLayout} from './src/api';

const PROJECT_ID=process.env.EXPO_PUBLIC_EAS_PROJECT_ID||'';
type Screen='home'|'games'|'players'|'results'|'payments'|'account';
type GameView='sessions'|'history'|'rsvps'|'calendar'|'tools';
type PeopleView='directory'|'invitations'|'approvals';
type ResultView='overview'|'standings'|'history';
const tabs:readonly {id:Screen;label:string;glyph:'home'|'cards'|'users'|'chart'|'wallet'}[]=[
 {id:'home',label:'Home',glyph:'home'},{id:'games',label:'Games',glyph:'cards'},
 {id:'players',label:'Players',glyph:'users'},{id:'results',label:'Results',glyph:'chart'},{id:'payments',label:'Payments',glyph:'wallet'}
];
type Snapshot={key:string;role?:string;games:Game[];board:RsvpBoard|null;requests:ApprovalRequest[];rsvpError:string;requestError:string;alertsOn:boolean;hasRsvpKey:boolean};
type Draft={key:string;choice:string;seat:number|null;dirty:boolean};
const emptySnapshot:Snapshot={key:'',games:[],board:null,requests:[],rsvpError:'',requestError:'',alertsOn:false,hasRsvpKey:false};
const emptyDraft:Draft={key:'',choice:'',seat:null,dirty:false};
const errorText=(e:unknown)=>e instanceof Error?e.message:'PKR could not complete this request.';
const gameOrder=(a:Game,b:Game)=>(a.status==='active'?0:1)-(b.status==='active'?0:1)||a.scheduled_at-b.scheduled_at;
const nextGame=(games:Game[])=>upcomingGames(games)[0];
const rsvpFor=(board:RsvpBoard|null,person:Player)=>board?.guests.find(g=>board.account_bound?g.id===board.my_rsvp_id:g.display_name.trim().toLocaleLowerCase()===person.name.trim().toLocaleLowerCase());
const choicesFor=nativeRsvpChoices;
let accountForegroundSound=true;
Notifications.setNotificationHandler({
 handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:accountForegroundSound,shouldSetBadge:true})
});
function Body({children}:React.PropsWithChildren){
 const {s,palette}=useThemeStyles(styles);
 return <Text style={s.muted}>{children}</Text>}
function Choice({text,selected,onPress,disabled=false}:{text:string;selected:boolean;onPress:()=>void;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress} style={[s.choice,selected?s.choiceSelected:null,disabled?s.disabled:null]}><Text style={[s.choiceText,selected?s.choiceTextSelected:null]}>{text}</Text></Pressable>;
}
function Row({label,value}:{label:string;value:string}){
 const {s,palette}=useThemeStyles(styles);

 return <View style={s.row}><Text style={s.rowName}>{label}</Text><Text style={s.rowStatus}>{value}</Text></View>;
}
export default function App(){return <ThemeProvider><Workspace/></ThemeProvider>}
function Workspace(){
 const {mode,preference,choose:chooseAppearance,ready:appearanceReady,storageError:appearanceStorageError,referenceFontsReady}=useTheme();

 const [lost,setLost]=useState(false);
 const [membership,setMembership]=useState<Membership|null>(null),[membershipVerified,setMembershipVerified]=useState(false),[membershipChecking,setMembershipChecking]=useState(false);
 const [ready,setReady]=useState(false),[account,setAccount]=useState<{person:Player;rooms:Room[]}|null>(null);
 const [selected,setSelected]=useState(''),[screen,setScreen]=useState<Screen>('home');
 const [accountView,setAccountView]=useState<AccountView>('my-profile'),[recordTab,setRecordTab]=useState<'overview'|'settlements'>('overview'),[advanced,setAdvanced]=useState(false);
 const [homeView,setHomeView]=useState<'night'|'full'>('night'),[sound,setSound]=useState(true),[personalReady,setPersonalReady]=useState(false);
 const personalWrites=useRef<Promise<unknown>>(Promise.resolve()),personalRevision=useRef<Record<string,number>>({});
 const [personalStorageError,setPersonalStorageError]=useState<Record<string,boolean>>({});
 useEffect(()=>{let active=true;Promise.all([SecureStore.getItemAsync('pkr_native_home_view_v2'),SecureStore.getItemAsync('pkr_native_foreground_sound_v1')]).then(([h,s])=>{if(active){setHomeView(h==='full'?'full':'night');accountForegroundSound=s!=='off';setSound(accountForegroundSound)}}).catch(()=>{if(active)setMessage('Personal display preferences could not be loaded.')}).finally(()=>{if(active)setPersonalReady(true)});return()=>{active=false}},[]);
 function storePersonal(key:string,value:string){const revision=(personalRevision.current[key]||0)+1;personalRevision.current[key]=revision;setPersonalStorageError(v=>({...v,[key]:false}));personalWrites.current=personalWrites.current.catch(()=>{}).then(async()=>{await SecureStore.setItemAsync(key,value);if(await SecureStore.getItemAsync(key)!==value)throw Error('Device preference not confirmed')}).catch(()=>{if(personalRevision.current[key]===revision)setPersonalStorageError(v=>({...v,[key]:true}))})}
 function chooseHome(v:'night'|'full'){setHomeView(v);storePersonal('pkr_native_home_view_v2',v)}
 function chooseSound(v:boolean){accountForegroundSound=v;setSound(v);storePersonal('pkr_native_foreground_sound_v1',v?'on':'off')}
 function openAccount(view:AccountView='my-profile'){setAccountView(view);setScreen('account');setMessage('');setAdvanced(false)}
 function openRecords(view:'overview'|'settlements'='overview'){setRecordTab(view);openAccount('records')}

 const [gameView,writeGameView]=useState<GameView>('sessions');
 const [availabilityFirst,setAvailabilityFirst]=useState(false);
 function setGameView(v:GameView){setAvailabilityFirst(false);writeGameView(v)}
 const [peopleView,setPeopleView]=useState<PeopleView>('directory');
 const [resultView,setResultView]=useState<ResultView>('overview');
 const [paymentScope,setPaymentScope]=useState<'club-records'|'mine'>('mine');
 const [paymentTarget,setPaymentTarget]=useState<HomePaymentTarget|undefined>();
 const [paymentGameTarget,setPaymentGameTarget]=useState<PaymentGameTarget|null>(null);
 useEffect(()=>{if(screen!=='payments'){setPaymentTarget(undefined);setPaymentGameTarget(null)}},[screen]);
 const {width:windowWidth}=useWindowDimensions();
 const [gameSelection,setGameSelection]=useState(''),[resultSelection,setResultSelection]=useState(''),[scheduleRequested,setScheduleRequested]=useState(false);
 const [scheduleDate,setScheduleDate]=useState(''),[scheduleToolRevision,setScheduleToolRevision]=useState(0),[hostTool,setHostTool]=useState<'setup'|'equipment'|'practice'|'attendance'|'history'>('setup');
 const selectionScope=useRef(''),gameSelectionRef=useRef('');
 function openScheduleTool(){if(!canManage||busy)return;setScheduleToolRevision(v=>v+1);setGameView('sessions');setScreen('games');setMessage('')}
 function goGames(view:GameView='sessions',gameId='',schedule=false,day=''){setAvailabilityFirst(false);selectionScope.current=scope;setGameSelection(gameId);setScheduleRequested(schedule);setScheduleDate(day);setGameView(view);setScreen('games');setMessage('')}
 function goResults(gameId=''){selectionScope.current=scope;setResultSelection(gameId);setResultView(gameId?'history':'overview');setScreen('results');setMessage('')}
 function goPeople(view:PeopleView='directory'){setPeopleView(view);setScreen('players');setMessage('')}
 const [snapshot,setSnapshot]=useState<Snapshot>(emptySnapshot),[draft,setDraft]=useState<Draft>(emptyDraft);
 const [transfer,setTransfer]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
 const [recovery,setRecovery]=useState(false);
 const [inviteEnabled,setInviteEnabled]=useState(false),[pendingInvite,setPendingInvite]=useState(''),[invitePaste,setInvitePaste]=useState('');
 const pendingInviteKey='pkr_pending_invitation_'+nativeEnvironment;
 function retainInvitation(t:string){setPendingInvite(t);void SecureStore.setItemAsync(pendingInviteKey,t).catch(()=>{});}
 function closeInvitation(){setPendingInvite('');void SecureStore.deleteItemAsync(pendingInviteKey).catch(()=>{});}
 useEffect(()=>{let active=true;void inviteApi.capabilities().then(capability=>{if(active)setInviteEnabled(capability.enabled===true)}).catch(()=>{if(active)setInviteEnabled(false)});void SecureStore.getItemAsync(pendingInviteKey).then(t=>{if(active&&t&&invitationToken(t))setPendingInvite(t)}).catch(()=>{});const receive=(url:string)=>{const t=invitationToken(url);if(active&&t)retainInvitation(t)};const sub=Linking.addEventListener('url',e=>receive(e.url));void Linking.getInitialURL().then(url=>{if(url)receive(url)}).catch(()=>{});return()=>{active=false;sub.remove()}},[pendingInviteKey]);
 const [refreshing,setRefreshing]=useState(false),[refreshKey,setRefreshKey]=useState(0),[message,setMessage]=useState('');
 const [roomError,setRoomError]=useState(''),[inviteName,setInviteName]=useState(''),[invitePhone,setInvitePhone]=useState('');
 const [pushToken,setPushToken]=useState('');
 type NativeAlertState='checking'|'enabled'|'off'|'blocked'|'unavailable'|'unknown';
 const [deviceAlerts,setDeviceAlerts]=useState<{scope:string;state:NativeAlertState;permission:Permission;registered:boolean|null;evidence:DeliveryEvidence|null}>({scope:'',state:'checking',permission:'unknown',registered:null,evidence:null});
 const [alertCheck,setAlertCheck]=useState(0);
 const [dismissedAlerts,setDismissedAlerts]=useState<string[]>([]);
 const me=account?.person,rooms=account?.rooms||[];
 const room=rooms.find(r=>r.id===selected),scope=me&&room?me.id+':'+room.id:'';
 const showAccount=screen==='account'||!room;
 const [clubLayout,setClubLayout]=useState<{scope:string;layout:AccountDashboardLayout}|null>(null),[clubLayoutError,setClubLayoutError]=useState(''),[clubLayoutNotice,setClubLayoutNotice]=useState(''),[clubLayoutReload,setClubLayoutReload]=useState(0),[layoutBusy,setLayoutBusy]=useState(false);
 const [clubLayoutDraft,setClubLayoutDraft]=useState<{scope:string;base:AccountDashboardLayout;next:AccountDashboardLayout}|null>(null);
 const clubLayoutRequest=useRef(0),clubLayoutLock=useRef(false);
 const [registration,setRegistration]=useState<{scope:string;total:number;registered:number}|null>(null);
 const clubLayoutScope=useRef(scope);clubLayoutScope.current=scope;
 const savedClubLayout=clubLayout?.scope===scope?clubLayout.layout:null;
 const proposedLayout=clubLayoutDraft?.scope===scope?clubLayoutDraft:null;
 useEffect(()=>{setClubLayoutDraft(null)},[scope,screen,accountView,room?.role]);
 useEffect(()=>{
  setClubLayoutError('');setClubLayoutNotice('');
  if(!room||!scope||!(screen==='home'||showAccount&&accountView==='club'))return;
  let active=true;
  const refreshLayout=async()=>{
   if(clubLayoutLock.current)return;
   const request=++clubLayoutRequest.current;
   try{const r=await getDashboardLayout(room.id);if(!active||request!==clubLayoutRequest.current||clubLayoutScope.current!==scope)return;setClubLayout({scope,layout:verifiedSharedLayout(r,room.id)});setClubLayoutError('');}
   catch(e){if(active&&request===clubLayoutRequest.current&&clubLayoutScope.current===scope)setClubLayoutError(errorText(e))}
  };
  void refreshLayout();const timer=setInterval(()=>void refreshLayout(),45000);
  return()=>{active=false;clearInterval(timer);++clubLayoutRequest.current};
 },[scope,screen,showAccount,accountView,clubLayoutReload,refreshKey]);
 useEffect(()=>{
  setRegistration(null);if(!room||!showAccount||accountView!=='club'||!['host','cohost'].includes(room.role||''))return;
  let active=true;getPushRegistrations(room.id).then(r=>{if(active&&Array.isArray(r.members))setRegistration({scope,total:r.members.length,registered:r.members.filter(m=>m.device_count>0).length})}).catch(()=>{});return()=>{active=false};
 },[scope,showAccount,accountView,refreshKey]);
 function previewClubLayout(next:AccountDashboardLayout){
  if(!room||room.role!=='host'||!savedClubLayout||clubLayoutLock.current||busy)return;
  setClubLayoutDraft(next===savedClubLayout?null:{scope,base:savedClubLayout,next});setClubLayoutError('');setClubLayoutNotice('');
 }
 async function changeClubLayout(){
  if(!room||room.role!=='host'||!me||!savedClubLayout||!proposedLayout||clubLayoutLock.current||layoutBusy||busy)return;
  const key=scope,roomId=room.id,viewer=me.id,proposal=proposedLayout;
  const active=()=>clubLayoutScope.current===key&&!signingOut.current&&accountRef.current?.person.id===viewer&&accountRef.current.rooms.some(r=>r.id===roomId&&r.role==='host'&&r.status!=='ended');
  clubLayoutLock.current=true;++clubLayoutRequest.current;setLayoutBusy(true);setClubLayoutError('');setClubLayoutNotice('');
  try{
   const device=await getOfflineScope(true);if(!device)throw Error('Sign in to review this club.');
   const check=async()=>{if(!active()||await getOfflineScope()!==device)throw Error('Account or club changed. Reopen club settings.');};
   const read=async()=>{await check();const result=await getDashboardLayout(roomId);await check();return result};
   const saved=await saveVerifiedSharedLayout(read,async next=>{await check();return putDashboardLayout(roomId,next)},roomId,proposal.base,proposal.next,active);
   await check();if(active()){setClubLayout({scope:key,layout:saved});setClubLayoutDraft(null);setClubLayoutNotice(sharedLayoutName(saved)+' saved for this club. Open Home to see the change.')}
  }catch(e){if(active())setClubLayoutError(errorText(e))}
  finally{clubLayoutLock.current=false;setLayoutBusy(false)}
 }

 const isHost=room?.role==='host',canManage=isHost||room?.role==='cohost';
 const originalPresentation=keepOriginalPresentation(lost,screen,gameView,canManage),layout=referenceLayout(windowWidth);
 const palette=presentationPalette(mode,!originalPresentation);
 const s=useMemo(()=>originalPresentation?styles(palette):applyReferenceFonts(referenceShellStyles(palette,windowWidth),referenceFontsReady),[palette,windowWidth,originalPresentation,referenceFontsReady]);
 const wide=!!account&&rooms.length>0&&(originalPresentation?windowWidth>800:windowWidth>680);
 const sideWidth=originalPresentation?(windowWidth>=1600?238:windowWidth>1100?218:190):layout.sidebar;
 const currentSnapshot=snapshot.key===scope&&snapshot.role===room?.role?snapshot:emptySnapshot;
 const alertState=deviceAlerts.scope===scope?deviceAlerts.state:'checking';
 const alertPermission:Permission=deviceAlerts.scope===scope?deviceAlerts.permission:'unknown';
 const alertRegistered=deviceAlerts.scope===scope?deviceAlerts.registered:null;
 const alertEvidence=deviceAlerts.scope===scope?deviceAlerts.evidence:null;
 useEffect(()=>{if(alertState==='enabled'&&scope)setDismissedAlerts(old=>old.includes(scope)?old.filter(x=>x!==scope):old)},[scope,alertState]);
 const alertTitle:Record<NativeAlertState,string>={checking:'Checking notifications',enabled:'Notifications enabled',off:'Notifications not enabled',blocked:'Notifications blocked',unavailable:'Device delivery unavailable',unknown:'Notification status not verified'};
 const paymentGame=paymentGameSelection(paymentGameTarget,scope);
 const clearPaymentGameFilter=(gameId:string)=>setPaymentGameTarget(current=>clearPaymentGame(current,scope,gameId));
 const requestedGame=selectionScope.current===scope?gameSelection:'';
 const requestedResult=selectionScope.current===scope?resultSelection:'';
 gameSelectionRef.current=screen==='games'?requestedGame:'';
 const game=(screen==='games'&&requestedGame?currentSnapshot.games.find(g=>g.id===requestedGame&&['scheduled','lobby','active'].includes(g.status)):undefined)||nextGame(currentSnapshot.games);
 const board=currentSnapshot.board?.game.id===game?.id?currentSnapshot.board:null;
 const [rsvpNow,setRsvpNow]=useState(()=>Date.now()/1000);
 useEffect(()=>{if(screen!=='games'||gameView!=='rsvps')return;setRsvpNow(Date.now()/1000);const t=setInterval(()=>setRsvpNow(Date.now()/1000),1000);const sub=AppState.addEventListener('change',state=>{if(state==='active')setRsvpNow(Date.now()/1000)});return()=>{clearInterval(t);sub.remove()}},[screen,gameView]);
 const rsvpDeadlineClosed=rsvpCutoff(board?.planning,rsvpNow).closed;
 const settled=useMemo(()=>currentSnapshot.games.filter(g=>g.status==='settled').sort((a,b)=>b.scheduled_at-a.scheduled_at),[currentSnapshot.games]);
 const savedRsvp=me?rsvpFor(board,me):undefined;
 const rsvpKey=scope&&game?scope+':'+game.id:'';
 const choice=draft.key===rsvpKey?draft.choice:savedRsvp?.arrival_option||'';
 const seat=draft.key===rsvpKey?draft.seat:savedRsvp?.seat_number||null;
 const choices=board?choicesFor(board):[];
 const choiceStatus=choices.find(c=>c.value===choice)?.status;
 const occupied=useMemo(()=>new Set([...(board?.players||[]).map(p=>p.seat_number),...(board?.guests||[]).filter(g=>g.id!==savedRsvp?.id&&g.status==='yes').map(g=>g.seat_number).filter((n):n is number=>n!==null)]),[board,savedRsvp?.id]);
 const scopeRef=useRef(scope),accountRef=useRef(account),draftRef=useRef(draft);
 scopeRef.current=scope;accountRef.current=account;draftRef.current=draft;
 const accountRequest=useRef(0),roomRequest=useRef(0),signingOut=useRef(false),actionLock=useRef(false);
 const restoreAlertFlight=useRef<Promise<void>|null>(null);
 const [pendingAlert,setPendingAlert]=useState<{input:AlertInput;owner:string}|null>(null);
 const [alertGame,setAlertGame]=useState<{id:string;scope:string}|null>(null);
 const notificationSeen=useRef(new Set<string>());
 function setDraftChoice(value:string,nextSeat:number|null){setDraft({key:rsvpKey,choice:value,seat:nextSeat,dirty:true})}
 const loadAccount=useCallback(async()=>{
  if(signingOut.current)return;
  const request=++accountRequest.current,valid=()=>!signingOut.current&&request===accountRequest.current;
  setMembershipChecking(true);setMembershipVerified(false);
  try{
   const token=await getSession();
   if(!valid())return;
   if(!token){setMembership(null);setLost(false);setAccount(null);setSelected('');setSnapshot(emptySnapshot);return}
   const [person,list]=await Promise.all([getMe(),getRooms()]);
   if(!valid())return;
   if(!person?.id||typeof person.name!=='string'||!Array.isArray(list))throw Error('Account records could not be verified.');
   const approved=list.filter(r=>r&&typeof r.id==='string'&&r.status!=='ended'&&['host','cohost','member'].includes(r.role||''));
   setMembership(null);setMembershipVerified(false);
   setLost(false);setAccount({person,rooms:approved});
   void ensureApprovedDeviceSession().catch(()=>{});
   setSelected(old=>approved.some(r=>r.id===old)?old:approved[0]?.id||'');
   setMessage('');
   const verifiedMembership=await readOwnEntitlement(person.id,getMe,getHostAccess,valid).catch(()=>null);
   if(!valid())return;
   setMembership(verifiedMembership);setMembershipVerified(verifiedMembership!==null);return true;
  }catch(e){
   if(!valid())return;
   setMembership(null);setMembershipVerified(false);
   setLost(e instanceof OfflineRead);
   if(isExpiredSession(e)){await clearSession();if(valid()){setAccount(null);setSelected('');setSnapshot(emptySnapshot)}}
   if(valid())setMessage(errorText(e));
  }finally{if(valid()){setMembershipChecking(false);setReady(true)}}
 },[]);
 useEffect(()=>{
  const notification=()=>setRefreshKey(k=>k+1);
  const response=(r:Notifications.NotificationResponse)=>{
   if(r.actionIdentifier!==Notifications.DEFAULT_ACTION_IDENTIFIER)return;
   const request=r.notification.request;if(notificationSeen.current.has(request.identifier))return;
   void Notifications.clearLastNotificationResponseAsync().catch(()=>{});
   notificationSeen.current.add(request.identifier);if(notificationSeen.current.size>32)notificationSeen.current.delete(notificationSeen.current.values().next().value!);
   const data=request.content.data;
   setPendingAlert({input:{kind:data?.type,eventId:data?.eventId,gameId:data?.gameId,target:data?.url},owner:accountRef.current?.person.id||''});
   notification();
  };
  const sub=Notifications.addNotificationResponseReceivedListener(response);
  let mounted=true;void Notifications.getLastNotificationResponseAsync().then(r=>{if(mounted&&r)response(r)}).catch(()=>{});
  let previousState=AppState.currentState;
  const foreground=AppState.addEventListener('change',state=>{const returned=state==='active'&&previousState!=='active';previousState=state;if(returned){setDismissedAlerts([]);void loadAccount().then(ok=>{if(ok)notification()})}});
  void loadAccount();
  return()=>{mounted=false;sub.remove();foreground.remove()};
 },[loadAccount]);
 // Process alert taps only outside the Games/offline workspace and after a
 // fresh authorised account/club read. No live session is unmounted by a tap.
 useEffect(()=>{
  if(!pendingAlert||!me||membershipChecking||deferNativeAlert(screen,lost,busy||actionLock.current,draft.dirty))return;
  const owner=me.id;let alive=true;
  const valid=()=>alive&&!signingOut.current&&accountRef.current?.person.id===owner&&!actionLock.current;
  if(pendingAlert.owner&&pendingAlert.owner!==owner){setPendingAlert(null);setMessage(unavailableAlert);return}
  void(async()=>{
   try{
    const [person,approved]=await Promise.all([getMe(),getRooms()]);
    if(person.id!==owner)throw Error(unavailableAlert);
    const v=await resolveNotification(pendingAlert.input,approved,getGames,id=>inviteApi.game(id));
    if(!valid())return;
    const d=nativeNotificationDestination(v);
    if(!accountRef.current?.rooms.some(r=>r.id===v.roomId))throw Error(unavailableAlert);
    selectRoom(v.roomId);
    selectionScope.current=owner+':'+v.roomId;
    setGameSelection(d.gameId||'');setResultSelection(d.resultId||'');setScheduleRequested(false);setScheduleDate('');
    setGameView(d.gameView||'sessions');setPeopleView(d.peopleView||'directory');setResultView(d.resultId?'history':'overview');
    if(d.accountView)setAccountView(d.accountView);if(d.paymentScope){setPaymentScope(d.paymentScope);setPaymentTarget(undefined);setPaymentGameTarget(previous=>paymentGameEntry(owner+':'+v.roomId,v.gameId||'',previous));}
    setAlertGame(d.invitedGameId?{id:d.invitedGameId,scope:owner+':'+v.roomId}:null);
    setScreen(d.screen);setMessage(v.notice||(v.status==='cancelled'?'This game was cancelled. Review your saved club records.':''));
    setPendingAlert(null);
   }catch{if(valid()){setPendingAlert(null);setMessage(unavailableAlert)}}
  })();
  return()=>{alive=false};
 },[pendingAlert,me?.id,screen,lost,busy,draft.dirty,membershipChecking,selected]);
 // Return from the system browser, including a cold app launch.
 useEffect(()=>{
  let active=true;const seen=new Set<string>();
  const receive=async(url:string)=>{
   if(!active||!isGoogleReturn(url)||seen.has(url)||signingOut.current)return;
   seen.add(url);if(seen.size>8)seen.delete(seen.values().next().value!);
   try{
    const completed=await finishNativeGoogle(url);
    if(completed&&active){setRecovery(false);setTransfer('');await loadAccount()}
   }catch(e){if(active)setMessage(errorText(e))}
  };
  const sub=Linking.addEventListener('url',event=>{void receive(event.url)});
  void Linking.getInitialURL().then(url=>{if(url)void receive(url)}).catch(()=>{});
  return()=>{active=false;sub.remove()}
 },[loadAccount]);
 const loadRoom=useCallback(async(key:string,quiet=false)=>{
  const a=accountRef.current,id=key.slice(key.indexOf(':')+1);
  if(!a||!key||!a.rooms.some(r=>r.id===id)||scopeRef.current!==key)return;
  const role=a.rooms.find(r=>r.id===id)?.role,accountEpoch=accountRequest.current;
  const request=++roomRequest.current,valid=()=>!signingOut.current&&request===roomRequest.current&&scopeRef.current===key&&accountEpoch===accountRequest.current&&accountRef.current?.person.id===a.person.id&&accountRef.current?.rooms.find(r=>r.id===id)?.role===role;
  if(!quiet)setLoading(true);
  try{
   const games=verifyGames(await getGames(id),id),next=(gameSelectionRef.current?games.find(g=>g.id===gameSelectionRef.current&&['active','scheduled','lobby'].includes(g.status)):undefined)||nextGame(games);
   if(!valid())return;
   let rsvpError='',requestError='';
   const [b,requests,opt]=await Promise.all([
    next&&['scheduled','lobby'].includes(next.status)?getRsvp(next.id).catch(e=>{rsvpError=errorText(e);return null}):Promise.resolve(null),
    a.rooms.find(r=>r.id===id)?.role==='host'?getApprovalQueue(id,a.person.id).then(r=>r.requests).catch(e=>{requestError=errorText(e);return [] as ApprovalRequest[]}):Promise.resolve([] as ApprovalRequest[]),
    SecureStore.getItemAsync(nativeOptInKey(id,a.person.id))
   ]);
   if(!valid())return;
   if(b&&(!next||b.game.id!==next.id||b.event.id!==id))throw Error('RSVP belongs to a different game.');
   if(!Array.isArray(requests))throw Error('Invalid pending request records.');
   const edit=b&&next?await SecureStore.getItemAsync(nativeRsvpKey(next.id,a.person.id)):null;
   if(!valid())return;
   setSnapshot({key,role,games,board:b,requests,rsvpError,requestError,alertsOn:opt==='on',hasRsvpKey:!!edit||!!b?.account_bound});
   setRoomError('');
   const self=rsvpFor(b,a.person),dk=next?key+':'+next.id:'';
   if(!draftRef.current.dirty||draftRef.current.key!==dk)setDraft({key:dk,choice:self?.arrival_option||'',seat:self?.seat_number||null,dirty:false});
  }catch(e){if(valid()){setSnapshot(emptySnapshot);setRoomError(errorText(e));}}
  finally{if(valid())setLoading(false)}
 },[]);
 useEffect(()=>{
  if(!scope)return;
  void loadRoom(scope);
  const interval=setInterval(()=>{if(AppState.currentState==='active'&&['home','games','players','account'].includes(screen)&&!actionLock.current)void loadRoom(scope,true)},30000);
  return()=>clearInterval(interval);
 },[scope,room?.role,screen,requestedGame,refreshKey,loadRoom]);
 useEffect(()=>{
  if(!scope||!me||!room)return;
  let active=true;const key=scope;
  let permission:Permission='unknown',registered:boolean|null=null,evidence:DeliveryEvidence|null=null;
  const set=(state:NativeAlertState)=>{if(active&&scopeRef.current===key&&!signingOut.current)setDeviceAlerts({scope:key,state,permission,registered,evidence})};
  const check=async()=>{
   try{const p=await Notifications.getPermissionsAsync();permission=p.granted?'granted':p.status==='denied'||!p.canAskAgain?'denied':'default'}catch{}
   try{
    const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);
    if(token)evidence=await readNativeEvidence(nativeEnvironment,me.id,room.id,token);
    if(nativeEnvironment!=='production'||!PROJECT_ID){set('unavailable');return}
    const health=await nativePushAvailability();
    if(health.features?.native_push!==true){set(health.features?.native_push===false?'unavailable':'unknown');return}
    if(!active||scopeRef.current!==key||signingOut.current)return;
    if(!token)registered=false;
    else{const saved=await nativePushStatus(room.id,token);registered=typeof saved.registered==='boolean'?saved.registered:null;}
    set(permission==='denied'?'blocked':permission==='unknown'||registered===null?'unknown':permission!=='granted'||!registered?'off':'enabled');
   }catch{registered=null;set(permission==='denied'?'blocked':'unknown')}
  };void check();return()=>{active=false};
 },[scope,room?.id,me?.id,pushToken,refreshKey,alertCheck]);
 useEffect(()=>{
  if(!scope||!me||!room||!PROJECT_ID||nativeEnvironment!=='production')return;
  let active=true;const owner=me.id,roomId=room.id,key=scope,role=room.role,preference=()=>SecureStore.getItemAsync(nativeOptInKey(roomId,owner));
  const valid=()=>active&&scopeRef.current===key&&!signingOut.current&&!actionLock.current&&accountRef.current?.person.id===owner;
  async function restore(){
   if(!valid()||await preference()!=='on'||!valid())return;
   if(!(await Notifications.getPermissionsAsync()).granted||!valid())return;
   if((await nativePushAvailability()).features?.native_push!==true||!valid())return;
   const token=(await Notifications.getExpoPushTokenAsync({projectId:PROJECT_ID})).data;
   if(!token||!valid())return;
   const authorise=async()=>{const [person,clubs,permission]=await Promise.all([getMe(),getRooms(),Notifications.getPermissionsAsync()]);if(!valid()||!permission.granted||person.id!==owner||clubs.filter(r=>r.id===roomId&&r.role===role&&r.status!=='ended').length!==1)throw Error('Original club or permission changed.')};
   const result=await restorePreferredRegistration({active:valid,preference,authorise,status:()=>nativePushStatus(roomId,token),register:()=>registerNative(roomId,token,Platform.OS==='ios'?'ios':'android')});
   if(result!=='skipped'&&valid()){
    await SecureStore.setItemAsync(nativeDeviceKey,token);
    if(await SecureStore.getItemAsync(nativeDeviceKey)!==token)throw Error('Device registration could not be retained.');
    if(valid()){setPushToken(token);setAlertCheck(v=>v+1)}
   }
  }
  // Explicit alert actions and sign-out wait for a previously started restore.
  const previous=restoreAlertFlight.current;
  const flight=(async()=>{if(previous)await previous;await restore()})().catch(()=>{});
  restoreAlertFlight.current=flight;
  void flight.finally(()=>{if(restoreAlertFlight.current===flight)restoreAlertFlight.current=null});
  return()=>{active=false};
 },[scope,me?.id,room?.id,room?.role]);

 async function action(work:()=>Promise<void>){
  if(actionLock.current||signingOut.current)return;
  actionLock.current=true;setBusy(true);setMessage('');
  try{await work()}catch(e){setMessage(errorText(e))}
  finally{actionLock.current=false;setBusy(false)}
 }
 function requireScope(key:string){if(!key||scopeRef.current!==key||signingOut.current)throw Error('Your selected room or account changed. Refresh and try again.')}
 async function redeem(){await action(async()=>{await redeemTransferCode(transfer);setTransfer('');setRecovery(false);await loadAccount()})}
 async function google(link=false){
  await action(async()=>{
   const url=await beginNativeGoogle(link);
   await Linking.openURL(url);
   setMessage('Complete Google sign-in in your browser, then return to PKR.')
  })
 }
 function linkGoogle(){
  Alert.alert('Link your own Google account?','Use this only if you originally joined through WhatsApp without Google. Your existing profile, games and payment records stay with your current PKR membership. Do not select a Google account belonging to another PKR profile.',[{text:'Cancel',style:'cancel'},{text:'Link Google',onPress:()=>void google(true)}])
 }
 async function saveResponse(){
  if(rsvpDeadlineClosed){setMessage('The RSVP deadline has passed. Contact the host.');return;}
  if(!game||!board||!me||!choice||!room||!choiceStatus)return;
  const key=scope,gameId=game.id,roomId=room.id,viewer=me.id,storageKey=nativeRsvpKey(gameId,viewer);
  await action(async()=>{
   requireScope(key);
   const edit=await SecureStore.getItemAsync(storageKey);
   const read=async()=>{requireScope(key);const latest=scopedRsvpBoard(await getRsvp(gameId),roomId,gameId);requireScope(key);return latest};
   const before=await read();
   if(before.game.scheduled_at!==game.scheduled_at)throw Error('The game time changed. Review the latest RSVP board.');
   const expected=reviewNativeRsvp(before,{choice,status:choiceStatus,seat},Date.now()/1000);
   if(!before.account_bound&&!edit&&rsvpFor(before,me))throw Error('An RSVP under your name exists elsewhere. Edit it in the original browser or ask your host.');
   let verified=before.account_bound?verifiedNativeRsvp(before,expected):null,proofUnavailable=false;
   if(!verified){
    let receipt:NativeRsvpReceipt|null=null,failure:unknown;
    try{receipt=await saveRsvp(gameId,{display_name:me.name,arrival_option:expected.choice,seat_number:expected.seat,...(edit?{edit_token:edit}:{})})}catch(e){failure=e}
    requireScope(key);
    if(receipt?.ok===true&&receipt.id&&receipt.edit_token&&/^[a-f0-9]{64}$/.test(receipt.edit_token)){
     try{await SecureStore.setItemAsync(storageKey,receipt.edit_token)}catch{proofUnavailable=true}
    }
    let latest:RsvpBoard;
    try{latest=await read()}catch{throw Error('Could not check the saved RSVP. Refresh the board before trying again.')}
    verified=verifiedNativeRsvp(latest,expected,receipt,before.account_bound?before.my_rsvp_id:null);
    if(!verified){await loadRoom(key,true);requireScope(key);throw Error((failure instanceof Error?failure.message+' ':'')+'The requested RSVP was not confirmed. Review your saved response before retrying.')}
   }
   requireScope(key);
   const nextDraft={key:key+':'+gameId,choice:verified.arrival_option,seat:verified.seat_number,dirty:false};
   draftRef.current=nextDraft;setDraft(nextDraft);await loadRoom(key,true);requireScope(key);
   setMessage('RSVP saved and verified. Your host can see the update.'+(proofUnavailable?' This device could not store the original edit key. Ask your host before changing this response.':''));
  });
 }
 async function decide(request:ApprovalRequest,approve:boolean){
  if(!isHost||!room||!me||currentSnapshot.requestError)return;const key=scope;
  await action(async()=>{requireScope(key);try{await reviewApproval(room.id,me.id,request,approve,()=>scopeRef.current===key&&!signingOut.current)}catch(e){if(scopeRef.current===key&&!signingOut.current)await loadRoom(key,true);throw e}requireScope(key);await loadRoom(key,true);setMessage(approvalOutcome(request,approve))});
 }
 async function invite(){
  if(!room||!isHost||inviteName.trim().length<2||invitePhone.trim().length<8)return;const key=scope;
  await action(async()=>{requireScope(key);const result=await inviteMember(room.id,inviteName.trim(),invitePhone.trim());requireScope(key);
   if(typeof result.whatsapp_url!=='string'||!/^https:\/\/(?:wa\.me|api\.whatsapp\.com)\//.test(result.whatsapp_url))throw Error('Invitation share link could not be verified.');
   setInviteName('');setInvitePhone('');await Share.share({message:'Join my private PKR club: '+result.whatsapp_url});setMessage('Personal invitation created. Share it privately using WhatsApp.');
  });
 }
 async function enableAlerts(){
  if(!room||!me)return;const key=scope;
  await action(async()=>{
   if(restoreAlertFlight.current)await restoreAlertFlight.current;requireScope(key);
   if(nativeEnvironment!=='production')throw Error('Real native push registration is not enabled for this build.');
   if(!PROJECT_ID)throw Error('Native alerts require a configured EAS project and signed device build.');
   if((await nativePushAvailability()).features?.native_push!==true)throw Error('Native push delivery is not configured for this environment. Your saved inbox remains available.');
   requireScope(key);
   if(Platform.OS==='android')await Notifications.setNotificationChannelAsync('pkr-game-updates',{name:'PKR game updates',importance:Notifications.AndroidImportance.HIGH,vibrationPattern:[0,250,100,250,100,250],sound:'pkr_alert.wav'});
   let permission=await Notifications.getPermissionsAsync();
   if(!permission.granted&&(permission.status==='denied'||!permission.canAskAgain))throw Error('Notifications are blocked. Open phone settings and recheck.');
   if(!permission.granted)permission=await Notifications.requestPermissionsAsync();
   if(!permission.granted)throw Error('Notifications were not allowed. Open your phone settings to enable them.');
   const token=(await Notifications.getExpoPushTokenAsync({projectId:PROJECT_ID})).data;
   requireScope(key);if(!token)throw Error('Native device registration did not return a token.');
   const r=await registerNative(room.id,token,Platform.OS==='ios'?'ios':'android');
   if(!r.registered)throw Error('The server did not confirm native notification registration.');
   requireScope(key);if((await nativePushStatus(room.id,token)).registered!==true)throw Error('Native registration could not be verified.');
   requireScope(key);const optKey=nativeOptInKey(room.id,me.id);
   await SecureStore.setItemAsync(nativeDeviceKey,token);await SecureStore.setItemAsync(optKey,'on');
   if(await SecureStore.getItemAsync(nativeDeviceKey)!==token||await SecureStore.getItemAsync(optKey)!=='on')throw Error('Registration was not confirmed in device storage.');
   requireScope(key);setPushToken(token);setAlertCheck(v=>v+1);await loadRoom(key,true);setMessage('Native notifications registered. Run a delivery test on this device.');
  });
 }
 async function disableAlerts(){
  if(!room||!me)return;const key=scope;
  await action(async()=>{
   if(restoreAlertFlight.current)await restoreAlertFlight.current;requireScope(key);
   const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey),optKey=nativeOptInKey(room.id,me.id);requireScope(key);
   await SecureStore.setItemAsync(optKey,'off');if(await SecureStore.getItemAsync(optKey)!=='off')throw Error('Local opt-out was not confirmed.');
   try{requireScope(key);if(!token)throw Error('Previous device registration could not be verified. Recheck phone settings.');
    const r=await unregisterNative(room.id,token);requireScope(key);
    if(!r.ok||(await nativePushStatus(room.id,token)).registered!==false)throw Error('Server opt-out could not be verified. Local automatic restore is disabled.');
    requireScope(key);await loadRoom(key,true);setMessage('Notifications disabled for this room and verified.');
   }finally{setAlertCheck(v=>v+1)}
  });
 }
 async function testAlert(){
  if(!room||!me)return;const key=scope;
  await action(async()=>{const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);requireScope(key);if(!token)throw Error('Enable notifications first.');
   if(alertPermission!=='granted'||alertRegistered!==true||!(await Notifications.getPermissionsAsync()).granted||!(await nativePushStatus(room.id,token)).registered)throw Error('Verify device permission and club registration first.');requireScope(key);
   try{const result=await testNative(room.id,token);requireScope(key);await recordNativeEvidence(nativeEnvironment,me.id,room.id,token,result);requireScope(key);setMessage(result.accepted?'The push service accepted your test. Check actual delivery on the phone.':'The push service did not accept the test.');}
   catch(e){requireScope(key);if(!(e instanceof Error&&/wait 60 seconds|429/i.test(e.message)))await recordNativeEvidence(nativeEnvironment,me.id,room.id,token,null);throw e}
   finally{setAlertCheck(v=>v+1)}
  });
 }
 async function confirmAlertReceipt(){
  if(!room||!me||!alertEvidence||alertRegistered!==true)return;const key=scope,expected=alertEvidence.testedAt;
  await action(async()=>{const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);requireScope(key);if(!token||!(await nativePushStatus(room.id,token)).registered)throw Error('Current device could not be verified.');requireScope(key);await confirmNativeEvidence(nativeEnvironment,me.id,room.id,token,expected);requireScope(key);setAlertCheck(v=>v+1);setMessage('You confirmed receipt on this device.');});
 }
 function confirmSignOut(){if(busy||layoutBusy||signingOut.current)return;Alert.alert('Sign out of PKR?','Synchronise pending game changes and review retained offline records first. Sign in again with your original membership.',[{text:'Cancel',style:'cancel'},{text:'Sign out',style:'destructive',onPress:()=>void signOut()}])}
 function confirmSwitchAccount(){if(busy||layoutBusy||signingOut.current)return;Alert.alert('Switch PKR account?','Sign out first, then sign in to the other existing account. Keep the original account for its saved membership and balances. Recover it separately if needed.',[{text:'Cancel',style:'cancel'},{text:'Switch account',style:'destructive',onPress:()=>void signOut(true)}])}
 async function signOut(switching=false){
  if(actionLock.current||signingOut.current)return;
  const checkRecovery=async()=>{if(draftRef.current.dirty)throw Error('Save or cancel the pending RSVP first.');await assertNoRetainedRecovery(nativeEnvironment,key=>SecureStore.getItemAsync(key));};
  try{await checkRecovery()}catch(e){setMessage(errorText(e));return}
  if(actionLock.current||signingOut.current)return;
  signingOut.current=true;accountRequest.current++;roomRequest.current++;setMembership(null);setMembershipVerified(false);setMembershipChecking(false);setBusy(true);
  let warning=false;
  try{
   if(restoreAlertFlight.current)await restoreAlertFlight.current;
   await checkRecovery();
   const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);
   if(token&&me)for(const r of rooms){
    try{const opted=await SecureStore.getItemAsync(nativeOptInKey(r.id,me.id));if(opted==='on'){await unregisterNative(r.id,token);await SecureStore.deleteItemAsync(nativeOptInKey(r.id,me.id));}}catch{warning=true;}
   }
   await checkRecovery();
   // Only an empty verified set of durable pointers may reach cache cleanup.
   await clearOffline();
   if(!await clearSession())warning=true;
   await SecureStore.deleteItemAsync(nativeDeviceKey).catch(()=>{});
   scopeRef.current='';setPendingAlert(null);setAlertGame(null);setAccount(null);setSelected('');setSnapshot(emptySnapshot);setDraft(emptyDraft);setScreen('home');setPushToken('');
   setInviteName('');setInvitePhone('');setTransfer('');
   setMessage(warning?'Signed out on this device. Server notification or device-session revocation could not be fully confirmed; disable PKR notifications in device settings if needed.':switching?'Signed out. Sign in to your other existing account, or recover the original account.':'Signed out.');
  }catch(e){setMessage('Sign-out could not be completed: '+errorText(e))}
  finally{signingOut.current=false;setBusy(false);setReady(true)}
 }
 async function shareAttendance(){
  if(!room||!game||!canManage)return;
  const key=scope;
  await action(async()=>{
   const latest=await getRsvp(game.id);requireScope(key);
   const message=attendance(latest,room.id,game.id,savedDate(latest.game.scheduled_at),nativeWebOrigin);
   const share=async()=>{
    try{
     requireScope(key);
     await Linking.openURL('whatsapp://send?text='+encodeURIComponent(message));
    }catch{if(scopeRef.current===key)await Share.share({message}).catch(()=>setMessage('Sharing unavailable.'))}
   };
   Alert.alert('Share this RSVP update?',message,[{text:'Cancel',style:'cancel'},{text:'Open WhatsApp',onPress:()=>void share()}]);
  });
 }
 async function shareRoom(){
  if(!room)return;await action(async()=>{await Share.share({message:'Already approved in '+room.name+'? Open your private PKR dashboard: '+nativeWebOrigin+'/dashboard?room='+encodeURIComponent(room.id)})});
 }
 function refresh(){
  setRefreshing(true);void loadAccount().then(ok=>{if(ok)setRefreshKey(k=>k+1)}).finally(()=>setRefreshing(false));
 }
 function selectRoom(id:string){if(actionLock.current||id===selected||!accountRef.current?.rooms.some(r=>r.id===id&&r.status!=='ended'))return;roomRequest.current++;scopeRef.current='';setSelected(id);setScreen('home');selectionScope.current='';setGameSelection('');setResultSelection('');setScheduleRequested(false);setGameView('sessions');setHostTool('setup');setPeopleView('directory');setResultView('overview');setPaymentScope('club-records');setPaymentTarget(undefined);setPaymentGameTarget(null);setSnapshot(emptySnapshot);setDraft(emptyDraft);setRoomError('');setMessage('');setInviteName('');setInvitePhone('');setLoading(true)}
 const navigationItems=<>{tabs.map(t=><Pressable key={t.id} accessibilityRole="tab" accessibilityState={{selected:screen===t.id,disabled:busy}} disabled={busy} accessibilityLabel={t.label} onPress={()=>{if(t.id==='games'&&screen!=='games')goGames();else if(t.id==='results')goResults();else if(t.id==='players')goPeople();else {if(t.id==='payments'){setPaymentTarget(undefined);setPaymentGameTarget(null);}setScreen(t.id);setMessage('')}}} style={[wide?s.sideNavItem:s.navItem,screen===t.id?(wide?s.sideNavSelected:s.navSelected):null]}>{screen===t.id&&<View style={wide?s.sideNavIndicator:s.navIndicator}/>}<V5NativeIcon name={t.glyph} size={21} colour={screen===t.id?palette.selectedInk:palette.chromeMuted}/><Text style={[wide?s.sideNavLabel:s.navLabel,screen===t.id?s.navTextSelected:null]}>{t.label}{t.id==='players'&&isHost&&!roomError&&!currentSnapshot.requestError&&currentSnapshot.requests.length?' · '+currentSnapshot.requests.length:''}</Text></Pressable>)}</>;
 return <ReferencePresentation enabled={!originalPresentation}><SafeAreaView style={s.page}>
  <StatusBar barStyle={mode==='light'?'dark-content':'light-content'}/>
  <View style={s.nativeShell}>
   {wide&&<View testID="v5-native-sidebar" style={[s.sidebar,{width:sideWidth,paddingHorizontal:originalPresentation?(windowWidth<=1100?13:18):14}]}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.sidebarContent}>
    <Pressable accessibilityRole="button" accessibilityLabel="PKR Home" disabled={busy} onPress={()=>{setScreen('home');setMessage('')}}><Wordmark width={originalPresentation?105:layout.brandWidth}/></Pressable>
    <View style={s.sidebarClub}><View style={s.sidebarClubIcon}><V5NativeIcon name="cards" size={19} colour="#C7FF3A"/></View><View style={s.sidebarClubCopy}><Text style={s.sidebarClubName}>{room?.name||'Private club'}</Text><Text style={s.sidebarCaption}>{room?.role==='host'?'Host':room?.role==='cohost'?'Co-host':'Player'}</Text></View></View>
    {rooms.length>1&&<View style={{gap:5}}>{rooms.map(r=><Choice key={r.id} text={clubLabel(r,rooms)} selected={r.id===selected} disabled={busy} onPress={()=>selectRoom(r.id)}/>)}</View>}
    <View style={s.sidebarNavigation}><Text style={s.sidebarLabel}>WORKSPACE</Text>{navigationItems}</View>
    <View style={s.sidebarFoot}><Pressable accessibilityRole="button" onPress={()=>openAccount()} disabled={busy} style={s.sideNavItem}><V5NativeIcon name="settings" size={19}/><Text style={s.sideNavLabel}>Account &amp; settings</Text></Pressable><Text style={s.sidebarCaption}>PKR · Private club management</Text></View>
   </ScrollView></View>}
   <View style={s.nativeMain}>
  <View style={[s.header,wide&&s.headerWide]}>{wide?<Text numberOfLines={1} style={[s.headerClub,s.headerBreadcrumb]}>{room?.name||'Private club'} › {showAccount?'Account':tabs.find(t=>t.id===screen)?.label||'Home'}</Text>:<><Pressable accessibilityRole="button" accessibilityLabel="PKR Home" disabled={busy} onPress={()=>{setScreen('home');setMessage('')}}><Wordmark width={originalPresentation?78:layout.brandWidth}/></Pressable>{!!account&&<Text style={s.headerClub} numberOfLines={1}>{room?.name||'Private club'}</Text>}</>}<View style={s.headerActions}>
   <Pressable accessibilityRole="button" accessibilityLabel={'Switch appearance, '+preference} onPress={()=>chooseAppearance(preference==='dark'?'light':preference==='light'?'system':'dark')} style={s.headerIcon}><V5NativeIcon name={mode==='dark'?'sun':'moon'} size={18}/></Pressable>
   {!!account&&<><Pressable accessibilityRole="button" accessibilityLabel="Notifications" disabled={busy} onPress={()=>openAccount('inbox')} style={s.headerIcon}><V5NativeIcon name="bell" size={18}/></Pressable>
   <Pressable accessibilityRole="button" accessibilityLabel="Account and notification settings" accessibilityState={{selected:screen==='account',disabled:busy}} disabled={busy} onPress={()=>openAccount()} style={s.headerIcon}><View style={s.headerAvatar}>{me?.avatar_url?<Image source={{uri:me.avatar_url}} style={{width:33,height:33}}/>:<Text style={s.headerAvatarText}>{(me?.name||'PKR').trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</Text>}</View></Pressable></>}
  </View></View>
  {nativeEnvironment==='staging'&&<Text style={s.environment}>STAGING · TEST ONLY</Text>}
  {!account&&<AppearanceControl/>}
  {!ready?<View style={s.loading}><ActivityIndicator size="large" color={palette.accentOnSurface}/><Body>Opening PKR…</Body></View>:!account?
   <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
    <Text style={s.kicker}>YOUR PRIVATE CLUB</Text><Text style={s.headline}>Poker night, sorted.</Text>
    {lost&&<OfflineTable retry={()=>void loadAccount()}/>}
    <Panel title="Sign in to PKR">
     <Body>Use your existing Google account. Hosts and players keep their approved clubs and game history. PKR opens Google in your phone's browser and returns you to the app.</Body>
     <Action label={busy?'Checking…':'Continue with Google'} disabled={busy||nativeEnvironment==='unconfigured'} onPress={()=>void google()}/>
     <Action label={recovery?'Hide account recovery':'Joined via WhatsApp? Recover original membership'} secondary disabled={busy} onPress={()=>setRecovery(v=>!v)}/>
     {recovery&&<>
     <Body>For an original phone-only account, generate a five-minute transfer code from your signed-in browser at {nativeWebOrigin.replace('https://','')}/install. After connecting, link Google in Account settings. Do not create a second profile.</Body>
     <TextInput style={s.field} value={transfer} onChangeText={setTransfer} secureTextEntry autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Transfer code" placeholder="16-character code" placeholderTextColor={palette.muted} maxLength={23}/>
     <Action label={busy?'Checking…':'Restore access'} disabled={busy||!transfer.trim()||nativeEnvironment==='unconfigured'} onPress={()=>void redeem()}/>
     </>}
     {nativeEnvironment==='unconfigured'&&<Text style={s.message}>This build is not configured for an approved PKR API environment.</Text>}
     <Action label="Retry saved session" secondary disabled={busy} onPress={()=>void loadAccount()}/>
    </Panel>
    <Panel title="New member?"><Body>Ask your host for a private WhatsApp invitation. You can join in your browser without installing the native app.</Body>{(inviteEnabled||pendingInvite)&&<>{!!pendingInvite&&<Body>Your invitation is saved. Sign in to your original PKR account to continue.</Body>}<TextInput style={s.field} value={invitePaste} onChangeText={setInvitePaste} accessibilityLabel="Paste invitation link" placeholder="Paste invitation link" placeholderTextColor={palette.muted} autoCapitalize="none" autoCorrect={false}/><Action label="Save invitation" secondary disabled={!invitePaste.trim()} onPress={()=>{const t=invitationToken(invitePaste);if(t){retainInvitation(t);setInvitePaste('');setMessage('Invitation saved. Sign in to continue.')}else setMessage('Use a valid invitation from this PKR environment.')}}/>{!!pendingInvite&&<Action label="Forget invitation" secondary onPress={closeInvitation}/>}</>}</Panel>
    {!!pendingInvite&&<NativePhoneInvitation key={pendingInvite} token={pendingInvite} onSignedIn={()=>void loadAccount()}/>}
    {!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}
   </ScrollView>:
   <ScrollView style={s.nativeScroll} contentContainerStyle={[s.body,wide&&originalPresentation&&{paddingHorizontal:windowWidth<=1100?24:35,paddingTop:windowWidth<=1100?28:34}]} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl tintColor={palette.accentOnSurface} refreshing={refreshing} onRefresh={refresh}/>}>
    {!showAccount&&screen!=='home'&&room&&<View style={s.v5PageHeading}><View style={s.accountIdentityCopy}><Text style={s.kicker}>{room.name.toUpperCase()}</Text><Text accessibilityRole="header" style={s.v5PageTitle}>{screen==='games'?'Games':screen==='players'?'Players':screen==='results'?'Results':'Payments'}</Text><Text style={s.accountCaption}>{screen==='games'?'Live tables, upcoming nights and saved games.':screen==='players'?'Your club members and their performance.':screen==='results'?'Club standings, performance and saved records.':'Balances, settlements and underlying records.'}</Text></View>{screen==='players'&&isHost&&peopleView==='directory'&&<Action label="Invite player" disabled={busy} onPress={()=>setPeopleView('invitations')}/>}</View>}
    {!wide&&rooms.length>1&&<ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.roomTabs} contentContainerStyle={s.wrap}>{rooms.map(r=><Choice key={r.id} text={clubLabel(r,rooms)} selected={r.id===selected} disabled={busy} onPress={()=>selectRoom(r.id)}/>)}</ScrollView>}
    {!!me&&(inviteEnabled||pendingInvite)&&(screen==='home'||screen==='account'||screen==='players'||!room)&&!(screen==='home'&&room&&!pendingInvite)&&<NativeInvitationInbox key={me.id} accountId={me.id} accountName={me.name} pendingToken={pendingInvite} onToken={retainInvitation} onClose={closeInvitation} onClub={id=>{selectRoom(id);void loadAccount()}} onRefreshAccount={()=>void loadAccount()} onSwitchAccount={()=>void signOut()}/>}
    {!room||!me?<Panel title="No approved clubs"><Body>Ask your host to send a personal invitation and join in your browser. Pull to refresh after approval.</Body></Panel>:<>
     {screen==='home'&&<V5Home deviceStatus={<>{alertState==='enabled'&&<Pressable accessibilityRole="button" accessibilityLabel="Notifications enabled — manage notifications" onPress={()=>openAccount('notifications')} style={{alignSelf:'flex-end',paddingVertical:6,paddingHorizontal:10}}><Text style={{color:palette.ink,fontSize:12}}>Notifications enabled · Manage</Text></Pressable>}{alertState!=='enabled'&&alertState!=='checking'&&!dismissedAlerts.includes(scope)&&<View testID="home-notification-reminder" style={{padding:10,borderWidth:1,borderColor:palette.line,borderRadius:10,gap:6}}><Text style={{color:palette.ink,fontSize:13,fontWeight:'600'}}>{alertTitle[alertState]}</Text><Text style={{color:palette.muted,fontSize:12}}>{alertState==='off'?'Enable game, result and payment alerts.':alertState==='blocked'?'Allow alerts in phone settings.':'Review device notification status.'}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Pressable accessibilityRole="button" disabled={busy} onPress={()=>openAccount('notifications')} style={{padding:8}}><Text style={{color:palette.ink,fontWeight:'600'}}>Manage notifications</Text></Pressable><Pressable accessibilityRole="button" disabled={busy} onPress={()=>setDismissedAlerts(v=>v.includes(scope)?v:[...v,scope])} style={{padding:8}}><Text style={{color:palette.muted}}>Not now</Text></Pressable></View></View>}</>} homeView={homeView} clubLayout={savedClubLayout} key={'v5-home:'+scope} room={room} memberId={me.id} games={currentSnapshot.games} board={board||null} loading={loading} error={roomError} requestError={currentSnapshot.requestError} approvalCount={loading||roomError||currentSnapshot.requestError?null:currentSnapshot.requests.length} refreshKey={refreshKey} busy={busy}
      onSchedule={()=>goGames('sessions','',true)} onGames={()=>goGames()} onSession={(id,section)=>goGames(section||'sessions',id)} onHistory={goResults} onCalendar={()=>goGames('calendar')} onAvailability={()=>{goGames('calendar');setAvailabilityFirst(true)}} onResults={()=>goResults()} onPlayers={()=>goPeople(isHost&&currentSnapshot.requests.length?'approvals':'directory')} onPayments={()=>{setPaymentTarget(undefined);setScreen('payments')}} onPersonalPayments={()=>{setPaymentScope('mine');setPaymentTarget(undefined);setScreen('payments')}} onPersonalPayment={target=>{setPaymentScope('mine');setPaymentTarget(target);setScreen('payments')}} onInbox={()=>openAccount('inbox')} onPerformance={()=>openRecords('overview')} onClub={(id,target)=>{if(busy||actionLock.current||!rooms.some(r=>r.id===id&&r.status!=='ended'))return;selectRoom(id);if(target==='Payments'){setPaymentScope('mine');setScreen('payments')}else setScreen('home')}} onRetry={refresh}/>}
     {screen==='home'&&!originalPresentation&&<NativeClubExperience key={'club-tools-home:'+scope} room={room} memberId={me.id} mode="home" disabled={busy||loading||!!roomError} openClub={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id))selectRoom(id)}} openPayments={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id&&r.status==='active')){selectRoom(id);setPaymentScope('mine');setScreen('payments');setMessage('')}}}/>}
     {screen==='home'&&alertGame?.scope===scope&&<NativeInvitedGame key={alertGame.scope+':'+alertGame.id} gameId={alertGame.id} expectedRoomId={room.id} onClose={()=>setAlertGame(null)}/>}
     {screen==='home'&&inviteEnabled&&!pendingInvite&&<NativeInvitationInbox compact key={me.id} accountId={me.id} accountName={me.name} pendingToken={pendingInvite} onToken={retainInvitation} onClose={closeInvitation} onClub={id=>{selectRoom(id);void loadAccount()}} onRefreshAccount={()=>void loadAccount()} onSwitchAccount={()=>void signOut()}/>}
     {screen==='games'&&<>
      <V5SectionTabs<GameView> label="Games sections" value={gameView} options={([{id:'sessions',label:'Overview'},{id:'rsvps',label:'RSVPs'},{id:'calendar',label:'Calendar'},{id:'tools',label:'Hosting tools'},{id:'history',label:'History'}] as {id:GameView;label:string}[]).filter(o=>o.id!=='tools'||canManage)} disabled={busy} onChange={setGameView}/>
      {/* Keep the host session mounted during intra-Games navigation so drafts
          and live/offline controls are not reset by an RSVP/calendar tap. */}
      <ReferencePresentation enabled={false}><View style={gameView==='sessions'||(gameView==='tools'&&!canManage)?s.sectionBody:s.hiddenSection}>
       {!!roomError&&<Text accessibilityRole="alert" style={s.message}>{roomError}</Text>}
       {canManage?<>{!loading&&!roomError&&(!game||game.status!=='active')&&<Panel title={game?'Prepare the next game':'Plan your first game'} kicker="GAME NIGHT">
        <Body>{game?savedDate(game.scheduled_at)+' · '+(game.location||'Venue to be confirmed'):'Schedule a session, invite members and organise seats in one place.'}</Body>
        {!!game&&<Body>{board?board.guests.filter(g=>g.status==='yes').length+' confirmed · '+board.guests.filter(g=>g.status==='maybe').length+' maybe':'RSVP counts are not yet available.'}</Body>}
        {!!game&&<Action label="Manage RSVPs" onPress={()=>setGameView('rsvps')}/>}
        <Action label="Calendar & date polls" secondary onPress={()=>setGameView('calendar')}/>
        <Action label="Hosting tools" secondary onPress={()=>setGameView('tools')}/>
       </Panel>}<HostWorkspace key={'host:'+scope+':'+requestedGame+':'+(selectionScope.current===scope&&scheduleRequested)+':'+scheduleDate} room={room} memberId={me.id} initialGameId={requestedGame} initialSchedule={selectionScope.current===scope&&scheduleRequested} initialDate={selectionScope.current===scope?scheduleDate:''} scheduleToolRevision={scheduleToolRevision} onRsvp={id=>{if(id===game?.id)setGameView('rsvps');else goGames('rsvps',id)}} onTools={()=>setGameView('tools')} pendingApprovals={isHost&&!loading&&!roomError&&!currentSnapshot.requestError?currentSnapshot.requests.length:null} onApprovals={isHost?()=>goPeople('approvals'):undefined} onDevice={()=>openAccount('devices')} refreshKey={refreshKey} onChanged={()=>setRefreshKey(k=>k+1)}/><Panel title="Host tools and records"><Body>Manage scheduling, structures, chip inventory, practice, attendance and saved payments without leaving PKR.</Body><Action label="Open native hosting tools" secondary disabled={busy||loading||!!roomError} onPress={()=>setGameView('tools')}/><Action label="Review club payments and export" secondary disabled={busy||loading||!!roomError} onPress={()=>{setPaymentTarget(undefined);setPaymentGameTarget(null);setPaymentScope('club-records');setScreen('payments');setMessage('')}}/><Body>For exceptional audited corrections not available natively, the existing website signs in separately. Return to PKR and refresh saved records afterwards.</Body><Action label="Open exception host console (web) ↗" secondary disabled={busy||loading||!!roomError} onPress={()=>void openWebWorkspace(room.id)}/></Panel></>:<>
        {loading?<ActivityIndicator color={palette.accentOnSurface}/>:game?<V5SessionFeature game={game} club={room.name} confirmed={board?.guests.filter(g=>g.status==='yes').length} disabled={busy} onOpen={()=>setGameView(game.status==='active'?'sessions':'rsvps')}/>:!roomError&&<Body>Your host has not scheduled the next session yet.</Body>}
        {!!game&&!loading&&<NativeMemberGameHub key={'member-hub:'+scope+':'+game.id} gameId={game.id} roomId={room.id} viewerId={me.id} refreshKey={refreshKey} onRefresh={refresh} onRsvp={()=>setGameView('rsvps')}/>}
        <V5SavedGameList title="Upcoming sessions" games={upcomingGames(currentSnapshot.games).filter(g=>g.id!==game?.id)} disabled={busy} onSelect={id=>goGames('sessions',id)} empty="No other upcoming games."/>
        {game?.status==='active'&&<><LiveWorkspace key={scope+':'+game.id} roomId={room.id} gameId={game.id} memberId={me.id} refreshKey={refreshKey}/><GamePlanningWorkspace key={'live-planning:'+scope+':'+game.id} gameId={game.id} status={game.status} memberId={me.id} manager={false} refreshKey={refreshKey}/></>}
       </>}
       {!loading&&!roomError&&(!game||game.status!=='active')&&<><V5SavedGameList title="Recent games" games={settled.slice(0,3)} disabled={busy} onSelect={goResults} empty="Completed games will appear here."/><Action label="View game history" secondary onPress={()=>setGameView('history')}/></>}
      </View></ReferencePresentation>
      {gameView==='tools'&&canManage&&<><Panel title="Hosting tools" kicker="GAME PREPARATION">
       <Body>Prepare a game before creating it. Return to your current scheduler without resetting its draft.</Body>
       <Action label="Open or resume schedule" onPress={openScheduleTool}/>
       <View style={s.wrap}>{([{id:'setup',label:'Schedule & structures'},{id:'equipment',label:'Chip inventory'},{id:'practice',label:'Practice'},{id:'attendance',label:'Attendance & readiness'},{id:'history',label:'Historical records'}] as const).map(v=><Choice key={v.id} text={v.label} selected={hostTool===v.id} disabled={busy} onPress={()=>setHostTool(v.id)}/>)}</View>
      </Panel>{hostTool==='setup'&&<><Panel title="Schedule and game setup"><Body>Templates and tournament structures are available in the scheduler before a game is created.</Body><Action label="Game templates" secondary onPress={openScheduleTool}/><Action label="Calendar & date polls" secondary onPress={()=>setGameView('calendar')}/></Panel><NativeAdvancedTournamentTools key={'advanced:'+scope} roomId={room.id} memberId={me.id} games={currentSnapshot.games} disabled={busy||loading||!!roomError}/></>}{hostTool==='attendance'&&<><Panel title="Attendance and readiness"><Action label="Open current RSVP roster" secondary onPress={()=>setGameView('rsvps')}/></Panel><NativePreGameDesk key={'pregame:'+scope+':'+requestedGame} room={room} memberId={me.id} games={currentSnapshot.games} initialGameId={requestedGame} disabled={busy||loading||!!roomError} onChanged={()=>{setRefreshKey(k=>k+1);void loadRoom(scope,true)}} onSession={id=>goGames('sessions',id)}/></>}{(hostTool==='equipment'||hostTool==='practice')&&<NativePlanningTools key={scope+':'+hostTool} roomId={room.id} section={hostTool==='equipment'?'chips':'practice'}/>}{hostTool==='history'&&<NativeHistoryDesk key={'history-review:'+scope} room={room} memberId={me.id} host={isHost} disabled={busy||loading||!!roomError} onSaved={id=>{setRefreshKey(k=>k+1);void loadRoom(scope,true);goResults(id)}}/>}</>}

      {gameView==='history'&&<ResultsWorkspace key={'games-history:'+scope} roomId={room.id} memberId={me.id} refreshKey={refreshKey} presentation="history" onGamePayments={id=>{setPaymentTarget(undefined);setPaymentGameTarget(previous=>paymentGameEntry(scope,id,previous));setPaymentScope(canManage?'club-records':'mine');setScreen('payments');setMessage('')}}/>}
      {gameView==='rsvps'&&<>
       {!board&&!currentSnapshot.rsvpError&&<Panel title="RSVPs & Sharing"><Body>{loading?'Checking the next session…':roomError?'Game records are unavailable.':game?.status==='active'?'The current session is already in progress.':'No RSVP board is available for the next session.'}</Body><Action label="Return to sessions" secondary onPress={()=>setGameView('sessions')}/></Panel>}
      {!!currentSnapshot.rsvpError&&<Panel title="RSVP unavailable"><Body>{currentSnapshot.rsvpError}</Body><Action label="Retry" secondary onPress={()=>void loadRoom(scope)}/></Panel>}
      {!!board&&!!game&&<Panel title="Your RSVP" kicker="ARRIVAL AND SEAT">
       <Body>{board.guests.filter(g=>g.status==='yes').length} players coming</Body><Body>{rsvpCutoff(board.planning,rsvpNow).label}</Body>
       {savedRsvp&&<Text style={s.message}>Saved: {savedRsvp.status==='no'?'Not coming':choices.find(c=>c.value===savedRsvp.arrival_option)?.label||savedRsvp.arrival_option}{savedRsvp.seat_number?' · Seat '+savedRsvp.seat_number:''}</Text>}
       {rsvpDeadlineClosed?<Body>The RSVP deadline has passed. Contact the host.</Body>:savedRsvp&&!currentSnapshot.hasRsvpKey&&!board.account_bound?<Body>An RSVP under your name exists elsewhere. Edit it in the original browser or ask your host.</Body>:<>
        <View style={s.wrap}>{choices.map(c=><Choice key={c.value} text={c.label} selected={choice===c.value} disabled={busy} onPress={()=>setDraftChoice(c.value,c.status==='yes'?seat:null)}/>)}</View>
        {choiceStatus==='yes'&&<><Body>Choose an available seat (optional).</Body><View style={s.wrap}><Choice text="Any" selected={seat===null} disabled={busy} onPress={()=>setDraftChoice(choice,null)}/>{Array.from({length:board.game.seats},(_,i)=>i+1).filter(n=>!occupied.has(n)||n===savedRsvp?.seat_number).map(n=><Choice key={n} text={'Seat '+n} selected={seat===n} disabled={busy} onPress={()=>setDraftChoice(choice,n)}/>)}</View></>}
        <Action label={busy?'Saving…':'Save RSVP'} disabled={busy||!choice||!choiceStatus} onPress={()=>void saveResponse()}/>
       </>}
      </Panel>}
      {!!game&&canManage&&['scheduled','lobby'].includes(game.status)&&<Action label="Manage scheduled session, seats and RSVP choices" secondary disabled={busy} onPress={()=>goGames('tools',game.id)}/>}
      {!!board&&canManage&&!!board.planning&&!!game&&['scheduled','lobby'].includes(game.status)&&<NativeRsvpPolicy key={scope+':'+game.id} gameId={game.id} scheduledAt={game.scheduled_at} planning={board.planning} onSaved={()=>loadRoom(scope,true)}/>}
       {!!board&&<Panel title="Who’s coming">{canManage&&<Action label="Preview WhatsApp RSVP update" secondary disabled={busy} onPress={()=>void shareAttendance()}/>}{board.guests.length?board.guests.map(g=><Row key={g.id} label={g.display_name} value={(g.status==='no'?'Not coming':choices.find(c=>c.value===g.arrival_option)?.label||g.arrival_option)+(g.seat_number?' · Seat '+g.seat_number:'')}/>):<Body>No responses yet.</Body>}</Panel>}
       {!!game&&['scheduled','lobby'].includes(game.status)&&!canManage&&<GamePlanningWorkspace key={'planning:'+scope+':'+game.id} gameId={game.id} status={game.status} memberId={me.id} manager={false} refreshKey={refreshKey}/>}
      </>}
      {gameView==='calendar'&&<>
       {availabilityFirst&&<ClubPlanningWorkspace key={'planning:'+scope} room={room} refreshKey={refreshKey} section="games"/>}
       {loading?<ActivityIndicator color={palette.accentOnSurface}/>:roomError?<Body>{roomError}</Body>:<V5Calendar key={'calendar:'+scope} games={currentSnapshot.games} disabled={busy} onSelect={id=>{const record=currentSnapshot.games.find(g=>g.id===id);if(record?.status==='settled')goResults(id);else goGames('sessions',id)}} onSchedule={canManage?day=>goGames('sessions','',true,day):undefined}/>}
       {!availabilityFirst&&<ClubPlanningWorkspace key={'planning:'+scope} room={room} refreshKey={refreshKey} section="games"/>}
      </>}
     </>}
     {screen==='results'&&<>
      <V5SectionTabs<ResultView> label="Results sections" value={resultView} options={[{id:'overview',label:'Overview'},{id:'standings',label:'Standings'},{id:'history',label:'History'}]} disabled={busy} onChange={value=>{setResultSelection('');setResultView(value)}}/>
      {resultView==='overview'&&<><ResultsWorkspace key={'results-overview:'+scope} roomId={room.id} memberId={me.id} refreshKey={refreshKey} presentation="overview"/><ClubWorkspace viewer={me.id} key={'standings-preview:'+scope} room={room} refreshKey={refreshKey} section="standings" preview onAllStandings={()=>setResultView('standings')}/>{!originalPresentation&&<NativeClubExperience key={'club-tools-results:'+scope} room={room} memberId={me.id} mode="results" disabled={busy||loading||!!roomError} openClub={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id))selectRoom(id)}} openPayments={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id&&r.status==='active')){selectRoom(id);setPaymentScope('mine');setScreen('payments');setMessage('')}}}/>}</>}
      {resultView==='history'&&<ResultsWorkspace key={'results:'+scope+':'+requestedResult} initialGameId={requestedResult} roomId={room.id} memberId={me.id} refreshKey={refreshKey} presentation="history" onGamePayments={id=>{setPaymentTarget(undefined);setPaymentGameTarget(previous=>paymentGameEntry(scope,id,previous));setPaymentScope(canManage?'club-records':'mine');setScreen('payments');setMessage('')}}/>}
      {resultView==='standings'&&<><ClubWorkspace viewer={me.id} key={'standings:'+scope} room={room} refreshKey={refreshKey} section="standings"/><ClubPlanningWorkspace key={'seasons:'+scope} room={room} refreshKey={refreshKey} section="results"/></>}
     </>}
     {screen==='payments'&&<>{canManage&&<V5SectionTabs<'club-records'|'mine'> label="Payment scope" value={paymentScope} options={[{id:'mine',label:'My payments'},{id:'club-records',label:'Club payments'}]} disabled={busy} onChange={v=>{setPaymentTarget(undefined);setPaymentScope(v)}}/>}{canManage&&paymentScope==='club-records'?<V5ClubPayments key={'club-payments:'+scope+':'+paymentGame.entryKey} initialGameId={paymentGame.gameId} onClearGame={clearPaymentGameFilter} roomId={room.id} memberId={me.id} refreshKey={refreshKey} onReviewGame={id=>goGames('sessions',id)}/>:<PaymentsWorkspace key={'payments:'+scope+':'+(paymentTarget||'default')+':'+paymentGame.entryKey} initialGameId={paymentGame.gameId} onClearGame={clearPaymentGameFilter} initialTarget={paymentTarget} roomId={room.id} memberId={me.id} refreshKey={refreshKey} onReviewGame={id=>goGames('sessions',id)}/>}</>}
     {screen==='payments'&&!originalPresentation&&<NativeClubExperience key={'club-tools-payments:'+scope} room={room} memberId={me.id} mode="payments" disabled={busy||loading||!!roomError} openClub={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id))selectRoom(id)}} openPayments={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id&&r.status==='active')){selectRoom(id);setPaymentScope('mine');setScreen('payments');setMessage('')}}}/>}
     {screen==='players'&&<>
      <V5SectionTabs<PeopleView> label="Players sections" value={isHost?peopleView:'directory'} options={isHost?[{id:'directory',label:'Directory'},{id:'invitations',label:'Invitations'},{id:'approvals',label:'Approvals'}]:[{id:'directory',label:'Directory'}]} disabled={busy} onChange={setPeopleView}/>
      {(!isHost||peopleView==='directory')&&<><ClubWorkspace viewer={me.id} key={'club:'+scope} room={room} refreshKey={refreshKey} section="players" onInvitations={()=>isHost?goPeople('invitations'):openAccount('inbox')}/>{isHost&&<NativeMembershipLifecycle key={'membership-audit:'+scope} roomId={room.id} viewer={me.id} onChanged={()=>{setRefreshKey(k=>k+1);void loadRoom(scope,true)}}/>}{isHost&&<NativePlayerAdmin key={'player-admin:'+scope} roomId={room.id} viewer={me.id} disabled={busy||loading||!!roomError} onChanged={()=>{setRefreshKey(k=>k+1);void loadRoom(scope,true)}}/>}{!isHost&&<Panel title="Club access" kicker="INVITATIONS"><Body>Share this link only with already approved members. Personal invitations and membership approvals are reserved for the club host. Co-hosts can still manage games and permitted player requests.</Body><Action label="Share approved-member link" secondary disabled={busy} onPress={()=>void shareRoom()}/></Panel>}{canManage&&<Action label="Game management and member requests" secondary disabled={busy} onPress={()=>goGames('sessions')}/>}</>}
      {isHost&&peopleView==='invitations'&&<>
       {inviteEnabled&&<NativeInvitationCentre key={'invitations:'+scope} clubId={room.id} onApprovals={()=>goPeople('approvals')}/>}
       <Panel title={inviteEnabled?'Previous invitations & account recovery':'Invite a player'}><Body>Create a personal, one-use link. Choose WhatsApp in the share sheet; nothing sends automatically.</Body><TextInput style={s.field} value={inviteName} onChangeText={setInviteName} placeholder="Player name" placeholderTextColor={palette.muted} accessibilityLabel="Player name"/><TextInput style={s.field} value={invitePhone} onChangeText={setInvitePhone} placeholder="Mobile number" placeholderTextColor={palette.muted} accessibilityLabel="Player mobile" keyboardType="phone-pad"/><Action label="Create WhatsApp invitation" disabled={busy||inviteName.trim().length<2||invitePhone.trim().length<8} onPress={()=>void invite()}/></Panel>
      <Panel title="Club access" kicker="INVITATIONS"><Body>Share this link only with already approved members. Personal invitations and membership approvals are reserved for the club host. Co-hosts can still manage games and permitted player requests.</Body><Action label="Share approved-member link" secondary disabled={busy} onPress={()=>void shareRoom()}/></Panel>
      </>}
      {isHost&&peopleView==='approvals'&&<>
       <Panel title={'Pending approvals'+(loading||roomError||currentSnapshot.requestError?' (—)':' ('+currentSnapshot.requests.length+')')} kicker="HOST ACTIONS">
        {(roomError||currentSnapshot.requestError)?<><Text accessibilityRole="alert" style={s.message}>{roomError||currentSnapshot.requestError}</Text><Action label="Refresh requests" disabled={busy||loading} onPress={refresh}/></>:loading?<Body>Checking requests…</Body>:currentSnapshot.requests.length?currentSnapshot.requests.map(r=><View key={r.id} style={s.request}><Text style={s.rowName}>{r.name}</Text><Body>{approvalSource(r)} · {approvalScope(r)} · {r.role}</Body><Body>Expected: {r.expected_member}{r.recovery?' · Recover original account':r.rejoin?' · Rejoin original account':''}</Body>{r.phone&&<Body>Phone: {r.phone}</Body>}{r.game_id&&<Body>Game: {r.game_id}</Body>}<View style={s.wrap}><Action label="Approve" disabled={busy} onPress={()=>Alert.alert('Verify this request?',r.name+' · '+approvalScope(r)+' · '+r.role+'. Verify the intended identity through the original contact.',[{text:'Cancel',style:'cancel'},{text:'Approve',onPress:()=>void decide(r,true)}])}/><Action label="Decline" secondary disabled={busy} onPress={()=>Alert.alert('Decline this request?',r.name+' · '+approvalScope(r),[{text:'Cancel',style:'cancel'},{text:'Decline',style:'destructive',onPress:()=>void decide(r,false)}])}/></View></View>):<Body>{loading?'Checking requests…':'No requests pending.'}</Body>}
       </Panel>
      </>}
     </>}
    </>}
    {!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}

    {me&&showAccount&&<AccountLayout person={me} room={room} view={accountView} busy={busy||layoutBusy} onSelect={v=>openAccount(v)} onSignOut={confirmSignOut} onSupport={()=>void Linking.openURL(nativeWebOrigin+'/support').catch(()=>setMessage('Could not open support.'))}>
     {accountView==='my-profile'&&<>
      <AccountHeading title="My profile" caption="Your account identity and your player information."/>
      <Panel title="Personal account"><View style={{flexDirection:'row',alignItems:'center',gap:14}}><AccountPortrait person={me} large/><View style={s.accountIdentityCopy}><Text style={s.accountName}>{me.name}</Text><AccountText>{me.email||'Approved account'} · Signed in</AccountText></View></View><AccountRow title="Sign-in identity" caption="Your original linked account stays unchanged."><AccountText>{me.email?'Linked email':'Approved account'}</AccountText></AccountRow><Action label="Sign out" secondary disabled={busy} onPress={confirmSignOut}/></Panel>
      <Panel title="My player information"><AccountText>Club-specific display details and access.</AccountText><AccountText>Selected poker club</AccountText><View style={s.wrap}>{rooms.map(r=><Choice key={r.id} text={clubLabel(r,rooms)} selected={selected===r.id} disabled={busy} onPress={()=>{selectRoom(r.id);setScreen('account')}}/>)}</View>
       {room?<><AccountRow title="Club membership" caption={room.name}><AccountText>{room.role==='host'?'Host':room.role==='cohost'?'Co-host':'Player'}</AccountText></AccountRow><MemberCard detailsOnly key={'my-profile:'+scope} room={room} member={{id:me.id,name:me.name,role:room.role||'member',avatar_url:me.avatar_url}} viewer={me.id} refreshKey={refreshKey}/></>:<AccountText>Join an approved poker club to create your player profile.</AccountText>}
      </Panel>
      {room&&<AccountRecordSummary key={'summary:'+scope} room={room} person={me} refreshKey={refreshKey} onOpen={openRecords}/>}
      {!originalPresentation&&<NativeClubExperience key={'club-tools-account:'+me.id+':'+scope} room={room} memberId={me.id} mode="account" disabled={busy} openClub={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id))selectRoom(id)}} openPayments={id=>{if(!busy&&!actionLock.current&&rooms.some(r=>r.id===id&&r.status==='active')){selectRoom(id);setPaymentScope('mine');setScreen('payments');setMessage('')}}}/>}
     </>}
     {accountView==='records'&&<>
      <AccountHeading title="My poker record" caption="Verified results and settlement history for your selected club."/>
      <Action label="Back to my profile" secondary onPress={()=>openAccount('my-profile')}/>
      {room?<ResultsWorkspace key={'my-records:'+scope+':'+recordTab} roomId={room.id} memberId={me.id} player={me.name} refreshKey={refreshKey} presentation="profile" initialProfileTab={recordTab} identity={{viewerId:me.id,club:room.name,role:room.role==='host'?'Host':room.role==='cohost'?'Co-host':'Player',avatarUrl:me.avatar_url}}/>:<AccountText>No club connected.</AccountText>}
     </>}
     {accountView==='appearance'&&<>
      <AccountHeading title="Appearance" caption="Changes apply only to this device, not other devices or club members."/>
      <Panel title="Colour mode"><AccountText>Same Power Play identity, whichever mode you use.</AccountText><View style={s.accountSegments}>{(['light','dark','system'] as const).map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:preference===v,disabled:!appearanceReady}} disabled={!appearanceReady} onPress={()=>chooseAppearance(v)} style={[s.accountSegment,{flex:1},preference===v&&s.accountSegmentSelected]}><Text style={[s.accountSegmentText,{textAlign:'center'},preference===v&&s.accountTabTextSelected]}>{v==='dark'?'Dark':v==='light'?'Light':'System'}</Text></Pressable>)}</View>{appearanceStorageError&&<AccountText>Display mode changed for this session; storage could not be confirmed.</AccountText>}</Panel>
      <Panel title="Home experience"><AccountText>Choose what opens when you tap Home on this device. This preference is not synced to other devices and does not change your club's shared layout.</AccountText><AccountChoice title="Game Night Focus" caption="Next game, RSVP and the actions you need now." selected={homeView==='night'} disabled={!personalReady} onPress={()=>chooseHome('night')}/><AccountChoice title="Complete overview" caption="Club games, results, payments and detailed tools." selected={homeView==='full'} disabled={!personalReady} onPress={()=>chooseHome('full')}/>{personalStorageError['pkr_native_home_view_v2']&&<Text accessibilityRole="alert" style={s.message}>Home preference changed for this session; device storage could not be confirmed.</Text>}<Action label="Open Home" secondary onPress={()=>setScreen('home')}/></Panel>
      <Panel title="Club-wide layout"><AccountRow title="Club appearance" caption="The shared dashboard is managed separately."><Action label="Open club settings" secondary onPress={()=>openAccount('club')}/></AccountRow></Panel>
     </>}
     {accountView==='devices'&&<>
      <AccountHeading title="Security & devices" caption="Manage the identity you use to sign in and access PKR."/>
      <NativeIdentityEvidence key={me.id} viewer={me.id} disabled={busy} onLink={linkGoogle}/><Panel title="Sign-in & recovery"><AccountRow title="Sign-in identity" caption={me.email||'Approved account without a saved email'}><AccountText>Signed in</AccountText></AccountRow><AccountRow title="Account recovery" caption="Recover access without creating a duplicate player."><Action label="Recovery guide" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/support').catch(()=>setMessage('Could not open account recovery and support.'))}/></AccountRow>{!me.email&&<AccountRow title="Link Google" caption="Only for eligible phone-only accounts."><Action label="Link Google to existing membership" secondary disabled={busy} onPress={linkGoogle}/></AccountRow>}</Panel>
      <Panel title="This device"><AccountRow title="Current session" caption={Platform.OS==='ios'?'iPhone or iPad':'Android device'}><AccountText>Active</AccountText></AccountRow><AccountRow title="Installation" caption="Install or reconnect PKR using the approved account."><Action label="Installation guide" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/install').catch(()=>setMessage('Could not open installation guide.'))}/></AccountRow><AccountRow title="Biometric unlock" caption="Requires supported native security."><AccountText>Not enabled</AccountText></AccountRow></Panel>
      <Panel title="App updates & troubleshooting"><NativeVersionInformation/><Action label={advanced?'Hide troubleshooting':'Show troubleshooting'} secondary onPress={()=>setAdvanced(v=>!v)}/>{advanced&&<><AccountText>Native app updates are installed through the original distribution channel. Refresh account records without changing game history.</AccountText><Action label="Refresh account & records" secondary disabled={busy} onPress={refresh}/><Action label="Installation & update help" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/support').catch(()=>setMessage('Could not open support.'))}/></>}</Panel>
      <Panel title="Session"><AccountRow title="Sign out" caption="Synchronise pending game changes first."><Pressable accessibilityRole="button" disabled={busy} onPress={confirmSignOut}><Text style={s.signOut}>Sign out</Text></Pressable></AccountRow><AccountRow title="Switch account" caption="Sign out before signing in to another existing account."><Action label="Switch account" secondary disabled={busy} onPress={confirmSwitchAccount}/></AccountRow></Panel>
     </>}
     {accountView==='notifications'&&<>
      <AccountHeading title="Notifications" caption="Saved club alerts are separate from delivery on this device."/>
      <Panel title="Notification inbox"><AccountRow title="Club alerts" caption="Your saved game, result and payment updates."><Action label="Open inbox" secondary onPress={()=>openAccount('inbox')}/></AccountRow></Panel>
      {room?<><Panel title="Device & club alerts"><AccountText>Selected poker club</AccountText><View style={s.wrap}>{rooms.map(r=><Choice key={r.id} text={clubLabel(r,rooms)} selected={selected===r.id} disabled={busy} onPress={()=>{selectRoom(r.id);setScreen('account')}}/>)}</View><AccountRow title="Push notifications" caption="Registration and device permission are separate."><AccountText>{alertTitle[alertState]}</AccountText></AccountRow>{alertState==='enabled'?<><Action label="Send a test notification" disabled={busy} onPress={()=>void testAlert()}/><Action label="Turn alerts off" secondary disabled={busy} onPress={()=>void disableAlerts()}/></>:alertState==='off'?<Action label="Enable native alerts" disabled={busy} onPress={()=>void enableAlerts()}/>:alertState==='blocked'?<Action label="Open phone settings" disabled={busy} onPress={()=>void Linking.openSettings().catch(()=>setMessage('Open your phone settings to allow PKR notifications.'))}/>:<AccountText>{alertState==='unavailable'?'Native push delivery is not configured. Your saved inbox is separate.':'Current registration could not be verified.'}</AccountText>}<Action label="Check notification status" secondary disabled={busy} onPress={()=>setAlertCheck(v=>v+1)}/><AccountRow title="Device permission"><AccountText>{permissionLabel(alertPermission)}</AccountText></AccountRow><AccountRow title="Club registration"><AccountText>{registrationLabel(alertRegistered)}</AccountText></AccountRow><AccountRow title="Last delivery test"><AccountText>{evidenceLabel(alertEvidence)}</AccountText></AccountRow>{alertEvidence?.outcome==='accepted'&&!alertEvidence.receivedAt&&<Action label="I received the test" secondary disabled={busy||alertRegistered!==true} onPress={()=>void confirmAlertReceipt()}/>}<AccountText>{setupHelp(Platform.OS==='ios'?'ios':'android',true,alertPermission,true)}</AccountText><AccountText>Push service acceptance is not confirmation of device delivery. Phone settings control background alerts.</AccountText><Action label="Phone setup guide" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/install?group='+encodeURIComponent(room.id)).catch(()=>setMessage('Could not open setup guide.'))}/></Panel>
       <NativeNotificationRooms key={'club-alerts:'+scope+':'+refreshKey+':'+alertCheck} memberId={me.id} projectId={PROJECT_ID} disabled={busy}/>
       <NotificationWorkspace key={'preferences:'+scope} mode="preferences" canManage={canManage} roomId={room.id} refreshKey={refreshKey} onOpen={()=>{}}/>
       {room.role==='host'&&<NativeNotificationDiagnostics key={'notification-diagnostics:'+scope} roomId={room.id} memberId={me.id} refreshKey={refreshKey}/>}
      </>:<Panel title="Device & club alerts"><AccountText>Join an approved club to see its notification preferences.</AccountText></Panel>}
      <Panel title="Sounds & accessibility"><AccountRow title="In-app sounds" caption="Foreground notifications on this device."><AccountChoice title={sound?'Sounds on':'Sounds off'} selected={sound} disabled={!personalReady} onPress={()=>chooseSound(!sound)}/></AccountRow>{personalStorageError['pkr_native_foreground_sound_v1']&&<Text accessibilityRole="alert" style={s.message}>Sound preference changed for this session; device storage could not be confirmed.</Text>}<AccountText>Background alert sound is controlled by your phone. PKR cannot override Silent mode.</AccountText></Panel>
     </>}
     {accountView==='inbox'&&<>
      <AccountHeading title="Notification inbox" caption="Your saved club alerts."/><Action label="Notification preferences" secondary onPress={()=>openAccount('notifications')}/>{room?<NotificationWorkspace mode="inbox" canManage={canManage} key={'alerts:'+scope} roomId={room.id} refreshKey={refreshKey} onOpen={item=>setPendingAlert({input:{kind:item.kind,eventId:item.event_id,target:item.target},owner:me.id})}/>:<AccountText>No club connected.</AccountText>}
     </>}
     {accountView==='profile'&&<>
      <AccountHeading title="Subscription" caption="Manage your existing access and original billing channel."/>
      <MembershipWorkspace key={'membership:'+me.id} accountId={me.id} snapshot={membership} verified={membershipVerified} checking={membershipChecking} onRefresh={()=>void loadAccount()}/>
      <Panel title="Billing & entitlement"><AccountText>Check the saved account entitlement. Manage invoices or cancellation through the original billing channel. Do not start a duplicate subscription to restore access. Player access is separate.</AccountText><Action label="Subscription & account help" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/support').catch(()=>setMessage('Could not open account help.'))}/></Panel>
     </>}
     {accountView==='privacy'&&<>
      <AccountHeading title="Privacy & support" caption="Your data, legal information and help in one place."/>
      <Panel title="Your information"><AccountRow title="My records" caption="Review verified saved results and financial history."><Action label="View my records" secondary disabled={!room||busy} onPress={()=>openRecords()}/></AccountRow><Action label="Contact support" secondary onPress={()=>void Linking.openURL('mailto:support@mypkr.app').catch(()=>setMessage('Could not open email support.'))}/><Action label="Help & support" secondary onPress={()=>void Linking.openURL(nativeWebOrigin+'/support').catch(()=>setMessage('Could not open support.'))}/></Panel>
      <NativeSupportSummary key={me.id}/><PrivacyWorkspace key={me.id} memberId={me.id}/>
     </>}
     {accountView==='club'&&<>
      <AccountHeading title="Club settings" caption="Club-scoped information, separate from your personal account."/>
       <NativeClubManagement key={'club-management:'+me.id+':'+(room?.id||'none')} memberId={me.id} roomId={room?.id} disabled={busy||layoutBusy} onChanged={()=>{void loadAccount();setRefreshKey(k=>k+1)}}/>
      <Panel title="Club access"><AccountText>Selected poker club</AccountText><View style={s.wrap}>{rooms.map(r=><Choice key={r.id} text={clubLabel(r,rooms)} selected={r.id===selected} disabled={busy||layoutBusy} onPress={()=>{selectRoom(r.id);setScreen('account')}}/>)}</View><AccountRow title="Membership" caption={room?.name||'No club connected'}><AccountText>{room?.role==='host'?'Host':room?.role==='cohost'?'Co-host':room?'Player':'Member'}</AccountText></AccountRow><Action label="Players" secondary disabled={!room||busy} onPress={()=>goPeople()}/><Action label="Refresh my rooms" secondary disabled={busy} onPress={()=>void loadAccount()}/></Panel>
      <Panel title="Shared dashboard layout"><AccountText>{isHost?'Host-only setting · changes Home priorities for '+(room?.name||'the selected club')+', not live gameplay or device preferences.':'Only your host can change this setting.'}</AccountText>{room?<><AccountText>{savedClubLayout?'Saved layout: '+sharedLayoutName(savedClubLayout):'Checking saved shared layout…'}</AccountText><AccountChoice title="Command Centre" caption="Club overview, payments, results and recent activity." selected={(proposedLayout?.next||savedClubLayout)==='command'} disabled={!isHost||!savedClubLayout||layoutBusy||busy} onPress={()=>previewClubLayout('command')}/><AccountChoice title="Live Poker" caption="Seating, RSVPs and table shortcuts." selected={(proposedLayout?.next||savedClubLayout)==='live'} disabled={!isHost||!savedClubLayout||layoutBusy||busy} onPress={()=>previewClubLayout('live')}/>{(proposedLayout?.next||savedClubLayout)&&<NativeSharedLayoutPreview layout={(proposedLayout?.next||savedClubLayout)!} proposed={!!proposedLayout}/>} {proposedLayout&&isHost&&<><Action label="Save shared layout" disabled={layoutBusy||busy} onPress={()=>void changeClubLayout()}/><Action label="Cancel preview" secondary disabled={layoutBusy||busy} onPress={()=>{setClubLayoutDraft(null);setClubLayoutError('');setClubLayoutNotice('')}}/></>}{clubLayoutError&&<><Text accessibilityRole="alert" style={s.message}>{clubLayoutError}</Text><Action label={proposedLayout?'Reload saved layout and discard preview':'Reload shared layout'} secondary disabled={layoutBusy||busy} onPress={()=>{setClubLayoutDraft(null);setClubLayout(null);setClubLayoutReload(v=>v+1)}}/></>}</>:<AccountText>Join a club to see its selected layout.</AccountText>}{layoutBusy&&<Text accessibilityLiveRegion="polite" style={s.muted}>Checking and saving shared layout…</Text>}{clubLayoutNotice&&<Text accessibilityLiveRegion="polite" style={s.message}>{clubLayoutNotice}</Text>}{room&&savedClubLayout&&!layoutBusy&&!proposedLayout&&<Action label="View dashboard" secondary onPress={()=>setScreen('home')}/>}<AccountText>Both layouts keep the current game at the top. Command Centre places summaries before recent records. Live Poker prioritises RSVP actions and recent records. Device Home detail and colour preferences are unchanged.</AccountText></Panel>
      {canManage&&<Panel title="Host administration"><AccountRow title="Member notification setup" caption={registration?.scope===scope?registration.registered+' of '+registration.total+' members have a registered device. Registration does not guarantee delivery.':'Device registration data unavailable.'}><Action label="View registrations" secondary onPress={()=>goPeople()}/></AccountRow>{isHost&&<AccountRow title="Invitations & approvals" caption="Manage access to your club and games."><Action label="Open player management" secondary onPress={()=>goPeople('invitations')}/></AccountRow>}</Panel>}
     </>}
    </AccountLayout>}
    <Text style={s.footer}>PKR · Private club management</Text>
   </ScrollView>}
  {!wide&&!!account&&rooms.length>0&&<View style={s.bottomNav}>{navigationItems}</View>}
  </View>
 </View>
 </SafeAreaView></ReferencePresentation>;
}
const styles=(palette:Palette)=>StyleSheet.create({
 nativeShell:{flex:1,flexDirection:'row',minWidth:0},nativeMain:{flex:1,minWidth:0},nativeScroll:{flex:1,backgroundColor:palette.bg},
 sidebar:{backgroundColor:palette.chrome,borderRightWidth:1,borderRightColor:palette.line,paddingTop:26,paddingBottom:20},
 sidebarContent:{flexGrow:1,gap:30},sidebarClub:{flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:palette.line,borderRadius:10,backgroundColor:palette.paper,padding:10},sidebarClubIcon:{width:32,height:32,borderRadius:8,backgroundColor:'#263D50',alignItems:'center',justifyContent:'center'},sidebarClubCopy:{flex:1,minWidth:0},sidebarClubName:{fontSize:12,fontWeight:'600',color:palette.ink},sidebarCaption:{fontSize:11,lineHeight:17,color:palette.chromeMuted},
 sidebarNavigation:{gap:7},sidebarLabel:{fontSize:10,letterSpacing:1.4,color:palette.chromeMuted,fontWeight:'600',marginLeft:10,marginBottom:2},sidebarFoot:{marginTop:'auto',gap:14},
 sideNavItem:{height:45,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:12,borderRadius:8,position:'relative',minWidth:0},sideNavSelected:{backgroundColor:palette.selected},sideNavIndicator:{position:'absolute',left:0,width:3,height:23,borderRadius:2,backgroundColor:palette.selectedInk},sideNavLabel:{fontSize:13,fontWeight:'500',color:palette.chromeMuted,flexShrink:1},headerWide:{minHeight:72,paddingHorizontal:24},headerBreadcrumb:{fontSize:12,color:palette.muted},

 page:{flex:1,backgroundColor:palette.chrome,paddingTop:Platform.OS==='android'?StatusBar.currentHeight||0:0},
 header:{minHeight:64,flexDirection:'row',alignItems:'center',gap:6,borderBottomWidth:1,borderBottomColor:palette.line,backgroundColor:palette.bg,paddingHorizontal:18},headerClub:{flex:1,minWidth:0,color:palette.ink,fontSize:11,fontWeight:'600'},headerIcon:{width:37,minHeight:44,justifyContent:'center',alignItems:'center'},headerAvatar:{width:33,height:33,borderRadius:16.5,backgroundColor:'#284358',alignItems:'center',justifyContent:'center',overflow:'hidden'},headerAvatarText:{fontSize:11,fontWeight:'600',color:'#D7E8FB'},environment:{fontSize:10,textAlign:'center',color:palette.muted,backgroundColor:palette.bg},
 brand:{fontSize:27,fontWeight:'900',color:'#FFFFFF',letterSpacing:1},spade:{color:palette.accentOnSurface},
 headerLabel:{color:palette.chromeMuted,fontSize:10,fontWeight:'800',letterSpacing:.6,flexShrink:1,textAlign:'right'},
 headerActions:{flexShrink:0,flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:2,marginLeft:'auto'},
 headerAccount:{minHeight:44,minWidth:64,justifyContent:'center',alignItems:'center',borderWidth:1,borderColor:palette.line,borderRadius:10,paddingHorizontal:8},
 headerAccountSelected:{borderColor:palette.accent},headerAccountText:{color:palette.chromeInk,fontSize:12,fontWeight:'800'},
 accountRoot:{gap:23,minWidth:0},
 accountHeading:{fontSize:32,lineHeight:36,letterSpacing:-1.7,fontWeight:'700',color:palette.ink},
 accountCaption:{fontSize:12,lineHeight:18,color:palette.muted,marginTop:4},
 accountBanner:{backgroundColor:'#18243A',borderWidth:1,borderColor:'#415779',borderRadius:16,padding:19,gap:17},
 accountIdentity:{flexDirection:'row',alignItems:'center',gap:12,minWidth:0},
 accountIdentityCopy:{flex:1,minWidth:0,gap:4},
 accountPortrait:{width:54,height:54,borderRadius:27,borderWidth:2,borderColor:'#657B97',backgroundColor:'#284358',alignItems:'center',justifyContent:'center',overflow:'hidden'},
 accountInitials:{fontSize:19,fontWeight:'600',color:'#D7E8FB'},
 accountName:{fontSize:26,lineHeight:30,letterSpacing:-1,fontWeight:'700',color:'#F5F5EF'},
 accountIdentityDetail:{fontSize:13,lineHeight:18,color:'#C6D3E7'},
 accountStatus:{alignSelf:'flex-start',color:'#D3DFEF',backgroundColor:'#23354E',borderRadius:5,paddingVertical:5,paddingHorizontal:9,fontSize:11,fontWeight:'600'},
 accountTabScroll:{flexGrow:0,borderBottomWidth:1,borderColor:palette.line},
 accountTabs:{flexDirection:'row',gap:19,alignItems:'stretch'},
 accountTab:{borderBottomWidth:2,borderBottomColor:'transparent',minHeight:44,paddingVertical:9,justifyContent:'center'},
 accountTabSelected:{borderBottomColor:palette.accentOnSurface},
 accountTabText:{fontSize:12,fontWeight:'600',color:palette.muted},
 accountTabTextSelected:{color:palette.accentOnSurface},
 accountSectionTitle:{fontSize:19,lineHeight:24,letterSpacing:-.5,fontWeight:'600',color:palette.ink},
 accountPreferenceRow:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:12,paddingVertical:13,borderBottomWidth:1,borderColor:palette.line},
 accountRowTitle:{fontSize:13,fontWeight:'600',color:palette.ink},
 accountSegments:{flexDirection:'row',gap:2,padding:3,borderWidth:1,borderColor:palette.line,borderRadius:8,backgroundColor:palette.paper},
 accountSegment:{minHeight:44,paddingHorizontal:9,justifyContent:'center',borderRadius:5},
 accountSegmentSelected:{backgroundColor:palette.raised},
 accountSegmentText:{fontSize:11,fontWeight:'600',color:palette.muted},
 v5PageHeading:{flexDirection:'row',alignItems:'center',gap:14,flexWrap:'wrap',minWidth:0},v5PageTitle:{fontSize:32,lineHeight:36,fontWeight:'700',letterSpacing:-1.7,color:palette.ink},
 sectionBody:{gap:23},hiddenSection:{display:'none'},
 body:{paddingHorizontal:19,paddingTop:22,paddingBottom:28,gap:23,backgroundColor:palette.bg,flexGrow:1},
 loading:{flex:1,alignItems:'center',justifyContent:'center',gap:16,backgroundColor:palette.bg},
 kicker:{fontSize:12,color:palette.muted,letterSpacing:1.4,fontWeight:'800'},
 headline:{fontSize:32,fontWeight:'900',color:palette.ink,letterSpacing:-0.8},
 muted:{color:palette.muted,fontSize:15,lineHeight:22},
 field:{minHeight:48,borderWidth:1,borderColor:'#B7C4CC',backgroundColor:palette.bg,color:palette.ink,borderRadius:12,paddingHorizontal:13,fontSize:16},
 message:{color:palette.ink,backgroundColor:palette.soft,borderColor:palette.line,borderWidth:1,padding:13,borderRadius:12,fontSize:14,lineHeight:21},
 roomTabs:{flexGrow:0,maxHeight:88},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
 choice:{borderWidth:1,borderColor:palette.line,minHeight:44,justifyContent:'center',paddingVertical:10,paddingHorizontal:13,borderRadius:12,backgroundColor:palette.bg},
 choiceSelected:{borderColor:palette.navy,backgroundColor:palette.navy},
 choiceText:{fontSize:14,color:palette.ink,fontWeight:'700'},choiceTextSelected:{color:'#FFFFFF'},disabled:{opacity:.5},
 gameDate:{fontSize:23,fontWeight:'800',color:palette.ink},
 row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:12,paddingVertical:11,borderBottomColor:palette.line,borderBottomWidth:1},
 rowName:{color:palette.ink,fontWeight:'700',fontSize:15,flexShrink:1},
 rowStatus:{color:palette.muted,fontSize:13,flexShrink:1,textAlign:'right'},
 request:{paddingVertical:15,gap:8,borderBottomColor:palette.line,borderBottomWidth:1},
 signOut:{fontSize:15,color:palette.negative,textAlign:'center',padding:15},
 footer:{color:palette.muted,textAlign:'center',fontSize:12,marginTop:9},
 bottomNav:{backgroundColor:palette.chrome,borderTopWidth:1,borderTopColor:palette.line,flexDirection:'row',gap:3,paddingHorizontal:5,paddingVertical:7},
 navItem:{flex:1,minWidth:0,minHeight:56,alignItems:'center',justifyContent:'center',paddingHorizontal:1,paddingVertical:5,gap:3,borderRadius:12},
 navSelected:{backgroundColor:'transparent'},navIndicator:{position:'absolute',top:-5,height:2,width:23,borderRadius:2,backgroundColor:palette.selectedInk},
 navGlyph:{fontSize:20,fontWeight:'800',color:palette.chromeMuted},navLabel:{fontSize:11,fontWeight:'700',color:palette.chromeMuted,textAlign:'center'},
 navTextSelected:{color:palette.selectedInk}
});

// Reference shell only. Original game/session shell styles above are unchanged.
function referenceShellStyles(p:Palette,width:number){
 const base=styles(p),l=referenceLayout(width);
 return {...base,...StyleSheet.create({
 sidebar:{...base.sidebar,paddingTop:23,paddingBottom:23},sidebarContent:{...base.sidebarContent,gap:22},sidebarNavigation:{...base.sidebarNavigation,gap:4},sideNavItem:{...base.sideNavItem,height:47,borderRadius:9,paddingHorizontal:11},sidebarClubIcon:{...base.sidebarClubIcon,width:34,height:34,backgroundColor:'#203e36'},sidebarClub:{...base.sidebarClub,borderRadius:11},headerWide:{...base.headerWide,minHeight:64,paddingHorizontal:25},header:{...base.header,minHeight:l.headerHeight,paddingHorizontal:l.headerPadding,backgroundColor:p.chrome,gap:l.mobile?5:12},headerIcon:{...base.headerIcon,width:44,minHeight:44},headerAvatar:{...base.headerAvatar,width:34,height:34,borderRadius:17,backgroundColor:'#2d465a'},headerActions:{...base.headerActions,gap:l.mobile?0:8},
 body:{...base.body,width:'100%' as const,maxWidth:1240+2*l.contentPadding,alignSelf:'center' as const,paddingHorizontal:l.contentPadding,paddingTop:l.topPadding,paddingBottom:l.bottomPadding,gap:l.gap},v5PageTitle:{...base.v5PageTitle,fontSize:l.titleSize,lineHeight:Math.ceil(l.titleSize*1.12),letterSpacing:-l.titleSize*.045},headline:{...base.headline,fontSize:l.titleSize,lineHeight:Math.ceil(l.titleSize*1.12),fontWeight:'700' as const},accountCaption:{...base.accountCaption,fontSize:l.mobile?12:13},field:{...base.field,minHeight:44,borderColor:p.line,borderRadius:9},choice:{...base.choice,borderRadius:9},choiceSelected:{...base.choiceSelected,backgroundColor:p.selected,borderColor:p.line},choiceTextSelected:{...base.choiceTextSelected,color:p.selectedInk},bottomNav:{...base.bottomNav,minHeight:l.bottomHeight,paddingHorizontal:3,paddingVertical:3,gap:0},navItem:{...base.navItem,minHeight:52,borderRadius:8,gap:4},navLabel:{...base.navLabel,fontSize:10},navIndicator:{...base.navIndicator,backgroundColor:'transparent'},row:{...base.row,minHeight:l.rowHeight,gap:l.mobile?8:12}
 })};
}
