import {OfflineTable,clearOffline} from './src/OfflineTable';
import {OfflineRead} from './src/api';
import {ThemeProvider,Wordmark,Hero,GamePass,AppearanceControl} from './src/theme';
import {useTheme,useThemeStyles} from './src/theme';
import type {Palette} from './src/theme-tokens';
import {attendance} from './src/club-tools';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Alert,Image,Linking,Platform,Pressable,RefreshControl,ScrollView,Share,StatusBar,StyleSheet,Text,TextInput,View,SafeAreaView} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import {
 type Room,type Player,type Game,type RsvpBoard,type JoinRequest,
 getSession,clearSession,ensureApprovedDeviceSession,redeemTransferCode,getMe,getRooms,getGames,getRsvp,
 saveRsvp,getJoinRequests,decideJoin,inviteMember,registerNative,unregisterNative,testNative,
 nativeOptInKey,nativeRsvpKey,nativeDeviceKey,nativeEnvironment,nativeWebOrigin,isExpiredSession,beginNativeGoogle,finishNativeGoogle,isGoogleReturn
} from './src/api';
import {ResultsWorkspace,PaymentsWorkspace,ClubWorkspace,Panel,Action,openWebWorkspace} from './src/NativeWorkspace';
import {verifyGames,savedDate} from './src/records';
import HostWorkspace,{LiveWorkspace} from './src/HostWorkspace';
import NotificationWorkspace from './src/NotificationWorkspace';
import PrivacyWorkspace from './src/PrivacyWorkspace';
import MembershipWorkspace from './src/MembershipWorkspace';
import {parseMembership,type Membership} from './src/membership-access';
import {ClubPlanningWorkspace,GamePlanningWorkspace} from './src/PlanningWorkspace';

