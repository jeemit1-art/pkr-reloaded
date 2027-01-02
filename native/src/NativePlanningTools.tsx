import React,{useEffect,useRef,useState} from 'react';
import {Alert,StyleSheet,Text,TextInput,View} from 'react-native';
import * as Crypto from 'expo-crypto';
import {Action,Panel} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {getHostPlanning,saveHostPlanning,getRsvp,setRsvpPolicy,type RsvpPlanning,type RsvpPlanningPolicy} from './api';
import {parseTemplate,parseTemplates,parseChipPlan,chipSummary,type GameSetup,type GameTemplate,type ChipPlan} from './host-planning';
import {normaliseRsvpPolicy,reviewRsvpPolicy,saveVerifiedRsvpPolicy} from './rsvp-policy-readback';
const initialChips:ChipPlan={players:9,rows:[{value:25,available:100,perPlayer:8},{value:100,available:100,perPlayer:8},{value:500,available:50,perPlayer:2}]};
function useCloud<T>(roomId:string,kind:'templates'|'chips',initial:T,parse:(value:unknown)=>T){
 const [data,setData]=useState<T>(initial),[revision,setRevision]=useState<number|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const alive=useRef(false),lock=useRef(false);
 async function refresh(){
  if(lock.current)return;lock.current=true;setBusy(true);setMessage('');setRevision(null);
  try{const record=await getHostPlanning(roomId,kind);
   if(record.event_id!==roomId||record.kind!==kind||!Number.isSafeInteger(record.revision)||record.revision<0)throw Error('Unexpected planning record.');
   const value=record.revision===0?initial:parse(record.data);
   if(alive.current){setData(value);setRevision(record.revision);}
  }catch{if(alive.current)setMessage('Cloud planning records could not be checked. No saved records were changed.');}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 async function save(next:T){
  if(lock.current||revision===null)return false;
  lock.current=true;setBusy(true);setMessage('');
  try{const validated=parse(next),record=await saveHostPlanning(roomId,kind,revision,validated);
   if(record.event_id!==roomId||record.kind!==kind||record.revision!==revision+1)throw Error('Cloud save was not confirmed.');
   const value=parse(record.data);
   if(alive.current){setData(value);setRevision(record.revision);setMessage('Saved to your private cloud planning record.');}return true;
  }catch{if(alive.current){setRevision(null);setMessage('Save could not be confirmed. Check the cloud copy before retrying.');}return false;}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 }
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false;};},[roomId,kind]);
 return {data,revision,busy,message,refresh,save};
}
function Note({children}:React.PropsWithChildren){const {s}=useThemeStyles(styles);return <Text style={s.note}>{children}</Text>}
function Field({label,value,onChange,numeric=false,disabled=false}:{label:string;value:string;onChange:(v:string)=>void;numeric?:boolean;disabled?:boolean}){
 const {s,palette}=useThemeStyles(styles);return <View style={s.fieldGroup}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} keyboardType={numeric?'number-pad':'default'} autoCorrect={false} placeholderTextColor={palette.muted} style={s.field}/></View>;
}
export function NativeTemplates({roomId,setup,arrivalTimes,onApply,disabled}:{roomId:string;setup:GameSetup;arrivalTimes:string[];onApply:(t:GameTemplate)=>void;disabled:boolean}){
 const {s}=useThemeStyles(styles),r=useCloud<GameTemplate[]>(roomId,'templates',[],parseTemplates);
 const [name,setName]=useState(''),[notice,setNotice]=useState('');
 function save(){
  if(r.busy||r.revision===null||disabled)return;
  if(r.data.some(t=>t.name.toLowerCase()===name.trim().toLowerCase())){setNotice('A template with that name already exists.');return;}
  const next=parseTemplate({id:Crypto.randomUUID(),name,setup,arrivalTimes});
  if(!next||r.data.length>=30){setNotice('Check name, seats (6–15), format, notes and arrival times. Maximum 30 templates.');return;}
  setNotice('');void r.save([...r.data,next]).then(ok=>{if(ok)setName('')});
 }
 return <Panel title="Game templates" kicker="REUSABLE SETUP"><Note>Templates save planning settings only, not passwords, dates, players or payments. They use the same private cloud record as the web app. Avoid sensitive notes.</Note>
  <Action label={r.busy?'Checking…':'Check saved templates'} secondary disabled={r.busy||disabled} onPress={()=>void r.refresh()}/>
  {r.revision!==null&&r.data.length===0&&<Note>No saved templates.</Note>}
  {r.data.map(t=><View key={t.id} style={s.record}><Text style={s.title}>{t.name}</Text><Note>{t.setup.format} · {t.setup.seats} seats · {t.setup.location||'Venue not set'}</Note>
   <Action label="Apply template" secondary disabled={disabled||r.busy||r.revision===null} onPress={()=>onApply(t)}/>
   <Action label="Remove template" secondary disabled={disabled||r.busy||r.revision===null} onPress={()=>Alert.alert('Remove template?',t.name,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>void r.save(r.data.filter(x=>x.id!==t.id))}])}/></View>)}
  <Field label="Template name" value={name} onChange={setName} disabled={disabled||r.busy}/>
  <Action label="Save current setup" disabled={disabled||r.busy||r.revision===null||!name.trim()} onPress={save}/>
  {!!notice&&<Note>{notice}</Note>}{!!r.message&&<Note>{r.message}</Note>}
 </Panel>;
}
function Chips({roomId}:{roomId:string}){
 const {s}=useThemeStyles(styles),r=useCloud(roomId,'chips',initialChips,parseChipPlan);
 const [draft,setDraft]=useState<ChipPlan|null>(null),plan=draft||r.data;
 let summary:ReturnType<typeof chipSummary>|null=null;try{summary=chipSummary(plan)}catch{}
 const input=(n:number)=>Number.isFinite(n)?String(n):'',num=(v:string)=>/^\d+$/.test(v)?Number(v):NaN;
 function edit(i:number,k:'value'|'available'|'perPlayer',v:string){setDraft({...plan,rows:plan.rows.map((row,j)=>j===i?{...row,[k]:num(v)}:row)});}
 return <Panel title="Physical chip inventory" kicker="PREPARE STARTING STACKS">
  <Note>Starting values are examples. Count your actual chips. This does not allocate chips or change a live game.</Note>
  <Action label="Check cloud chip plan" secondary disabled={r.busy||!!draft} onPress={()=>void r.refresh()}/>
  <Field label="Planned players" value={input(plan.players)} onChange={v=>setDraft({...plan,players:num(v)})} numeric disabled={r.busy}/>
  {plan.rows.map((row,i)=><View key={i} style={s.record}><Text style={s.title}>Denomination {i+1}</Text>
    <View style={s.fields}><Field label={'Value '+(i+1)} value={input(row.value)} onChange={v=>edit(i,'value',v)} numeric disabled={r.busy}/><Field label={'Available '+(i+1)} value={input(row.available)} onChange={v=>edit(i,'available',v)} numeric disabled={r.busy}/><Field label={'Per player '+(i+1)} value={input(row.perPlayer)} onChange={v=>edit(i,'perPlayer',v)} numeric disabled={r.busy}/></View>
    <Note>Remaining: {summary?summary.rows[i].remaining:'—'}</Note><Action label="Remove denomination" secondary disabled={r.busy||plan.rows.length<=1} onPress={()=>setDraft({...plan,rows:plan.rows.filter((_,j)=>j!==i)})}/>
  </View>)}
  <Action label="Add denomination" secondary disabled={r.busy||plan.rows.length>=12} onPress={()=>{let value=1;while(plan.rows.some(row=>row.value===value))value++;setDraft({...plan,rows:[...plan.rows,{value,available:0,perPlayer:0}]})}}/>
  <Note>{summary?'Starting stack: '+summary.stack+' chip units · Total inventory: '+summary.totalValue+(summary.ready?' · Enough chips':' · Check shortages or empty stack'):'Enter distinct positive values and whole quantities.'}</Note>
  <Action label="Save chip inventory" disabled={r.busy||r.revision===null||!summary} onPress={()=>void r.save(plan).then(ok=>{if(ok)setDraft(null)})}/>
  {!!draft&&<Action label="Discard draft" secondary disabled={r.busy} onPress={()=>setDraft(null)}/>}
  {!!r.message&&<Note>{r.message}</Note>}
 </Panel>;
}
function Practice(){
 const {s}=useThemeStyles(styles);
 const initial=()=>['Alex (demo)','Morgan (demo)','Taylor (demo)'].map(name=>({name,in:100,out:null as number|null}));
 const [step,setStep]=useState(0),[players,setPlayers]=useState(initial);
 const total=players.reduce((n,p)=>n+p.in,0),out=players.reduce((n,p)=>n+(p.out??0),0),balanced=players.every(p=>p.out!==null)&&total===out;
 return <Panel title="Practice game" kicker="FICTIONAL RECORDS ONLY"><Note>Learn with practice points and fictional players. This exercise does not create a game, send a notification or save a transaction.</Note>
  <Note>{['1 · Prepare','2 · Record activity','3 · Review results'][step]}</Note>
  {step===0?<Action label="Start practice" onPress={()=>setStep(1)}/>:<>
    <Note>Recorded in: {total} points · Recorded out: {out} points</Note>
    {players.map((p,i)=><View key={p.name} style={s.record}><Text style={s.title}>{p.name}</Text><Note>{p.in} points in</Note>{step===1?<><Action label="Add 100 practice points" secondary disabled={p.in>=1000||p.out!==null} onPress={()=>setPlayers(prev=>prev.map((x,j)=>j===i?{...x,in:x.in+100}:x))}/><Field label={'Final points: '+p.name} value={p.out===null?'':String(p.out)} numeric onChange={v=>{if(v===''||/^\d+$/.test(v)&&Number(v)<=3000)setPlayers(prev=>prev.map((x,j)=>j===i?{...x,out:v===''?null:Number(v)}:x))}}/></>:<Note>Net: {(p.out??0)-p.in} points</Note>}</View>)}
    {step===1?<><Note>{balanced?'The fictional record balances.':'Record each final stack and reconcile total out to '+total+' points.'}</Note><Action label="Review practice results" disabled={!balanced} onPress={()=>setStep(2)}/></>:<Note>Practice complete. No club records were changed.</Note>}
    <Action label="Reset practice" secondary onPress={()=>{setPlayers(initial());setStep(0)}}/>
  </>}
 </Panel>;
}
export function NativePlanningTools({roomId,section='all'}:{roomId:string;section?:'all'|'chips'|'practice'}){return <>{section!=='practice'&&<Chips roomId={roomId}/>}{section!=='chips'&&<Practice/>}</>;}
const styles=(p:Palette)=>StyleSheet.create({note:{color:p.muted,fontSize:13,lineHeight:19},title:{color:p.ink,fontSize:15,fontWeight:'600'},label:{color:p.muted,fontSize:12},fieldGroup:{flexGrow:1,flexBasis:100,gap:5,minWidth:90},field:{borderWidth:1,borderColor:p.line,backgroundColor:p.field,color:p.ink,padding:10,minHeight:44,borderRadius:8},fields:{flexDirection:'row',flexWrap:'wrap',gap:8},record:{gap:8,borderWidth:1,borderColor:p.line,borderRadius:10,padding:12}});

