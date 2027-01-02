import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Switch,Text,TextInput,View} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {getNotices,markNoticeRead,archiveNotice,getNoticePreferences,saveNoticePreference,getQuietHours,saveQuietHours} from './api';
import {filteredNotices,noticeDay,validNoticeDates,verifiedNoticeAction,type NoticeFilter} from './batch4-notices';
import type {Notice,NoticeCategory,NoticePreferences,QuietHours} from './api';
import {savedDate} from './records';
import {NativeNotificationPolicy} from './NotificationDeliveryPanels';
import {confirmSavedSetting,preferenceMatches,quietMatches,type QuietSetting} from './notification-setting-readback';
const categories:readonly {id:NoticeCategory;label:string}[]=[{id:'game',label:'Game updates'},{id:'rsvp',label:'RSVP and attendance'},{id:'results',label:'Saved results'},{id:'payment',label:'Payment record updates'},{id:'host',label:'Host requests'}];
const validCategory=(x:string):x is NoticeCategory=>categories.some(c=>c.id===x);
const errorText=(e:unknown)=>e instanceof Error?e.message:'Notification records unavailable.';
const hour=(s:string)=>/^\d{1,2}$/.test(s)&&Number(s)>=0&&Number(s)<=23;
export default function NotificationWorkspace({roomId,refreshKey,onOpen,mode='all',canManage=true}:{roomId:string;refreshKey:number;onOpen:(item:Notice)=>void;mode?:'all'|'inbox'|'preferences';canManage?:boolean}){
 const {s,palette}=useThemeStyles(styles);

 const [items,setItems]=useState<Notice[]|null>(null),[prefs,setPrefs]=useState<NoticePreferences|null>(null),[quiet,setQuiet]=useState<QuietHours|null>(null);
 const [available,setAvailable]=useState<boolean|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0),[busy,setBusy]=useState(false);
 const [enabled,setEnabled]=useState(false),[start,setStart]=useState('22'),[end,setEnd]=useState('07'),[timezone,setTimezone]=useState('Australia/Brisbane');
 const [showSettings,setShowSettings]=useState(true),[category,setCategory]=useState(''),[readFilter,setReadFilter]=useState<NoticeFilter['state']>('all'),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const visible=filteredNotices(items||[],{room:roomId,category,state:readFilter,from,to});
 const alive=useRef(false),lock=useRef(false),roomScope=useRef(roomId);
 roomScope.current=roomId;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setItems(null);setPrefs(null);
  Promise.all([getNotices(roomId),getNoticePreferences(roomId),getQuietHours(roomId)]).then(([inbox,p,q])=>{
   if(!active)return;
   if(!Array.isArray(inbox.items)||inbox.items.some(i=>!i||i.event_id!==roomId||typeof i.id!=='string'||typeof i.title!=='string'||typeof i.body!=='string'||!Number.isSafeInteger(i.created_at))||new Set(inbox.items.map(i=>i.id)).size!==inbox.items.length||!Array.isArray(p.preferences)||p.preferences.some(i=>!validCategory(i.category)||typeof i.enabled!=='boolean'))throw Error('Notification room or preference records could not be verified.');
   setItems(inbox.items);setAvailable(inbox.available&&p.available&&q.available);setPrefs(p);setQuiet(q.quiet);
   setEnabled(!!q.quiet);setStart(q.quiet?String(q.quiet.start_hour).padStart(2,'0'):'22');setEnd(q.quiet?String(q.quiet.end_hour).padStart(2,'0'):'07');setTimezone(q.quiet?.timezone||'Australia/Brisbane');
  }).catch(e=>{if(active)setError(errorText(e))}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[roomId,refreshKey,reload]);
 async function noticeAction(item:Notice,action:'read'|'actioned'){
  if(lock.current||!alive.current||!available||item.event_id!==roomId)return;
  const active=()=>alive.current&&roomScope.current===roomId;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{const before=await getNotices(roomId);const found=before.items.find(n=>n.id===item.id&&n.event_id===roomId&&n.created_at===item.created_at&&n.category===item.category);if(!before.available||!found||!active())throw Error('Saved alert changed. Refresh the inbox.');const ack=action==='read'?await markNoticeRead(item.id):await archiveNotice(item.id);if(!ack.ok)throw Error('Alert update not acknowledged.');const after=await getNotices(roomId);if(!after.available||!verifiedNoticeAction(found,after.items.find(n=>n.id===item.id),action))throw Error('Saved alert status not verified. Refresh before retrying.');if(active()){setItems(after.items);setNotice(action==='read'?'Notification marked read and verified.':'Notification archived and verified. No underlying record changed.')}}catch(e){if(active()){setError(errorText(e));setItems(null);setReload(v=>v+1)}}finally{lock.current=false;if(active())setBusy(false)}
 }
 async function run(work:()=>Promise<{ok:boolean}>,message:string){
  if(lock.current||!alive.current||!available)return;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{const r=await work();if(!r.ok)throw Error('Server did not confirm the update.');if(alive.current)setNotice(message)}
  catch(e){if(alive.current)setError(errorText(e))}
  finally{lock.current=false;if(alive.current){setBusy(false);setReload(v=>v+1)}}
 }
 async function saveSetting<T>(read:()=>Promise<T>,write:()=>Promise<unknown>,matches:(value:T)=>boolean,apply:(value:T)=>void){
  if(lock.current||!alive.current||!available)return;
  const active=()=>alive.current&&roomScope.current===roomId;
  lock.current=true;setBusy(true);setNotice('');setError('');
  try{const saved=await confirmSavedSetting(read,write,matches,active);if(active()){apply(saved);setNotice('Saved and verified.')}}
  catch(e){if(active())setError(errorText(e))}
  finally{lock.current=false;if(active())setBusy(false)}
 }
 function quietSave(){
  if(enabled&&(!hour(start)||!hour(end)||Number(start)===Number(end))){setError('Enter different start and finish hours, from 00 to 23.');return;}
  try{new Intl.DateTimeFormat('en-AU',{timeZone:timezone});}catch{setError('Enter a valid timezone.');return;}
  const desired:QuietSetting|null=enabled?{start_hour:Number(start),end_hour:Number(end),timezone:timezone.trim()}:null;
  void saveSetting(()=>getQuietHours(roomId),()=>saveQuietHours(roomId,desired?{enabled:true,...desired}:{enabled:false}),r=>quietMatches(r,desired),r=>{setQuiet(r.quiet);setEnabled(!!r.quiet);if(r.quiet){setStart(String(r.quiet.start_hour).padStart(2,'0'));setEnd(String(r.quiet.end_hour).padStart(2,'0'));setTimezone(r.quiet.timezone)}});
 }
 return <>
  {mode!=='preferences'&&<Panel title="Notification centre" kicker="YOUR CLUB INBOX">
   <Text style={s.body}>Saved notifications for this club. Quiet or missed device notifications can still appear here.</Text>
   {loading?<ActivityIndicator color={palette.accentOnSurface}/>:error?<Text accessibilityRole="alert" style={s.warning}>{error}</Text>:!available?<Text style={s.body}>The inbox is not enabled in this environment.</Text>:<>
    <Text style={s.count}>{items?.filter(i=>i.read_at==null).length||0} unread in the latest {items?.length||0} records</Text>
    <View>{(['all','unread','action','archived'] as const).map(v=><Action key={v} label={(readFilter===v?'Selected: ':'')+({all:'All',unread:'Unread',action:'To action',archived:'Archived'})[v]} secondary={readFilter!==v} onPress={()=>setReadFilter(v)}/>)}</View><View>{[{id:'',label:'All categories'},...categories].map(c=><Action key={c.id} label={(category===c.id?'Selected: ':'')+c.label} secondary={category!==c.id} onPress={()=>setCategory(c.id)}/>)}</View><Text style={s.caption}>Optional dates (inclusive Brisbane time)</Text><TextInput accessibilityLabel="Notifications from" placeholder="YYYY-MM-DD" value={from} onChangeText={setFrom} style={{color:palette.ink,borderColor:palette.line,borderWidth:1,minHeight:44,padding:8}}/><TextInput accessibilityLabel="Notifications to" placeholder="YYYY-MM-DD" value={to} onChangeText={setTo} style={{color:palette.ink,borderColor:palette.line,borderWidth:1,minHeight:44,padding:8}}/>{!validNoticeDates(from,to)&&<Text accessibilityRole="alert" style={s.warning}>Choose valid dates in order.</Text>}<Action label="Clear alert filters" secondary onPress={()=>{setCategory('');setReadFilter('all');setFrom('');setTo('')}}/><Text style={s.caption}>{visible.length} of {items?.length||0} loaded alerts in this club</Text>
    {visible.length?visible.map((i,index)=><View key={i.id}>{(index===0||noticeDay(visible[index-1].created_at)!==noticeDay(i.created_at))&&<Text style={s.title}>{noticeDay(i.created_at)} · Brisbane</Text>}<View style={[s.item,i.read_at==null?s.unread:null]}>
     <Text style={s.title}>{i.title}</Text><Text style={s.body}>{i.body}</Text><Text style={s.caption}>{savedDate(i.created_at)} · {categories.find(c=>c.id===i.category)?.label||'Unknown category'} · {i.actioned_at!=null?'Archived':i.read_at==null?'Unread':'Read'}</Text>
     {i.read_at==null&&<Action label="Mark as read" secondary disabled={busy} onPress={()=>void noticeAction(i,'read')}/>}
     {i.actioned_at==null&&<Action label="Archive alert" secondary disabled={busy} onPress={()=>void noticeAction(i,'actioned')}/>}
     {validCategory(i.category)&&<Action label={i.category==='payment'?'Open payment records':i.category==='results'?'Open results':i.category==='host'?'Open club':'Open game night'} secondary disabled={busy} onPress={()=>onOpen(i)}/>}
    </View></View>):<Text style={s.body}>No saved notifications match this selection.</Text>}
   </>}
   {!!notice&&<Text style={s.warning}>{notice}</Text>}
   <Action label="Refresh inbox" secondary disabled={busy} onPress={()=>setReload(v=>v+1)}/>
  </Panel>}
  {mode!=='inbox'&&(loading?<ActivityIndicator color={palette.accentOnSurface}/>:error?<Text accessibilityRole="alert" style={s.warning}>{error}</Text>:!available?<Text style={s.body}>Notification preferences are not enabled in this environment.</Text>:null)}
  {mode!=='inbox'&&<NativeNotificationPolicy roomId={roomId} revision={refreshKey+':'+reload} canManage={canManage} settingsOpen={showSettings} onSettings={()=>setShowSettings(v=>!v)}/>}
  {mode!=='inbox'&&showSettings&&available&&prefs&&<Panel title="Club notification preferences">
   {categories.filter(c=>c.id!=='host'||canManage).map(c=><View key={c.id} style={s.pref}><Text style={s.prefText}>{c.label}</Text><Switch accessibilityLabel={c.label} value={prefs.preferences.find(p=>p.category===c.id)?.enabled===true} disabled={busy||loading||!prefs.preferences.some(p=>p.category===c.id)} onValueChange={v=>void saveSetting(()=>getNoticePreferences(roomId),()=>saveNoticePreference(roomId,c.id,v),r=>preferenceMatches(r,c.id,v),setPrefs)}/></View>)}
   <View style={s.pref}><Text style={s.prefText}>Quiet hours</Text><Switch accessibilityLabel="Quiet hours" value={enabled} disabled={busy} onValueChange={setEnabled}/></View>
   {enabled&&<>
    <Text style={s.body}>Notifications within this window remain in your inbox. Times use the selected timezone.</Text>
    <Text style={s.caption}>Start hour (00–23)</Text><TextInput accessibilityLabel="Quiet hours start" value={start} onChangeText={setStart} keyboardType="number-pad" maxLength={2} editable={!busy} style={s.field}/>
    <Text style={s.caption}>End hour (00–23)</Text><TextInput accessibilityLabel="Quiet hours end" value={end} onChangeText={setEnd} keyboardType="number-pad" maxLength={2} editable={!busy} style={s.field}/>
    <Text style={s.caption}>Timezone</Text><TextInput accessibilityLabel="Quiet hours timezone" value={timezone} onChangeText={setTimezone} autoCapitalize="none" autoCorrect={false} editable={!busy} style={s.field}/>
   </>}
   {quiet&&<Text style={s.body}>Saved: {String(quiet.start_hour).padStart(2,'0')}:00 – {String(quiet.end_hour).padStart(2,'0')}:00 · {quiet.timezone}</Text>}
   <Action label="Save quiet hours" disabled={busy||loading} onPress={quietSave}/>{busy&&<Text accessibilityLiveRegion="polite" style={s.body}>Checking and saving your setting…</Text>}{mode==='preferences'&&!!notice&&<Text accessibilityLiveRegion="polite" style={s.warning}>{notice}</Text>}
  </Panel>}
 </>;
}
const styles=(palette:Palette)=>StyleSheet.create({
 body:{fontSize:14,lineHeight:21,color:palette.muted},title:{fontSize:16,fontWeight:'800',color:palette.ink},
 caption:{fontSize:12,color:palette.muted},count:{fontSize:15,fontWeight:'800',color:palette.ink},
 item:{borderColor:palette.line,borderWidth:1,borderRadius:12,padding:12,gap:8},
 unread:{borderLeftWidth:4,borderLeftColor:palette.accentOnSurface},
 warning:{backgroundColor:palette.soft,borderRadius:10,padding:12,color:palette.ink,fontSize:14,lineHeight:20},
 pref:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,minHeight:48},prefText:{flex:1,fontSize:15,fontWeight:'700',color:palette.ink},
 field:{minHeight:48,backgroundColor:palette.bg,color:palette.ink,borderColor:palette.line,borderWidth:1,borderRadius:10,paddingHorizontal:12,fontSize:16}
});