const PROJECT_ID=process.env.EXPO_PUBLIC_EAS_PROJECT_ID||'';
type Screen='home'|'games'|'players'|'results'|'payments'|'account';
type GameView='sessions'|'rsvps'|'calendar';
const tabs:readonly {id:Screen;label:string;glyph:string}[]=[
 {id:'home',label:'Home',glyph:'♠'},{id:'games',label:'Games',glyph:'♣'},
 {id:'players',label:'Players',glyph:'♟'},{id:'results',label:'Results',glyph:'▥'},{id:'payments',label:'Payments',glyph:'$'}
];
type Snapshot={key:string;games:Game[];board:RsvpBoard|null;requests:JoinRequest[];rsvpError:string;requestError:string;alertsOn:boolean;hasRsvpKey:boolean};
type Draft={key:string;choice:string;seat:number|null;dirty:boolean};
const emptySnapshot:Snapshot={key:'',games:[],board:null,requests:[],rsvpError:'',requestError:'',alertsOn:false,hasRsvpKey:false};
const emptyDraft:Draft={key:'',choice:'',seat:null,dirty:false};
const errorText=(e:unknown)=>e instanceof Error?e.message:'PKR could not complete this request.';
const gameOrder=(a:Game,b:Game)=>(a.status==='active'?0:1)-(b.status==='active'?0:1)||a.scheduled_at-b.scheduled_at;
const nextGame=(games:Game[])=>[...games].sort(gameOrder).find(g=>['scheduled','lobby','active'].includes(g.status));
const rsvpFor=(board:RsvpBoard|null,person:Player)=>board?.guests.find(g=>g.display_name.trim().toLocaleLowerCase()===person.name.trim().toLocaleLowerCase());
const choicesFor=(board:RsvpBoard)=>board.responses?.length?board.responses:[...board.options.map(value=>({value,label:value,status:'yes' as const})),{value:'late',label:'Late',status:'yes' as const},{value:'not-coming',label:'Not coming',status:'no' as const}];
Notifications.setNotificationHandler({
 handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:true})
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
 const {s,palette}=useThemeStyles(styles);

 const [lost,setLost]=useState(false);
 const [membership,setMembership]=useState<Membership|null>(null),[membershipVerified,setMembershipVerified]=useState(false),[membershipChecking,setMembershipChecking]=useState(false);
 const [ready,setReady]=useState(false),[account,setAccount]=useState<{person:Player;rooms:Room[]}|null>(null);
 const [selected,setSelected]=useState(''),[screen,setScreen]=useState<Screen>('home');
 const [gameView,setGameView]=useState<GameView>('sessions');
 function goGames(view:GameView='sessions'){setGameView(view);setScreen('games');setMessage('')}
 const [snapshot,setSnapshot]=useState<Snapshot>(emptySnapshot),[draft,setDraft]=useState<Draft>(emptyDraft);
 const [transfer,setTransfer]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
 const [recovery,setRecovery]=useState(false);
 const [refreshing,setRefreshing]=useState(false),[refreshKey,setRefreshKey]=useState(0),[message,setMessage]=useState('');
 const [roomError,setRoomError]=useState(''),[inviteName,setInviteName]=useState(''),[invitePhone,setInvitePhone]=useState('');
 const [pushToken,setPushToken]=useState('');
 const me=account?.person,rooms=account?.rooms||[];
 const room=rooms.find(r=>r.id===selected),scope=me&&room?me.id+':'+room.id:'';
 const isHost=room?.role==='host',canManage=isHost||room?.role==='cohost';
 const currentSnapshot=snapshot.key===scope?snapshot:emptySnapshot;
 const game=nextGame(currentSnapshot.games),board=currentSnapshot.board;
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
 const pendingNotification=useRef(''),accountRequest=useRef(0),roomRequest=useRef(0),signingOut=useRef(false),actionLock=useRef(false);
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
   const target=pendingNotification.current;pendingNotification.current='';
   const verifiedMembership=parseMembership(person,person.id);
   setMembership(verifiedMembership);setMembershipVerified(verifiedMembership!==null);
   setLost(false);setAccount({person,rooms:approved});
   void ensureApprovedDeviceSession().catch(()=>{});
   setSelected(old=>approved.some(r=>r.id===target)?target:approved.some(r=>r.id===old)?old:approved[0]?.id||'');
   if(target&&approved.some(r=>r.id===target))setScreen('home');
   setMessage('');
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
   const data=r.notification.request.content.data;
   if(typeof data?.eventId==='string')pendingNotification.current=data.eventId;
   void loadAccount();notification();
  };
  const sub=Notifications.addNotificationResponseReceivedListener(response);
  const foreground=AppState.addEventListener('change',state=>{if(state==='active'){void loadAccount();notification()}});
  void loadAccount();
  return()=>{sub.remove();foreground.remove()};
 },[loadAccount]);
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
  const request=++roomRequest.current,valid=()=>!signingOut.current&&request===roomRequest.current&&scopeRef.current===key;
  if(!quiet)setLoading(true);
  try{
   const games=verifyGames(await getGames(id),id),next=nextGame(games);
   if(!valid())return;
   let rsvpError='',requestError='';
   const [b,requests,opt]=await Promise.all([
    next&&['scheduled','lobby'].includes(next.status)?getRsvp(next.id).catch(e=>{rsvpError=errorText(e);return null}):Promise.resolve(null),
    a.rooms.find(r=>r.id===id)?.role==='host'?getJoinRequests(id).then(r=>r.requests).catch(e=>{requestError=errorText(e);return [] as JoinRequest[]}):Promise.resolve([] as JoinRequest[]),
    SecureStore.getItemAsync(nativeOptInKey(id,a.person.id))
   ]);
   if(!valid())return;
   if(b&&(!next||b.game.id!==next.id||b.event.id!==id))throw Error('RSVP belongs to a different game.');
   if(!Array.isArray(requests))throw Error('Invalid pending request records.');
   const edit=b&&next?await SecureStore.getItemAsync(nativeRsvpKey(next.id,a.person.id)):null;
   if(!valid())return;
   setSnapshot({key,games,board:b,requests,rsvpError,requestError,alertsOn:opt==='on',hasRsvpKey:!!edit});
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
 },[scope,screen,refreshKey,loadRoom]);
 useEffect(()=>{
  if(!scope||!me||!room||!PROJECT_ID)return;
  let active=true;
  async function restore(){
   const preferred=await SecureStore.getItemAsync(nativeOptInKey(room!.id,me!.id));
   if(preferred!=='on'||!active||scopeRef.current!==scope||signingOut.current)return;
   const permission=await Notifications.getPermissionsAsync();
   if(!permission.granted||!active)return;
   const token=(await Notifications.getExpoPushTokenAsync({projectId:PROJECT_ID})).data;
   if(!active||scopeRef.current!==scope||signingOut.current||!token)return;
   await registerNative(room!.id,token,Platform.OS==='ios'?'ios':'android');
   if(active&&scopeRef.current===scope){await SecureStore.setItemAsync(nativeDeviceKey,token);setPushToken(token);}
  }
  void restore().catch(()=>{});
  return()=>{active=false};
 },[scope,me?.id,room?.id]);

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
  if(!game||!board||!me||!choice||!room||!choices.some(c=>c.value===choice))return;
  const key=scope;
  await action(async()=>{
   requireScope(key);
   const edit=await SecureStore.getItemAsync(nativeRsvpKey(game.id,me.id));
   if(savedRsvp&&!edit)throw Error('An RSVP under your name exists elsewhere. To avoid duplicates, edit it in the original browser or ask your host.');
   requireScope(key);
   const r=await saveRsvp(game.id,{display_name:me.name,arrival_option:choice,seat_number:choiceStatus==='yes'?seat:null,...(edit?{edit_token:edit}:{})});
   if(!r.ok)throw Error('The RSVP update could not be confirmed.');
   if(r.edit_token)await SecureStore.setItemAsync(nativeRsvpKey(game.id,me.id),r.edit_token);
   requireScope(key);setDraft(d=>({...d,dirty:false}));draftRef.current={...draftRef.current,dirty:false};
   await loadRoom(key,true);setMessage('RSVP saved. Your host can see the update.');
  });
 }
 async function decide(request:JoinRequest,approve:boolean){
  if(!isHost||!room)return;const key=scope;
  await action(async()=>{requireScope(key);const r=await decideJoin(room.id,request.id,approve);if(!r.ok)throw Error('Approval not confirmed.');requireScope(key);await loadRoom(key,true);setMessage(approve?request.name+' approved. They can return to their personal invitation.':request.name+' declined.')});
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
   if(!PROJECT_ID)throw Error('Native alerts require a configured EAS project and signed device build.');
   if(Platform.OS==='android')await Notifications.setNotificationChannelAsync('pkr-game-updates',{name:'PKR game updates',importance:Notifications.AndroidImportance.HIGH,vibrationPattern:[0,250,100,250,100,250],sound:'pkr_alert.wav'});
   let permission=await Notifications.getPermissionsAsync();
   if(!permission.granted)permission=await Notifications.requestPermissionsAsync();
   if(!permission.granted)throw Error('Notifications were not allowed. Open your phone settings to enable them.');
   const token=(await Notifications.getExpoPushTokenAsync({projectId:PROJECT_ID})).data;
   requireScope(key);if(!token)throw Error('Native device registration did not return a token.');
   const r=await registerNative(room.id,token,Platform.OS==='ios'?'ios':'android');
   if(!r.registered)throw Error('The server did not confirm native notification registration.');
   await SecureStore.setItemAsync(nativeOptInKey(room.id,me.id),'on');await SecureStore.setItemAsync(nativeDeviceKey,token);
   requireScope(key);setPushToken(token);await loadRoom(key,true);setMessage('Native notifications registered. Run a delivery test on this device.');
  });
 }
 async function disableAlerts(){
  if(!room||!me)return;const key=scope;
  await action(async()=>{const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);requireScope(key);
   if(token){const r=await unregisterNative(room.id,token);if(!r.ok)throw Error('Opt-out could not be confirmed.')}
   await SecureStore.setItemAsync(nativeOptInKey(room.id,me.id),'off');requireScope(key);await loadRoom(key,true);setMessage('Notifications disabled for this room.');
  });
 }
 async function testAlert(){
  if(!room||!me)return;const key=scope;
  await action(async()=>{const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);requireScope(key);if(!token)throw Error('Enable notifications first.');
   const result=await testNative(room.id,token);requireScope(key);setMessage(result.accepted?'The push service accepted your test. Check actual delivery and sound on the phone.':'The push service did not accept the test.');
  });
 }
 async function signOut(){
  if(actionLock.current||signingOut.current)return;
  signingOut.current=true;accountRequest.current++;roomRequest.current++;setMembership(null);setMembershipVerified(false);setMembershipChecking(false);setBusy(true);
  let warning=false;
  try{
   const token=pushToken||await SecureStore.getItemAsync(nativeDeviceKey);
   if(token&&me)for(const r of rooms){
    try{const opted=await SecureStore.getItemAsync(nativeOptInKey(r.id,me.id));if(opted==='on'){await unregisterNative(r.id,token);await SecureStore.deleteItemAsync(nativeOptInKey(r.id,me.id));}}catch{warning=true;}
   }
   await clearOffline().catch(()=>{warning=true});
   if(!await clearSession())warning=true;
   await SecureStore.deleteItemAsync(nativeDeviceKey).catch(()=>{});
   scopeRef.current='';setAccount(null);setSelected('');setSnapshot(emptySnapshot);setDraft(emptyDraft);setScreen('home');setPushToken('');
   setInviteName('');setInvitePhone('');setTransfer('');
   setMessage(warning?'Signed out on this device. Server notification or device-session revocation could not be fully confirmed; disable PKR notifications in device settings if needed.':'Signed out.');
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
  setRefreshing(true);setRefreshKey(k=>k+1);void Promise.all([loadAccount(),scope?loadRoom(scope,true):Promise.resolve()]).finally(()=>setRefreshing(false));
 }
 function selectRoom(id:string){if(actionLock.current||id===selected)return;roomRequest.current++;setSelected(id);setScreen('home');setGameView('sessions');setSnapshot(emptySnapshot);setDraft(emptyDraft);setRoomError('');setMessage('');setInviteName('');setInvitePhone('');setLoading(true)}
 return <SafeAreaView style={s.page}>
  <StatusBar barStyle={palette.chromeInk==='#1B2A27'?'dark-content':'light-content'}/>
  <View style={s.header}><Wordmark width={116}/><View style={s.headerActions}><Text style={s.headerLabel}>{nativeEnvironment==='staging'?'STAGING · TEST ONLY':'PRIVATE CLUB'}</Text>{!!account&&<Pressable accessibilityRole="button" accessibilityLabel="Account and notification settings" accessibilityState={{selected:screen==='account',disabled:busy}} disabled={busy} onPress={()=>{setScreen('account');setMessage('')}} style={[s.headerAccount,screen==='account'&&s.headerAccountSelected]}><Text style={s.headerAccountText}>Account</Text></Pressable>}</View></View>
  <AppearanceControl/>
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
    <Panel title="New member?"><Body>Ask your host for a private WhatsApp invitation. You can join in your browser without installing the native app.</Body></Panel>
    {!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}
   </ScrollView>:
   <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl tintColor={palette.accentOnSurface} refreshing={refreshing} onRefresh={refresh}/>}>
    {screen==='home'?<Hero kicker={room?.name||'YOUR PRIVATE CLUB'} title={'Hello, '+(me?.name.split(' ')[0]||'player')} role={room?.role==='host'?'HOST':room?.role==='cohost'?'CO-HOST':'MEMBER'}/>:<Text style={s.headline}>{screen==='games'?'Games':screen==='players'?'Players':screen==='results'?'Your results':screen==='payments'?'Payment records':'Account & settings'}</Text>}
    {rooms.length>1&&<ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.roomTabs} contentContainerStyle={s.wrap}>{rooms.map(r=><Choice key={r.id} text={r.name} selected={r.id===selected} disabled={busy} onPress={()=>selectRoom(r.id)}/>)}</ScrollView>}
    {!room||!me?<Panel title="No approved clubs"><Body>Ask your host to send a personal invitation and join in your browser. Pull to refresh after approval.</Body></Panel>:<>
     {screen==='home'&&<>
      <Panel title={game?game.status==='active'?'Game in progress':'Next poker night':loading?'Loading your games':'No upcoming game'} kicker="NEXT SESSION">
       {loading&&<ActivityIndicator color={palette.accentOnSurface}/>}
       {!!roomError&&<Text accessibilityRole="alert" style={s.message}>{roomError}</Text>}
       {game?<><GamePass date={savedDate(game.scheduled_at)} venue={game.location||'Venue not recorded'} seats={game.seats} status={game.status} confirmed={board?.guests.filter(g=>g.status==='yes').length}/>
        <Action label={game.status==='active'?'Open live game':canManage?'Manage game':'Open game and RSVP'} disabled={busy} onPress={()=>goGames(game.status==='active'||canManage?'sessions':'rsvps')}/>
       </>:!loading&&!roomError&&<><Body>{canManage?'Schedule your next poker night in Games.':'Your host has not scheduled the next session yet.'}</Body><Action label={canManage?'Schedule a game':'View game calendar'} disabled={busy} onPress={()=>goGames(canManage?'sessions':'calendar')}/></>}
      </Panel>
      <Panel title="Needs your attention" kicker="YOUR CLUB">
       {!!currentSnapshot.rsvpError?<Body>RSVP status could not be verified.</Body>:board&&<Action label={savedRsvp?'Review your RSVP':'Respond to your invitation'} secondary disabled={busy} onPress={()=>goGames('rsvps')}/>}
       {isHost&&((roomError||currentSnapshot.requestError)?<Body>Player approvals could not be verified.</Body>:<Action label={loading?'Check player approvals':currentSnapshot.requests.length+' pending player approval(s)'} secondary disabled={busy} onPress={()=>setScreen('players')}/>)}
       <Action label="Review payment records" secondary disabled={busy} onPress={()=>setScreen('payments')}/>
       <Action label="Open notification centre" secondary disabled={busy} onPress={()=>setScreen('account')}/>
      </Panel>
      <Panel title="Your PKR workspace" kicker="QUICK ACCESS">
       <Action label="Games and calendar" secondary disabled={busy} onPress={()=>goGames('calendar')}/>
       <Action label="RSVPs and sharing" secondary disabled={busy} onPress={()=>goGames('rsvps')}/>
       <Action label={isHost?'Players and invitations':'Player directory'} secondary disabled={busy} onPress={()=>setScreen('players')}/>
      </Panel>
      <Panel title="Latest saved results" kicker="HISTORY">
       {loading?<ActivityIndicator color={palette.accentOnSurface}/>:roomError?<Body>Saved results could not be verified.</Body>:settled.length?settled.slice(0,3).map(g=><Row key={g.id} label={savedDate(g.scheduled_at)} value={g.historical_import?'Imported':'Settled'}/>):<Body>No saved results yet.</Body>}
       <Action label="View results and performance" secondary onPress={()=>setScreen('results')}/>
       <Action label="My payment records" secondary onPress={()=>setScreen('payments')}/>
      </Panel>
     </>}
     {screen==='games'&&<>
      <View accessibilityLabel="Games sections" style={s.wrap}>
       <Choice text="Sessions" selected={gameView==='sessions'} disabled={busy} onPress={()=>setGameView('sessions')}/>
       <Choice text="RSVPs & Sharing" selected={gameView==='rsvps'} disabled={busy} onPress={()=>setGameView('rsvps')}/>
       <Choice text="Calendar" selected={gameView==='calendar'} disabled={busy} onPress={()=>setGameView('calendar')}/>
      </View>
      {/* Keep the host session mounted during intra-Games navigation so drafts
          and live/offline controls are not reset by an RSVP/calendar tap. */}
      <View style={gameView==='sessions'?s.sectionBody:s.hiddenSection}>
       {!!roomError&&<Text accessibilityRole="alert" style={s.message}>{roomError}</Text>}
       {canManage?<><HostWorkspace key={'host:'+scope} room={room} memberId={me.id} refreshKey={refreshKey} onChanged={()=>setRefreshKey(k=>k+1)}/><Panel title="Advanced host settings"><Body>Use the existing browser console for advanced settings and settlement reviews.</Body><Action label="Open PKR host console ↗" secondary onPress={()=>void openWebWorkspace(room.id)}/></Panel></>:<>
        <Panel title={game?game.status==='active'?'Game in progress':'Next poker night':'No upcoming game'} kicker="SESSIONS">
         {loading?<ActivityIndicator color={palette.accentOnSurface}/>:game?<><GamePass date={savedDate(game.scheduled_at)} venue={game.location||'Venue not recorded'} seats={game.seats} status={game.status} confirmed={board?.guests.filter(g=>g.status==='yes').length}/>{game.status!=='active'&&<Action label="Manage your RSVP" disabled={busy} onPress={()=>setGameView('rsvps')}/>}</>:!roomError&&<Body>Your host has not scheduled the next session yet.</Body>}
        </Panel>
        {game?.status==='active'&&<><LiveWorkspace key={scope+':'+game.id} roomId={room.id} gameId={game.id} memberId={me.id} refreshKey={refreshKey}/><GamePlanningWorkspace key={'live-planning:'+scope+':'+game.id} gameId={game.id} status={game.status} memberId={me.id} manager={false} refreshKey={refreshKey}/></>}
       </>}
      </View>
      {gameView==='rsvps'&&<>
       {!board&&!currentSnapshot.rsvpError&&<Panel title="RSVPs & Sharing"><Body>{loading?'Checking the next session…':roomError?'Game records are unavailable.':game?.status==='active'?'The current session is already in progress.':'No RSVP board is available for the next session.'}</Body><Action label="Return to sessions" secondary onPress={()=>setGameView('sessions')}/></Panel>}
      {!!currentSnapshot.rsvpError&&<Panel title="RSVP unavailable"><Body>{currentSnapshot.rsvpError}</Body><Action label="Retry" secondary onPress={()=>void loadRoom(scope)}/></Panel>}
      {!!board&&!!game&&<Panel title="Your RSVP" kicker="ARRIVAL AND SEAT">
       <Body>{board.guests.filter(g=>g.status==='yes').length} players coming</Body>
       {savedRsvp&&<Text style={s.message}>Saved: {savedRsvp.status==='no'?'Not coming':choices.find(c=>c.value===savedRsvp.arrival_option)?.label||savedRsvp.arrival_option}{savedRsvp.seat_number?' · Seat '+savedRsvp.seat_number:''}</Text>}
       {savedRsvp&&!currentSnapshot.hasRsvpKey?<Body>An RSVP under your name exists elsewhere. Edit it in the original browser or ask your host.</Body>:<>
        <View style={s.wrap}>{choices.map(c=><Choice key={c.value} text={c.label} selected={choice===c.value} disabled={busy} onPress={()=>setDraftChoice(c.value,c.status==='yes'?seat:null)}/>)}</View>
        {choiceStatus==='yes'&&<><Body>Choose an available seat (optional).</Body><View style={s.wrap}><Choice text="Any" selected={seat===null} disabled={busy} onPress={()=>setDraftChoice(choice,null)}/>{Array.from({length:board.game.seats},(_,i)=>i+1).filter(n=>!occupied.has(n)||n===savedRsvp?.seat_number).map(n=><Choice key={n} text={'Seat '+n} selected={seat===n} disabled={busy} onPress={()=>setDraftChoice(choice,n)}/>)}</View></>}
        <Action label={busy?'Saving…':'Save RSVP'} disabled={busy||!choice||!choiceStatus} onPress={()=>void saveResponse()}/>
       </>}
      </Panel>}
      {!!board&&<Panel title="Who’s coming">{canManage&&<Action label="Preview WhatsApp RSVP update" secondary disabled={busy} onPress={()=>void shareAttendance()}/>}{board.guests.length?board.guests.map(g=><Row key={g.id} label={g.display_name} value={(g.status==='no'?'Not coming':choices.find(c=>c.value===g.arrival_option)?.label||g.arrival_option)+(g.seat_number?' · Seat '+g.seat_number:'')}/>):<Body>No responses yet.</Body>}</Panel>}
       {!!game&&['scheduled','lobby'].includes(game.status)&&!canManage&&<GamePlanningWorkspace key={'planning:'+scope+':'+game.id} gameId={game.id} status={game.status} memberId={me.id} manager={false} refreshKey={refreshKey}/>}
      </>}
      {gameView==='calendar'&&<>
       <Panel title="Upcoming games" kicker="CALENDAR">
        {loading?<ActivityIndicator color={palette.accentOnSurface}/>:roomError?<Body>{roomError}</Body>:currentSnapshot.games.some(g=>['scheduled','lobby','active'].includes(g.status))?[...currentSnapshot.games].filter(g=>['scheduled','lobby','active'].includes(g.status)).sort(gameOrder).map(g=><Row key={g.id} label={savedDate(g.scheduled_at)} value={g.status+' · '+(g.location||'Venue not recorded')}/>):<Body>No upcoming games are recorded.</Body>}
        {canManage&&<Action label="Manage scheduled games" disabled={busy} onPress={()=>setGameView('sessions')}/>}
       </Panel>
       <ClubPlanningWorkspace key={'planning:'+scope} room={room} refreshKey={refreshKey} section="games"/>
      </>}
     </>}
     {screen==='results'&&<><ResultsWorkspace key={'results:'+scope} roomId={room.id} memberId={me.id} refreshKey={refreshKey}/><ClubWorkspace viewer={me.id} key={'standings:'+scope} room={room} refreshKey={refreshKey} section="standings"/><ClubPlanningWorkspace key={'seasons:'+scope} room={room} refreshKey={refreshKey} section="results"/></>}
     {screen==='payments'&&<PaymentsWorkspace key={'payments:'+scope} roomId={room.id} memberId={me.id} refreshKey={refreshKey}/>}
     {screen==='players'&&<>
      {isHost&&<>
       <Panel title="Player approvals" kicker="HOST ACTIONS">
        {(roomError||currentSnapshot.requestError)?<Text accessibilityRole="alert" style={s.message}>{roomError||currentSnapshot.requestError}</Text>:currentSnapshot.requests.length?currentSnapshot.requests.map(r=><View key={r.id} style={s.request}><Text style={s.rowName}>{r.name}</Text><Body>Expected: {r.expected_member}</Body><Body>Phone: {r.phone}</Body><View style={s.wrap}><Action label="Approve" disabled={busy} onPress={()=>Alert.alert('Approve this member?',r.name,[{text:'Cancel',style:'cancel'},{text:'Approve',onPress:()=>void decide(r,true)}])}/><Action label="Decline" secondary disabled={busy} onPress={()=>Alert.alert('Decline this request?',r.name,[{text:'Cancel',style:'cancel'},{text:'Decline',style:'destructive',onPress:()=>void decide(r,false)}])}/></View></View>):<Body>{loading?'Checking requests…':'No requests pending.'}</Body>}
       </Panel>
       <Panel title="Invite a player"><Body>Create a personal, one-use link. Choose WhatsApp in the share sheet; nothing sends automatically.</Body><TextInput style={s.field} value={inviteName} onChangeText={setInviteName} placeholder="Player name" placeholderTextColor={palette.muted} accessibilityLabel="Player name"/><TextInput style={s.field} value={invitePhone} onChangeText={setInvitePhone} placeholder="Mobile number" placeholderTextColor={palette.muted} accessibilityLabel="Player mobile" keyboardType="phone-pad"/><Action label="Create WhatsApp invitation" disabled={busy||inviteName.trim().length<2||invitePhone.trim().length<8} onPress={()=>void invite()}/></Panel>
      </>}
      {canManage&&<Action label="Game management and member requests" secondary disabled={busy} onPress={()=>goGames('sessions')}/>}
      <Panel title="Club access" kicker="INVITATIONS"><Body>Share this link only with already approved members. A new player needs a personal invitation from the host.</Body><Action label="Share approved-member link" secondary disabled={busy} onPress={()=>void shareRoom()}/></Panel>
      <ClubWorkspace viewer={me.id} key={'club:'+scope} room={room} refreshKey={refreshKey} section="players"/>
     </>}
     {screen==='account'&&<>
      <NotificationWorkspace key={'alerts:'+scope} roomId={room.id} refreshKey={refreshKey} onOpen={category=>{if(category==='payment')setScreen('payments');else if(category==='results')setScreen('results');else if(category==='host')setScreen('players');else goGames(category==='rsvp'?'rsvps':'sessions')}}/>
      <Panel title="Native game-night alerts">
      <Body>Alerts are enabled separately for each room. Device sound, Focus and notification permissions are controlled by iOS or Android.</Body>
      <Text style={s.message}>{room.name} · {currentSnapshot.alertsOn?'Alerts selected':'Alerts off'}</Text>
      {currentSnapshot.alertsOn?<><Action label="Send a test notification" disabled={busy} onPress={()=>void testAlert()}/><Action label="Turn alerts off" secondary disabled={busy} onPress={()=>void disableAlerts()}/></>:<Action label="Enable native alerts" disabled={busy} onPress={()=>void enableAlerts()}/>}
      <Body>A push-service acceptance is not confirmation of device delivery. A signed device build and actual delivery testing are required.</Body>
     </Panel></>}
    </>}
    {!!message&&<Text accessibilityRole="alert" style={s.message}>{message}</Text>}
    {me&&(screen==='account'||!room)&&<><Panel title="Account settings"><Body>Use the Google account linked to your original PKR profile. Only phone-only approved members need to link Google once.</Body><Action label="Link Google to existing membership" secondary disabled={busy} onPress={linkGoogle}/></Panel><MembershipWorkspace key={'membership:'+me.id} accountId={me.id} snapshot={membership} verified={membershipVerified} checking={membershipChecking} onRefresh={()=>void loadAccount()}/><PrivacyWorkspace key={me.id}/></>}
    {(screen==='account'||!room)&&<><Action label="Refresh my rooms" secondary disabled={busy} onPress={()=>void loadAccount()}/>
    <Pressable accessibilityRole="button" disabled={busy} onPress={()=>Alert.alert('Sign out of PKR?','You can sign in again with Google or recover your original membership.',[{text:'Cancel',style:'cancel'},{text:'Sign out',style:'destructive',onPress:()=>void signOut()}])}><Text style={s.signOut}>Sign out</Text></Pressable></>}
    <Text style={s.footer}>PKR · Private club management</Text>
   </ScrollView>}
  {!!account&&rooms.length>0&&<View style={s.bottomNav}>
   {tabs.map(t=><Pressable key={t.id} accessibilityRole="tab" accessibilityState={{selected:screen===t.id,disabled:busy}} disabled={busy} accessibilityLabel={t.label} onPress={()=>{if(t.id==='games'&&screen!=='games')goGames();else {setScreen(t.id);setMessage('')}}} style={[s.navItem,screen===t.id?s.navSelected:null]}><Text accessible={false} style={[s.navGlyph,screen===t.id?s.navTextSelected:null]}>{t.glyph}</Text><Text style={[s.navLabel,screen===t.id?s.navTextSelected:null]}>{t.label}{t.id==='players'&&isHost&&!roomError&&!currentSnapshot.requestError&&currentSnapshot.requests.length?' · '+currentSnapshot.requests.length:''}</Text></Pressable>)}
  </View>}
 </SafeAreaView>;
}
const styles=(palette:Palette)=>StyleSheet.create({
 page:{flex:1,backgroundColor:palette.chrome,paddingTop:Platform.OS==='android'?StatusBar.currentHeight||0:0},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,borderBottomWidth:1,borderBottomColor:palette.line,backgroundColor:palette.chrome,paddingVertical:13,paddingHorizontal:18},
 brand:{fontSize:27,fontWeight:'900',color:'#FFFFFF',letterSpacing:1},spade:{color:palette.accentOnSurface},
 headerLabel:{color:palette.chromeMuted,fontSize:10,fontWeight:'800',letterSpacing:.6,flexShrink:1,textAlign:'right'},
 headerActions:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:8},
 headerAccount:{minHeight:44,minWidth:64,justifyContent:'center',alignItems:'center',borderWidth:1,borderColor:palette.line,borderRadius:10,paddingHorizontal:8},
 headerAccountSelected:{borderColor:palette.accent},headerAccountText:{color:palette.chromeInk,fontSize:12,fontWeight:'800'},
 sectionBody:{gap:14},hiddenSection:{display:'none'},
 body:{paddingHorizontal:16,paddingTop:22,paddingBottom:28,gap:14,backgroundColor:palette.bg,flexGrow:1},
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
 navSelected:{backgroundColor:palette.selected},
 navGlyph:{fontSize:20,fontWeight:'800',color:palette.chromeMuted},navLabel:{fontSize:11,fontWeight:'700',color:palette.chromeMuted,textAlign:'center'},
 navTextSelected:{color:palette.selectedInk}
});
