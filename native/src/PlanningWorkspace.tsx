import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,StyleSheet,Text,TextInput,View} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {savedDate} from './records';
import * as api from './api';
import {pollInput,requestNote,requestKinds,requestLabel,seasonInput,verifyPolls,verifyWaitlist,verifyRequests,verifySeasons,verifySeasonResult,type RequestKind,type RequestStatus,type Season} from './planning-records';

const message=(e:unknown)=>e instanceof Error?e.message:'PKR could not verify this request.';
const Small=({children}:React.PropsWithChildren)=>{const {s,palette}=useThemeStyles(styles);return <Text style={s.body}>{children}</Text>};
function Field({label,value,set,placeholder,disabled,multiline=false}:{label:string;value:string;set:(v:string)=>void;placeholder?:string;disabled:boolean;multiline?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <View style={{gap:5}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} placeholder={placeholder} placeholderTextColor={palette.muted} autoCorrect={false} editable={!disabled} multiline={multiline} style={[s.field,multiline?{minHeight:100,textAlignVertical:'top'}:null]}/></View>
}
function ask(title:string,body:string,work:()=>void){Alert.alert(title,body,[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:work}])}
function useResource<T>(load:()=>Promise<T>,refreshKey:number){
 const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(true);
 const alive=useRef(false),seq=useRef(0),lock=useRef(false);
 const refresh=useCallback(async()=>{
  if(lock.current)return;
  const request=++seq.current;lock.current=true;setBusy(true);setError('');setNotice('');
  try{const value=await load();if(alive.current&&request===seq.current)setData(value)}
  catch(e){if(alive.current&&request===seq.current){setData(null);setError(message(e))}}
  finally{lock.current=false;if(alive.current&&request===seq.current)setBusy(false)}
 },[load]);
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false}},[refresh,refreshKey]);
 async function change(work:()=>Promise<{ok:boolean;note?:string}>,after?:()=>void){
  if(lock.current||data===null||error)return;
  const request=++seq.current;lock.current=true;setBusy(true);setError('');setNotice('');
  let acknowledged=false;
  try{
   const result=await work();if(result.ok!==true)throw Error('The change was not confirmed.');
   acknowledged=true;if(alive.current&&request===seq.current)after?.();
   const saved=await load();
   if(alive.current&&request===seq.current){setData(saved);setNotice(result.note||'Saved record refreshed.')}
  }catch(e){if(alive.current&&request===seq.current){setData(null);setError((acknowledged?'The server acknowledged the change, but refreshing failed. ':'')+message(e)+' Refresh before retrying.')}}finally{lock.current=false;if(alive.current&&request===seq.current)setBusy(false)}
 }
 return {data,error,notice,busy,refresh,change}
}
function Status({busy,error,notice,refresh}:{busy:boolean;error:string;notice:string;refresh:()=>Promise<void>}){
 const {s,palette}=useThemeStyles(styles);

 return <>{busy&&<ActivityIndicator color={palette.accentOnSurface}/>} {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}{!!notice&&<Small>{notice}</Small>}<Action label="Refresh saved records" secondary disabled={busy} onPress={()=>void refresh()}/></>
}
export function ClubPlanningWorkspace({room,refreshKey,section='all'}:{room:api.Room;refreshKey:number;section?:'games'|'results'|'all'}){
 const manager=room.role==='host'||room.role==='cohost';
 return <>{section!=='results'&&<DatePolls roomId={room.id} manager={manager} refreshKey={refreshKey}/>}{section!=='games'&&<LeagueSeasons roomId={room.id} manager={manager} refreshKey={refreshKey}/>}</>
}
function DatePolls({roomId,manager,refreshKey}:{roomId:string;manager:boolean;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const load=useCallback(async()=>verifyPolls(await api.getDatePolls(roomId),roomId),[roomId]);
 const r=useResource(load,refreshKey);
 const [title,setTitle]=useState(''),[dates,setDates]=useState(''),[deadline,setDeadline]=useState(''),[formError,setFormError]=useState('');
 function create(){
  if(r.busy||!manager||!r.data||r.data.some(p=>p.status==='open'))return;
  try{
   const body=pollInput(title,dates,deadline);
   setFormError('');
   ask('Create date poll?',body.options.map(savedDate).join('\n')+'\nCloses '+savedDate(body.closes_at),()=>void r.change(()=>api.createDatePoll(roomId,body),()=>{setTitle('');setDates('');setDeadline('')}));
  }catch(e){setFormError(message(e))}
 }
 return <Panel title="Date polls" kicker="CLUB PLANNING">
  <Small>Members vote on proposed dates. Closing a poll does not schedule a game or change attendance.</Small>
  <Status {...r}/>
  {r.data?.length===0&&<Small>No saved date polls.</Small>}
  {r.data?.map(p=><View key={p.id} style={s.record}>
   <Text style={s.title}>{p.title}</Text>
   <Small>{p.status==='closed'?'Closed':p.closes_at<=Date.now()/1000?'Voting ended':'Open'} · closes {savedDate(p.closes_at)}</Small>
   {p.options.map((d,i)=><View key={d} style={{gap:6}}>
    <Text style={s.label}>{savedDate(d)} · {p.counts[i]} vote(s){p.my_vote===i?' · Your vote':''}{p.selected_index===i?' · Selected date':''}</Text>
    {p.status==='open'&&p.closes_at>Date.now()/1000&&<Action label={p.my_vote===i?'Your selected date':'Vote for this date'} secondary disabled={r.busy||p.my_vote===i} onPress={()=>void r.change(()=>api.voteDatePoll(roomId,p.id,i))}/>}
    {manager&&p.status==='open'&&<Action label="Close and select this date" secondary disabled={r.busy} onPress={()=>ask('Close date poll?',savedDate(d)+' will be selected; scheduling remains separate.',()=>void r.change(()=>api.closeDatePoll(roomId,p.id,i)))}/>}
   </View>)}
   {manager&&p.status==='open'&&<Action label="Close without selecting a date" secondary disabled={r.busy} onPress={()=>ask('Close this poll?','No game will be created.',()=>void r.change(()=>api.closeDatePoll(roomId,p.id,null)))}/>}
  </View>)}
  {manager&&r.data&&!r.data.some(p=>p.status==='open')&&<>
   <Field label="Poll title" value={title} set={setTitle} disabled={r.busy}/>
   <Field label="Two to five proposed dates, one per line (Brisbane time)" value={dates} set={setDates} placeholder="YYYY-MM-DD HH:mm" multiline disabled={r.busy}/>
   <Field label="Voting deadline (Brisbane time)" value={deadline} set={setDeadline} placeholder="YYYY-MM-DD HH:mm" disabled={r.busy}/>
   {!!formError&&<Text accessibilityRole="alert" style={s.error}>{formError}</Text>}
   <Action label="Review date poll" disabled={r.busy} onPress={create}/>
  </>}
 </Panel>
}
export function GamePlanningWorkspace({gameId,status,memberId,manager,refreshKey}:{gameId:string;status:string;memberId:string;manager:boolean;refreshKey:number}){
 if(status==='scheduled'||status==='lobby')return <Waitlist gameId={gameId} manager={manager} refreshKey={refreshKey}/>;
 if(status==='active')return <MemberRequests gameId={gameId} memberId={memberId} manager={manager} refreshKey={refreshKey}/>;
 return null
}
function Waitlist({gameId,manager,refreshKey}:{gameId:string;manager:boolean;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const load=useCallback(async()=>verifyWaitlist(await api.getWaitlist(gameId),gameId,manager),[gameId,manager]);
 const r=useResource(load,refreshKey),w=r.data;
 const waiting=w?.my_status==='waiting'||w?.my_status==='offered';
 return <Panel title="Waiting list" kicker="ATTENDANCE">
  <Status {...r}/>
  {w&&<>
   <Text style={s.title}>{w.available} available · {w.waiting} waiting</Text>
   <Small>Your status: {w.my_status||'Not on waiting list'}.</Small>
   {w.my_status==='offered'&&w.my_offer_expires_at&&<Small>Place offered until {savedDate(w.my_offer_expires_at)}. Confirm through RSVP; this is not a reserved seat.</Small>}
   {w.open&&w.available===0&&!waiting&&w.my_status!=='claimed'&&<Action label="Join waiting list" disabled={r.busy} onPress={()=>ask('Join waiting list?','An available-place notification does not reserve a seat.',()=>void r.change(()=>api.joinWaitlist(gameId)))}/>}
   {waiting&&<Action label="Leave waiting list" secondary disabled={r.busy} onPress={()=>void r.change(()=>api.leaveWaitlist(gameId))}/>}
   {w.available>0&&<Small>Use the existing RSVP panel to confirm an available seat.</Small>}
   {manager&&w.queue!==undefined&&<>
    {w.queue.map(q=><View style={s.record} key={q.user_id}><Text style={s.title}>{q.display_name}</Text><Small>{q.status}{q.expires_at?' · '+savedDate(q.expires_at):''}</Small></View>)}
    <Action label="Offer next waiting member a place" disabled={r.busy||!w.open||w.available===0||w.waiting===0} onPress={()=>ask('Offer next place?','The server checks availability. The offer does not reserve a seat.',()=>void r.change(()=>api.offerWaitlist(gameId)))}/>
   </>}
  </>}
 </Panel>
}
function MemberRequests({gameId,memberId,manager,refreshKey}:{gameId:string;memberId:string;manager:boolean;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const load=useCallback(async()=>verifyRequests(await api.getMemberRequests(gameId),gameId,memberId,manager),[gameId,memberId,manager]);
 const r=useResource(load,refreshKey),[kind,setKind]=useState<RequestKind>('buyin'),[note,setNote]=useState(''),[error,setError]=useState('');
 const pending=r.data?.requests.some(q=>q.user_id===memberId&&q.kind===kind&&q.status==='pending');
 function submit(){if(r.busy||!r.data||r.data.game_status!=='active'||pending)return;try{const body=requestNote(note);setError('');ask('Send record request?',requestLabel[kind]+'. This is a message to your host, not a payment or a ledger update.',()=>void r.change(()=>api.sendMemberRequest(gameId,kind,body),()=>setNote('')))}catch(e){setError(message(e))}}
 return <Panel title="Member requests" kicker="LIVE GAME">
  <Small>Requests tell the host what record needs attention. Approval never changes balances or transfers money.</Small>
  <Status {...r}/>
  {r.data?.game_status==='active'&&<>
   <View style={s.wrap}>{requestKinds.map(k=><Action key={k} label={(k===kind?'✓ ':'')+requestLabel[k]} secondary={k!==kind} disabled={r.busy} onPress={()=>setKind(k)}/>)}</View>
   <Field label="Optional note (up to 180 characters)" value={note} set={setNote} disabled={r.busy}/>
   {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
   <Action label={pending?'Request already pending':'Review and send request'} disabled={r.busy||!!pending} onPress={submit}/>
  </>}
  {r.data?.requests.length===0&&<Small>No saved requests.</Small>}
  {r.data?.requests.map(q=><View style={s.record} key={q.id}>
   <Text style={s.title}>{q.member_name} · {requestLabel[q.kind]}</Text><Small>{q.status} · {savedDate(q.created_at)}</Small>{q.note&&<Small>{q.note}</Small>}
   {r.data?.can_manage&&(q.status==='pending'||q.status==='approved')&&<View style={s.wrap}>{(q.status==='pending'?['approved','declined'] as const:['resolved'] as const).map(status=><Action key={status} label={status==='approved'?'Approve request':status==='declined'?'Decline request':'Mark resolved'} secondary disabled={r.busy} onPress={()=>ask('Update request?',q.member_name+' · '+status+'. This is a request status only.',()=>void r.change(()=>api.decideMemberRequest(gameId,q.id,status as Exclude<RequestStatus,'pending'>)))}/>)}</View>}
  </View>)}
 </Panel>
}
function LeagueSeasons({roomId,manager,refreshKey}:{roomId:string;manager:boolean;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const load=useCallback(async()=>verifySeasons(await api.getSeasons(roomId),roomId),[roomId]);
 const r=useResource(load,refreshKey);
 const [selected,setSelected]=useState(''),[title,setTitle]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[points,setPoints]=useState('10, 7, 5, 1'),[error,setError]=useState('');
 function create(){if(r.busy||!manager||!r.data)return;try{
  const body=seasonInput(title,start,end,points);setError('');
  ask('Create season?',body.name+' · '+savedDate(body.starts_at)+' to '+savedDate(body.ends_at)+' (end exclusive).',()=>void r.change(()=>api.createSeason(roomId,body),()=>{setTitle('');setStart('');setEnd('')}));
 }catch(e){setError(message(e))}}
 const season=r.data?.find(q=>q.id===selected);
 return <Panel title="League seasons" kicker="SAVED STANDINGS">
  <Status {...r}/>
  {r.data?.length===0&&<Small>No saved seasons.</Small>}
  {r.data?.map(q=><Action key={q.id} label={(q.id===selected?'✓ ':'')+q.name} secondary={q.id!==selected} disabled={r.busy} onPress={()=>setSelected(q.id)}/>)}
  {season&&<SeasonStandings key={season.id} roomId={roomId} season={season} refreshKey={refreshKey}/>}
  {manager&&r.data&&<>
   <Field label="New season name" value={title} set={setTitle} disabled={r.busy}/>
   <Field label="Start (Brisbane time)" value={start} set={setStart} placeholder="YYYY-MM-DD HH:mm" disabled={r.busy}/>
   <Field label="End (exclusive, Brisbane time)" value={end} set={setEnd} placeholder="YYYY-MM-DD HH:mm" disabled={r.busy}/>
   <Field label="Points: first, second, third, other" value={points} set={setPoints} disabled={r.busy}/>
   {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
   <Action label="Review new season" disabled={r.busy} onPress={create}/>
  </>}
 </Panel>
}
function SeasonStandings({roomId,season,refreshKey}:{roomId:string;season:Season;refreshKey:number}){
 const {s,palette}=useThemeStyles(styles);

 const load=useCallback(async()=>verifySeasonResult(await api.getSeasonResult(roomId,season.id),roomId,season.id),[roomId,season.id]);
 const r=useResource(load,refreshKey);
 return <View style={s.record}><Text style={s.title}>{season.name}</Text><Small>{savedDate(season.starts_at)} – {savedDate(season.ends_at)}</Small>
  <Status {...r}/>
  {r.data&&<><Small>{r.data.settled_games} settled games. Points are derived from saved results.</Small>{r.data.standings.map((q,i)=><View style={s.record} key={q.user_id}><Text style={s.title}>{i+1}. {q.display_name}</Text><Small>{q.points} points · {q.games_played} games · {q.first_places} first places</Small>{q.identity_review_required&&<Small>Identity review required; not verified as a linked member.</Small>}</View>)}</>}
 </View>
}
const styles=(palette:Palette)=>StyleSheet.create({body:{fontSize:14,lineHeight:20,color:palette.muted},title:{fontSize:16,fontWeight:'800',color:palette.ink,flexShrink:1},label:{fontSize:13,fontWeight:'700',color:palette.ink},error:{color:palette.negative,backgroundColor:palette.soft,padding:10,borderRadius:8,fontSize:14,lineHeight:20},field:{minHeight:48,borderWidth:1,borderColor:palette.line,borderRadius:12,padding:12,backgroundColor:palette.bg,color:palette.ink,fontSize:15},record:{padding:12,borderWidth:1,borderColor:palette.line,borderRadius:12,gap:9},wrap:{flexDirection:'row',flexWrap:'wrap',gap:7}});
