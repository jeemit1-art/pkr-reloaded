import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import * as Crypto from 'expo-crypto';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {Panel,Action} from './NativeWorkspace';
import * as api from './api';
import {savedDate} from './records';
import {NativeSavedTournamentSetup} from './NativeSavedTournamentSetup';
import {verifyWaitlist,type Waitlist} from './planning-records';
import {validateSnapshot,signature,isPreGame,brisbaneInput,reviewSession,sessionPatch,matchesSession,rosterSignature,reviewSeat,verifySeatReadback,boardChoices,reviewChoices,validChoices,type Snapshot,type SessionEdit,type SeatEdit,type Choices,type Reply} from './native-pregame-records';
type Props={room:api.Room;memberId:string;games:api.Game[];initialGameId?:string;disabled:boolean;onChanged:()=>void;onSession:(id:string)=>void};
type Pending={kind:'session';edit:SessionEdit;label:string}|{kind:'seat';edit:SeatEdit;label:string}|{kind:'choices';edit:Choices;label:string}|{kind:'offer';edit:Waitlist;label:string};
const msg=(e:unknown)=>e instanceof Error?e.message:'Saved pre-game record could not be verified.';
function Note({children}:{children:React.ReactNode}){const {s}=useThemeStyles(styles);return <Text style={s.note}>{children}</Text>}
function Field({label,value,onChange,disabled=false,numeric=false,multiline=false}:{label:string;value:string;onChange:(v:string)=>void;disabled?:boolean;numeric?:boolean;multiline?:boolean}){const {s,palette}=useThemeStyles(styles);return <View style={s.fieldGroup}><Text style={s.note}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={numeric?'number-pad':'default'} autoCorrect={false} autoCapitalize="none" multiline={multiline} placeholderTextColor={palette.muted} style={[s.field,multiline&&{minHeight:80,textAlignVertical:'top'}]}/></View>}
function Choice({label,selected,onPress,disabled=false}:{label:string;selected:boolean;onPress:()=>void;disabled?:boolean}){const {s}=useThemeStyles(styles);return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress} style={[s.choice,selected&&s.selected,disabled&&s.disabled]}><Text style={[s.label,selected&&s.selectedLabel]}>{label}</Text></Pressable>}
export function NativePreGameDesk(p:Props){
 const {s,palette}=useThemeStyles(styles);
 const games=p.games.filter(g=>g.event_id===p.room.id&&isPreGame(g)&&!g.historical_import).sort((a,b)=>a.scheduled_at-b.scheduled_at);
 const [gameId,setGameId]=useState(games.some(g=>g.id===p.initialGameId)?p.initialGameId||'':games[0]?.id||'');
 const [data,setData]=useState<Snapshot|null>(null),[draft,setDraft]=useState<{when:string;venue:string;notes:string;seats:string}|null>(null),[choices,setChoices]=useState<Choices|null>(null),[person,setPerson]=useState(''),[seat,setSeat]=useState<number|null>(null),[queue,setQueue]=useState<Waitlist|null>(null),[pending,setPending]=useState<Pending|null>(null),[area,setArea]=useState<'session'|'seats'|'rsvp'|'waitlist'|'tournament'>('session'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const live=useRef(false),lock=useRef(false),selection=useRef(gameId);selection.current=gameId;
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const current=(id:string)=>live.current&&selection.current===id;
 async function read(id:string){
  const [g,b,r,me]=await Promise.all([api.getNativePreGame(id),api.getRsvp(id),api.getRoomDetail(p.room.id),api.getMe()]);
  return validateSnapshot(g,b,r,me,p.room.id,id,p.memberId);
 }
 function adopt(d:Snapshot){setData(d);setDraft({when:brisbaneInput(d.game.scheduled_at).replace('T',' '),venue:d.game.location||'',notes:d.game.notes||'',seats:String(d.game.seats)});setChoices(boardChoices(d.board));setPerson('');setSeat(null);setQueue(null);setPending(null)}
 function reset(){setData(null);setDraft(null);setChoices(null);setPending(null);setQueue(null);setPerson('');setSeat(null);setNotice('');setError('')}
 async function refresh(id=gameId){
  if(!id||lock.current)return;lock.current=true;setBusy(true);reset();
  try{const fresh=await read(id);if(current(id))adopt(fresh)}
  catch(e){if(current(id))setError(msg(e))}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 function choose(id:string){if(lock.current||p.disabled)return;reset();setArea('session');selection.current=id;setGameId(id)}
 const blocked=p.disabled||busy||!!pending;
 const usable=!!data&&data.game.id===gameId&&games.some(g=>g.id===gameId);
 function check(build:()=>Pending){if(!usable||blocked)return;setError('');setNotice('');try{setPending(build())}catch(e){setError(msg(e))}}
 async function apply(){
  if(!pending||!data||!usable||lock.current||p.disabled)return;
  const action=pending,before=data,id=gameId;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const fresh=await read(id);if(signature(fresh)!==signature(before))throw Error('Saved session, player or RSVP records changed. Refresh and review again.');
   if(!current(id))return;
   if(action.kind==='session'){
    const e=action.edit,patch=sessionPatch(fresh,e);if(!Object.keys(patch).length)throw Error('No session details changed.');
    reviewSession(fresh,brisbaneInput(e.scheduled_at),e.location,e.notes,String(e.seats));
    const ack=await api.editNativePreGame(id,patch),after=await read(id);
    if(!ack||!matchesSession(ack,fresh,e)||!matchesSession(after.game,fresh,e)||rosterSignature(after.game.players)!==rosterSignature(fresh.game.players))throw Error('Saved session change was not verified.');
    if(current(id)){adopt(after);setNotice('Session details saved and verified.');p.onChanged()}
   }else if(action.kind==='seat'){
    const e=action.edit,review=reviewSeat(fresh,e);
    const ack=e.remove?await api.removeSeat(id,e.userId,review.expected):await api.assignSeat(id,{user_id:e.userId,display_name:review.name,seat_number:e.seat,expected_seat_number:review.expected});
    if(!ack.ok)throw Error('Assignment acknowledgement was not verified.');
    const after=await read(id);verifySeatReadback(fresh,after,e);
    if(current(id)){adopt(after);setNotice(e.remove?'Unused assignment removed and verified.':'Player assignment saved and verified.');p.onChanged()}
   }else if(action.kind==='choices'){
    const e=reviewChoices(fresh.board,action.edit),ack=await api.saveNativePreGameChoices(id,e),after=await read(id);
    if(!ack.ok||JSON.stringify(validChoices(ack))!==JSON.stringify(e)||JSON.stringify(boardChoices(after.board))!==JSON.stringify(e))throw Error('Saved RSVP choices were not verified.');
    if(current(id)){adopt(after);setNotice('RSVP arrival times and replies saved and verified.');p.onChanged()}
   }else{
    const q=verifyWaitlist(await api.getWaitlist(id),id,true);
    if(JSON.stringify(q)!==JSON.stringify(action.edit)||!q.open||q.available===0||q.waiting===0||q.queue?.some(r=>r.status==='offered'))throw Error('Saved waitlist or available places changed.');
    if(!current(id))return;
    const ack=await api.offerWaitlist(id),after=verifyWaitlist(await api.getWaitlist(id),id,true);
    if(!ack.ok||typeof ack.offered!=='boolean'||ack.offered&&!after.queue?.some(r=>r.status==='offered'&&q.queue?.some(old=>old.user_id===r.user_id&&old.status==='waiting')))throw Error('Availability offer could not be verified.');
    if(current(id)){setQueue(after);setPending(null);setNotice(ack.offered?'Availability offer recorded. No seat is reserved.':'No eligible waiting player was offered a place.')}
   }
  }catch(e){if(current(id)){reset();setError(msg(e)+' Refresh saved records before retrying. The previous request may have been applied.')}}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function readQueue(){
  if(!data||!usable||blocked||lock.current)return;lock.current=true;setBusy(true);setQueue(null);setError('');setNotice('');
  try{const fresh=await read(gameId);if(signature(fresh)!==signature(data))throw Error('Session changed; refresh the saved records.');const q=verifyWaitlist(await api.getWaitlist(gameId),gameId,true);if(current(gameId))setQueue(q)}
  catch(e){if(current(gameId)){reset();setError(msg(e))}}finally{lock.current=false;if(live.current)setBusy(false)}
 }
 const existing=data?.game.players.find(r=>r.user_id===person);
 const candidates=data?[...data.members,...data.game.players.filter(r=>!data.members.some(m=>m.id===r.user_id)).map(r=>({id:r.user_id,name:r.display_name,role:'existing assignment'}))]:[];
 const reserved=(n:number)=>!!data&&(data.game.players.some(r=>r.user_id!==person&&r.seat_number===n)||data.board.guests.some(r=>r.status==='yes'&&r.seat_number===n));
 const changeReply=(value:string,change:Partial<Reply>)=>setChoices(d=>d&&({...d,responses:d.responses.map(r=>r.value===value?{...r,...change}:r)}));
 return <View testID="native-pre-game-desk" style={s.root}><Panel title="Pre-game management" kicker="SCHEDULED SESSIONS ONLY"><Note>Select a saved session. Start, passwords, cancellation and all live gameplay remain in the existing protected console.</Note>{games.length?games.map(g=><Choice key={g.id} label={savedDate(g.scheduled_at)+' · '+(g.location||p.room.name)} selected={gameId===g.id} disabled={p.disabled||busy||!!pending} onPress={()=>choose(g.id)}/>):<Note>No saved scheduled sessions.</Note>}<Action label="Load verified session" disabled={!gameId||p.disabled||busy||!!pending||!games.some(g=>g.id===gameId)} onPress={()=>void refresh()}/>{gameId&&<Action label="Open original session controls" secondary disabled={blocked} onPress={()=>p.onSession(gameId)}/>}</Panel>
 {busy&&!data&&<ActivityIndicator color={palette.accentOnSurface}/>}
 {usable&&data&&draft&&choices&&<><View style={s.wrap}>{(['session','seats','rsvp','waitlist',...(['tournament','rebuy','freezeout'].includes(data.game.format||'')?['tournament' as const]:[])] as const).map(v=><Choice key={v} label={{session:'Session',seats:'Seating',rsvp:'RSVP choices',waitlist:'Waitlist',tournament:'Tournament setup'}[v]} selected={area===v} disabled={blocked} onPress={()=>setArea(v)}/>)}</View>
 {area==='tournament'&&['tournament','rebuy','freezeout'].includes(data.game.format||'')&&<NativeSavedTournamentSetup key={data.game.id+':'+p.memberId+':'+data.game.seats} roomId={p.room.id} gameId={data.game.id} memberId={p.memberId} seats={data.game.seats} disabled={blocked} onPlayers={()=>setArea('seats')}/>}
 {area==='session'&&<Panel title="Session details"><Field label="Brisbane date and time (YYYY-MM-DD HH:MM)" value={draft.when} disabled={blocked} onChange={when=>setDraft(d=>d&&({...d,when}))}/><Field label="Venue" value={draft.venue} disabled={blocked} onChange={venue=>setDraft(d=>d&&({...d,venue}))}/><Field label="Notes" multiline value={draft.notes} disabled={blocked} onChange={notes=>setDraft(d=>d&&({...d,notes}))}/><Field label="Seats (2–15)" numeric value={draft.seats} disabled={blocked} onChange={seats=>setDraft(d=>d&&({...d,seats}))}/><Action label="Review session changes" disabled={blocked} onPress={()=>check(()=>{const edit=reviewSession(data,draft.when.trim().replace(' ','T'),draft.venue,draft.notes,draft.seats);if(!Object.keys(sessionPatch(data,edit)).length)throw Error('No session details changed.');return {kind:'session',edit,label:savedDate(edit.scheduled_at)+' · '+edit.location+' · '+edit.seats+' seats'}})}/></Panel>}
 {area==='seats'&&<Panel title="Saved pre-game seating"><Note>RSVP reservations and assigned physical seats are separate. No name-based identity linking or financial edits are allowed here.</Note><View style={s.wrap}>{Array.from({length:data.game.seats},(_,i)=>i+1).map(n=>{const a=data.game.players.find(r=>r.seat_number===n),g=data.board.guests.filter(r=>r.status==='yes'&&r.seat_number===n);return <View key={n} style={s.seat}><Text style={s.label}>Seat {n}</Text><Note>{a?.display_name||g.map(r=>r.display_name).join(', ')||'Available'}</Note><Note>{a?'Assigned':g.length?'RSVP reserved':'Unassigned'}</Note></View>})}</View><Text style={s.label}>Exact player account</Text>{candidates.map(m=><Choice key={m.id} label={m.name+' · '+m.id+' · '+m.role} selected={person===m.id} disabled={blocked} onPress={()=>{setPerson(m.id);setSeat(data.game.players.find(r=>r.user_id===m.id)?.seat_number??null)}}/>)}{!!person&&<><Text style={s.label}>Destination seat</Text><View style={s.wrap}><Choice label="Unassigned" selected={seat===null} disabled={blocked} onPress={()=>setSeat(null)}/>{Array.from({length:data.game.seats},(_,i)=>i+1).map(n=><Choice key={n} label={'Seat '+n+(reserved(n)?' · Reserved/occupied':'')} selected={seat===n} disabled={blocked||reserved(n)} onPress={()=>setSeat(n)}/>)}</View><Action label="Review seat assignment" disabled={blocked||!data.members.some(m=>m.id===person)} onPress={()=>check(()=>{const edit={userId:person,seat,remove:false},r=reviewSeat(data,edit);return {kind:'seat',edit,label:r.name+' · '+(seat===null?'Unassigned registration':'Seat '+seat)}})}/>{existing&&<Action label="Review unused assignment removal" secondary disabled={blocked} onPress={()=>check(()=>{const edit={userId:person,seat:existing.seat_number,remove:true},r=reviewSeat(data,edit);return {kind:'seat',edit,label:'Remove unused assignment: '+r.name}})}/>}</>}</Panel>}
 {area==='rsvp'&&<Panel title="Arrival times and responses"><Note>Already selected reply meanings must remain valid.</Note>{choices.options.map((t,i)=><View key={i} style={s.record}><Field label={'Arrival time '+(i+1)+' (HH:MM)'} value={t} disabled={blocked} onChange={v=>setChoices(d=>d&&({...d,options:d.options.map((x,j)=>i===j?v:x)}))}/><Action label={'Remove arrival '+(i+1)} secondary disabled={blocked||choices.options.length<=1} onPress={()=>setChoices(d=>d&&({...d,options:d.options.filter((_,j)=>i!==j)}))}/></View>)}<Action label="Add arrival time" secondary disabled={blocked||choices.options.length>=8} onPress={()=>setChoices(d=>d&&({...d,options:[...d.options,Array.from({length:24},(_,i)=>String(i).padStart(2,'0')+':00').find(t=>!d.options.includes(t))!]}))}/>{choices.responses.map(r=><View key={r.value} style={s.record}><Field label={'Reply label: '+r.value} value={r.label} disabled={blocked} onChange={label=>changeReply(r.value,{label})}/><View style={s.wrap}>{(['yes','maybe','no'] as const).map((status,i)=><Choice key={status} label={['Attending','Maybe','Not attending'][i]} selected={status===r.status} disabled={blocked||!r.value.startsWith('custom-')} onPress={()=>changeReply(r.value,{status})}/>)}</View>{r.value.startsWith('custom-')&&<Action label="Remove custom reply" secondary disabled={blocked} onPress={()=>setChoices(d=>d&&({...d,responses:d.responses.filter(x=>x.value!==r.value)}))}/>}</View>)}<Action label="Add custom reply" secondary disabled={blocked||choices.responses.length>=8} onPress={()=>setChoices(d=>d&&({...d,responses:[...d.responses,{value:'custom-'+Crypto.randomUUID().replace(/-/g,'').slice(0,12),label:'New reply',status:'maybe'}]}))}/><Action label="Review RSVP choices" disabled={blocked} onPress={()=>check(()=>{const edit=reviewChoices(data.board,choices);if(JSON.stringify(edit)===JSON.stringify(boardChoices(data.board)))throw Error('No RSVP choices changed.');return {kind:'choices',edit,label:edit.options.join(' · ')+'\n'+edit.responses.map(r=>r.label+' ('+r.status+')').join(' · ')}})}/></Panel>}
 {area==='waitlist'&&<Panel title="Host waitlist"><Note>Checking the server queue may advance an eligible offer. An availability alert does not reserve a seat.</Note><Action label="Check saved waitlist" secondary disabled={blocked} onPress={()=>void readQueue()}/>{queue&&<><Note>{queue.waiting} waiting · {queue.available} available · {queue.open?'Open':'Closed'}</Note>{queue.queue?.map(q=><Note key={q.user_id}>{q.display_name} · {q.status}{q.expires_at?' · '+savedDate(q.expires_at):''}</Note>)}<Action label="Review next availability offer" disabled={blocked||!queue.open||queue.available===0||queue.waiting===0||!!queue.queue?.some(r=>r.status==='offered')} onPress={()=>check(()=>({kind:'offer',edit:queue,label:'Notify the next eligible waiting player. No seat is reserved.'}))}/></>}</Panel>}
 </>}
 {pending&&<Panel title="Confirm reviewed change"><Note>{pending.label}</Note><Note>PKR will recheck the exact saved session and account before submitting. No financial records will be edited by this desk.</Note><Action label="Confirm reviewed change" disabled={busy||p.disabled} onPress={()=>void apply()}/><Action label="Cancel review" secondary disabled={busy} onPress={()=>setPending(null)}/></Panel>}
 {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.notice}>{error}</Text>}
 </View>;
}
const styles=(p:Palette)=>StyleSheet.create({root:{gap:14,minWidth:0},note:{color:p.muted,fontSize:13,lineHeight:19},label:{color:p.ink,fontSize:13,fontWeight:'700'},selectedLabel:{color:p.selectedInk},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},fieldGroup:{gap:5,minWidth:0},field:{minHeight:44,borderColor:p.line,borderWidth:1,borderRadius:9,backgroundColor:p.field,color:p.ink,padding:10,fontSize:16},choice:{minHeight:44,borderWidth:1,borderColor:p.line,backgroundColor:p.paper,borderRadius:9,padding:10,justifyContent:'center',flexShrink:1},selected:{backgroundColor:p.selected,borderColor:p.accentOnSurface},disabled:{opacity:.5},seat:{flexGrow:1,flexBasis:115,minWidth:100,borderWidth:1,borderColor:p.line,borderRadius:10,backgroundColor:p.paper,padding:11,gap:3},record:{borderWidth:1,borderColor:p.line,borderRadius:10,padding:10,gap:8},notice:{color:p.ink,backgroundColor:p.soft,borderColor:p.line,borderWidth:1,borderRadius:10,padding:12,lineHeight:20,fontSize:14}});