export function NativeRsvpPolicy({gameId,scheduledAt,planning,onSaved}:{gameId:string;scheduledAt:number;planning:RsvpPlanning;onSaved:()=>Promise<unknown>}){
 const {s}=useThemeStyles(styles);
 const [draft,setDraft]=useState<RsvpPlanningPolicy|null>(null),[saved,setSaved]=useState<RsvpPlanningPolicy|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const lock=useRef(false),alive=useRef(false),scope=useRef(gameId+':'+scheduledAt),base=useRef<RsvpPlanningPolicy|null>(null);scope.current=gameId+':'+scheduledAt;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{setSaved(null)},[planning.rsvp_deadline_hours,planning.reminder_day,planning.reminder_soon,planning.reminder_deadline]);
 const value=draft||saved||planning;
 function change(next:Partial<RsvpPlanningPolicy>){if(lock.current)return;if(!draft)base.current=normaliseRsvpPolicy(saved||planning);setDraft({...value,...next});setNotice('');setError('')}
 function discard(){base.current=null;setDraft(null);setNotice('');setError('')}
 async function save(){
  if(lock.current||!draft||!base.current)return;
  const key=scope.current,active=()=>alive.current&&scope.current===key;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{
   const desired=reviewRsvpPolicy(draft,scheduledAt,Date.now()/1000);
   const verified=await saveVerifiedRsvpPolicy(()=>getRsvp(gameId),policy=>setRsvpPolicy(gameId,policy),{gameId,scheduledAt},base.current,desired,active,()=>Date.now()/1000);
   if(!active())return;
   setSaved(verified);setDraft(null);base.current=null;setNotice('RSVP planning policy saved and verified.');
   try{await onSaved()}catch{if(active())setNotice('RSVP planning policy saved and verified. Refresh the attendance board.')}
  }catch(e){if(active())setError(e instanceof Error?e.message:'Save could not be verified. Review and retry.')}
  finally{lock.current=false;if(active())setBusy(false)}
 }
 return <Panel title="Deadline & automatic reminders" kicker="HOST RSVP SETTINGS"><Note>0 leaves attendance open until the game starts. Each recurring game has its own deadline.</Note>
  <Field label="Hours before game (0–168)" numeric value={Number.isFinite(value.rsvp_deadline_hours)?String(value.rsvp_deadline_hours):''} onChange={v=>change({rsvp_deadline_hours:/^\d+$/.test(v)?Number(v):NaN})} disabled={busy}/>
  <Action label={'One-day reminder: '+(value.reminder_day?'On':'Off')} secondary disabled={busy} onPress={()=>change({reminder_day:!value.reminder_day})}/>
  <Action label={'Two-hour reminder: '+(value.reminder_soon?'On':'Off')} secondary disabled={busy} onPress={()=>change({reminder_soon:!value.reminder_soon})}/>
  <Action label={'RSVP deadline reminder: '+(value.reminder_deadline&&value.rsvp_deadline_hours>0?'On':'Off')} secondary disabled={busy||!(value.rsvp_deadline_hours>0)} onPress={()=>change({reminder_deadline:!value.reminder_deadline})}/>
  <Note>PKR respects members' notification preferences. WhatsApp sharing remains manual.</Note>
  <Action label={busy?'Checking saved settings…':'Save deadline and reminders'} disabled={busy||!draft} onPress={()=>void save()}/>
  {!!draft&&<Action label="Discard changes" secondary disabled={busy} onPress={discard}/>}
  {!!notice&&<Text accessibilityLiveRegion="polite" style={s.note}>{notice}</Text>}{!!error&&<Text accessibilityRole="alert" style={s.note}>{error}</Text>}
 </Panel>;
}
