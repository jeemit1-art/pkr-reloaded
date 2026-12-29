import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {StageEditor,AllocationEditor} from './StageEditor';
import {finaliseReviewed} from './settlement-review';
import {verifyLive} from './host-records';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,StyleSheet,Text,TextInput,View} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import * as api from './api';
import type {LiveDetail} from './host-records';
import {currency} from './records';
import {requestId} from './game-tools-logic';
import {setupForm,parseSetup,verifyTournamentReview,verifyTournamentPresets,type SetupForm,type TournamentReview,type TournamentPreset} from './tournament-records';

const message=(e:unknown)=>e instanceof Error?e.message:'PKR could not verify the saved record.';
const Small=({children}:React.PropsWithChildren)=>{const {s,palette}=useThemeStyles(styles);return <Text style={s.body}>{children}</Text>};
function Field({label,value,change,disabled,multiline=false}:{label:string;value:string;change:(v:string)=>void;disabled:boolean;multiline?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 return <View style={{gap:4}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={change} editable={!disabled} autoCorrect={false} multiline={multiline} style={[s.input,multiline?{minHeight:150,textAlignVertical:'top'}:null]}/></View>
}
function confirm(title:string,detail:string,work:()=>void){Alert.alert(title,detail,[{text:'Cancel',style:'cancel'},{text:'Confirm',onPress:work}])}
export default function TournamentWorkspace({game,members,disabled,onChanged}:{game:LiveDetail;members:api.RoomMember[];disabled:boolean;onChanged:()=>void}){
 const {s,palette}=useThemeStyles(styles);

 const [open,setOpen]=useState(false),[view,setView]=useState<TournamentReview|null>(null),[form,setForm]=useState<SetupForm|null>(null),[presets,setPresets]=useState<TournamentPreset[]>([]),[presetName,setPresetName]=useState('');
 const [latePolicy,setLatePolicy]=useState<{enabled:boolean;cutoff:number;editable:boolean;max_level:number}|null>(null),[lateCutoff,setLateCutoff]=useState('1');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[presetError,setPresetError]=useState(''),[notice,setNotice]=useState(''),[member,setMember]=useState(''),[seat,setSeat]=useState<number|null>(null);
 const alive=useRef(true),lock=useRef(false),retry=useRef<{review_id:string;key:string}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const off=disabled||busy;
 async function load(){
  const saved=verifyTournamentReview(await api.getNativeTournamentReview(game.id),game.event_id,game.id);
  if(!alive.current)return;
  setView(saved);setForm(setupForm(saved.config));setMember('');setSeat(null);
  try{const policy=await api.getLateRegistrationPolicy(game.id);if(alive.current){setLatePolicy(policy);setLateCutoff(String(policy.cutoff));}}catch{if(alive.current)setLatePolicy(null);}
  if(retry.current?.review_id!==saved.review_id)retry.current=null;
  try{const p=verifyTournamentPresets(await api.getTournamentPresets(game.event_id),game.event_id);if(alive.current){setPresets(p);setPresetError('')}}
  catch(e){if(alive.current){setPresets([]);setPresetError(message(e))}}
 }
 async function run(work:()=>Promise<void>,changed=false){
  if(disabled||lock.current||!alive.current)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{await work();if(alive.current){setNotice('Saved records refreshed.');if(changed)onChanged()}}
  catch(e){if(alive.current){setView(null);setForm(null);setError(message(e)+' Refresh before making another change.')}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 function change<K extends keyof SetupForm>(key:K,value:SetupForm[K]){setForm(old=>old?{...old,[key]:value}:old)}
 function saveSetup(){
  if(!view||!form||!view.setup_allowed)return;
  try{
   const config=parseSetup(form,view.seats),id=view.review_id;
   confirm('Save reviewed tournament configuration?','This replaces the saved structure before recording any entries. It does not collect money.',()=>void run(async()=>{if(!(await api.saveNativeTournamentSetup(game.id,id,config)).ok)throw Error('Configuration not confirmed.');await load()},true));
  }catch(e){setError(message(e))}
 }
 function assign(){
  if(!view?.entry_allowed||!member||seat===null)return;
  const m=members.find(m=>m.id===member);if(!m)return;
  const id=view.review_id,n=seat;
  confirm('Assign approved member?',m.name+' · Seat '+n,()=>void run(async()=>{if(!(await api.saveNativeTournamentSeat(game.id,id,m.id,n)).ok)throw Error('Seat not confirmed.');await load()},true));
 }
 function entry(p:TournamentReview['players'][number]){
  if(!view?.entry_allowed)return;
  const register=p.buy_ins===0,id=view.review_id;
  confirm(register?'Record confirmed entry?':'Correct recorded entry?',p.display_name+' · '+currency(view.config.buy_in_amount)+'. Confirm the actual record. No funds are collected.',()=>void run(async()=>{if(!(await api.saveNativeTournamentEntry(game.id,id,p.user_id,register)).ok)throw Error('Entry not confirmed.');await load()},true));
 }
 function savePreset(){
  if(!view||!form||!view.setup_allowed)return;
  try{const name=presetName.trim(),config=parseSetup(form,view.seats);if(name.length<3||name.length>80)throw Error('Enter a preset name of 3–80 characters.');
   confirm('Save a reusable preset?',name,()=>void run(async()=>{if(!(await api.saveTournamentPreset(game.event_id,name,config)).ok)throw Error('Preset not confirmed.');await load();setPresetName('')}));
  }catch(e){setError(message(e))}
 }
 function finish(){
  if(!view?.close)return;
  const id=view.review_id,review=view.close,key=retry.current?.review_id===id?retry.current.key:requestId('native-tournament-');
  retry.current={review_id:id,key};
  confirm('Finalise reviewed records?',review.positions.length+' participants · recorded in and out '+currency(review.total_buyins)+'. Save final results and outstanding settlement records only. PKR does not transfer money.',()=>void run(async()=>{
   const latest=verifyTournamentReview(await api.getNativeTournamentReview(game.id),game.event_id,game.id);
   if(!alive.current||latest.review_id!==id||JSON.stringify(latest.close)!==JSON.stringify(review))throw Error('Saved records changed.');
   await finaliseReviewed(review.positions,()=>api.closeNativeTournament(game.id,id,key),
    async()=>verifyLive(await api.getLiveGame(game.id),game.event_id,game.id),id);
   retry.current=null;
  },true));
 }
 return <Panel title="Tournament records" kicker="HOST REVIEW">
  <Small>Configure the saved session, confirm actual entries and review completed results. All changes use the existing club ledger and role checks.</Small>
  <Action label={open?'Refresh tournament review':'Open tournament administration'} secondary disabled={off} onPress={()=>{setOpen(true);void run(load)}}/>
  {busy&&<ActivityIndicator color={palette.accentOnSurface}/>}
  {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  {!!notice&&<Small>{notice}</Small>}
  {open&&view&&<>
   <View testID="v5-native-tournament-review" style={s.statusStrip}><Text style={s.statusLabel}>Saved game</Text><Text style={s.title}>{view.game_status} · Clock {view.state_status}</Text></View>
   {view.setup_allowed&&form?<View style={s.record}>
    <Text style={s.title}>Saved configuration</Text>
    <Field label="Starting chips" value={form.chips} change={v=>change('chips',v)} disabled={off}/>
    <Field label="Recorded entry amount ($)" value={form.fee} change={v=>change('fee',v)} disabled={off}/>
    <Action label={'Additional entries '+(form.rebuy?'enabled':'disabled')} secondary disabled={off} onPress={()=>change('rebuy',!form.rebuy)}/>
    {form.rebuy&&<Field label="Additional entry cutoff stage" value={form.rebuyLevels} change={v=>change('rebuyLevels',v)} disabled={off}/>}
    <Action label={'Add-ons '+(form.addon?'enabled':'disabled')} secondary disabled={off} onPress={()=>change('addon',!form.addon)}/>
    {form.addon&&<Field label="Recorded add-on chips" value={form.addonChips} change={v=>change('addonChips',v)} disabled={off}/>}
    <StageEditor value={form.levels} change={v=>change('levels',v)} disabled={off}/>
    <AllocationEditor seats={view.seats} value={form.payouts} change={v=>change('payouts',v)} disabled={off}/>
    <Action label="Review and save configuration" disabled={off} onPress={saveSetup}/>
    <Text style={s.title}>Saved presets</Text>{!!presetError&&<Small>{presetError}</Small>}
    {presets.map(p=><View key={p.id} style={s.record}><Text style={s.label}>{p.name}</Text><Action label="Load into review form" secondary disabled={off} onPress={()=>setForm(setupForm(p.config))}/><Action label="Remove preset" secondary disabled={off} onPress={()=>confirm('Remove saved preset?',p.name+' · No previous game changes.',()=>void run(async()=>{if(!(await api.deleteTournamentPreset(game.event_id,p.id)).ok)throw Error('Preset removal not confirmed.');await load()}))}/></View>)}
    <Field label="New preset name" value={presetName} change={setPresetName} disabled={off}/><Action label="Save reusable preset" secondary disabled={off||!presetName.trim()} onPress={savePreset}/>
   </View>:<Small>{view.setup_reason}</Small>}
   {latePolicy?.enabled&&<View style={s.record}><Text style={s.title}>Late registration</Text><Small>Last permitted playing stage: {latePolicy.cutoff===0?'Before first hand only':latePolicy.cutoff}. Set before starting. Registration still closes after an elimination or additional entry.</Small>{latePolicy.editable&&<><Field label="Registration cutoff stage (0 = no late entry)" value={lateCutoff} change={setLateCutoff} disabled={off}/><Action label="Save registration cutoff" disabled={off} onPress={()=>{const n=Number(lateCutoff);if(!/^\d+$/.test(lateCutoff)||!Number.isSafeInteger(n)||n<0||n>latePolicy.max_level){setError('Enter a configured stage from 0 to '+latePolicy.max_level+'.');return;}confirm('Save registration cutoff?','This rule is locked once the tournament starts.',()=>void run(async()=>{const result=await api.saveLateRegistrationPolicy(game.id,n);if(!result.ok||result.cutoff!==n)throw Error('Registration cutoff not confirmed.');await load()},true));}}/></>}</View>}
   <View style={s.record}><Text style={s.title}>Confirmed participants</Text>
    {view.players.map(p=><View key={p.user_id} style={s.record}><Text style={s.label}>{p.display_name} · {p.seat_number===null?'Unassigned':'Seat '+p.seat_number}</Text><Small>{p.buy_ins>0?'Entry recorded · '+currency(p.buy_in_total):'No entry recorded'}</Small>
    {view.entry_allowed&&p.seat_number!==null&&<Action label={p.buy_ins===0?'Record confirmed entry':'Correct entry record'} secondary disabled={off} onPress={()=>entry(p)}/>}</View>)}
    {!view.players.length&&<Small>No saved participants.</Small>}
    {view.entry_allowed?<><Small>Assign an existing approved account to a vacant seat.</Small><View style={s.wrap}>{members.filter(m=>!view.players.some(p=>p.user_id===m.id||p.display_name.toLowerCase()===m.name.toLowerCase())).map(m=><Action key={m.id} label={(m.id===member?'✓ ':'')+m.name} secondary={m.id!==member} disabled={off} onPress={()=>setMember(m.id)}/>)}</View>
    <View style={s.wrap}>{Array.from({length:view.seats},(_,i)=>i+1).filter(n=>!view.players.some(p=>p.seat_number===n)).map(n=><Action key={n} label={(seat===n?'✓ ':'')+'Seat '+n} secondary={seat!==n} disabled={off} onPress={()=>setSeat(n)}/>)}</View>
    <Action label="Review seat assignment" disabled={off||!member||seat===null} onPress={assign}/></>:<Small>{view.entry_reason}</Small>}
   </View>
   <View style={s.record}><Text style={s.title}>Final results review</Text>
    {view.close?<><Small>Recorded in {currency(view.close.total_buyins)} · Recorded out {currency(view.close.total_cashouts)} · Difference {currency(view.close.variance)}</Small>
    {view.close.positions.map(p=><View key={p.user_id} style={s.record}><Text style={s.label}>{p.place}. {p.display_name}</Text><Small>Recorded in {currency(p.buy_in_total)} · Recorded out {currency(p.cashout)}</Small><Text style={{color:p.net<0?palette.negative:p.net>0?palette.positive:palette.ink,fontWeight:'800'}}>{currency(p.net,true)}</Text></View>)}
    <Action label="Confirm reviewed final results" disabled={off} onPress={finish}/></>:<Small>{view.close_reason}</Small>}
   </View>
  </>}
 </Panel>
}
const styles=(palette:Palette)=>StyleSheet.create({title:{fontSize:19,fontWeight:'700',color:palette.ink,letterSpacing:-.5},body:{fontSize:14,lineHeight:21,color:palette.muted},label:{fontSize:13,fontWeight:'700',color:palette.ink},record:{borderBottomWidth:1,borderColor:palette.line,paddingVertical:14,gap:12},statusStrip:{borderBottomWidth:1,borderColor:palette.line,paddingVertical:12,gap:5},statusLabel:{fontSize:10,fontWeight:'700',letterSpacing:1,color:palette.muted},input:{minHeight:48,borderWidth:1,borderColor:palette.line,borderRadius:8,padding:11,backgroundColor:palette.bg,color:palette.ink,fontSize:15},error:{backgroundColor:palette.soft,color:palette.negative,padding:12,borderRadius:10},wrap:{flexDirection:'row',flexWrap:'wrap',gap:7}});
