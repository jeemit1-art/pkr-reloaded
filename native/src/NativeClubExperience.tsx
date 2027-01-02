import NativeClubOverviewCard from './NativeClubOverviewCard';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Linking,Platform,Share,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {Action,Panel} from './NativeWorkspace';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import * as api from './api';
import {useHostFeature} from './use-host-feature';
import type {ClubCoordination,ClubMealChoice,ClubMeal,ClubAnnouncement} from './api';
import {currency,savedDate,type SavedGame,type SavedDetail} from './records';
import {activeClubs,checkedGames,personalLedger,consolidatedPersonalClubBalance,type PersonalClubBalance,verifyClubAccess,linkedPlan,personalRows,recordGroups,personalCsv,checkedExpenses,expenseAmount,verifiedProposal,verifyProposalSaved,categories,type Category,type ClubSharedExpense,type ExpenseProposal} from './native-club-experience-records';
import {readApprovedClubSummaries} from './cross-club-balances';
type Scope={roomId:string;memberId:string;manager:boolean};
type Tool='clubs'|'expenses'|'records'|'display'|'support'|'coordination';
type Mode='home'|'payments'|'results'|'account';
const title:Record<Tool,string>={clubs:'My clubs & recorded balances',expenses:'Game-night expenses',records:'My recorded statistics',display:'Companion schedule display',support:'Help & support',coordination:'Announcements & catering'};
const message=(e:unknown)=>e instanceof Error?e.message:'Saved records could not be verified.';
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
async function access(scope:Scope,manager=false){
 const [room,me]=await Promise.all([api.getRoomDetail(scope.roomId),api.getMe()]);verifyClubAccess(room,me,scope.roomId,scope.memberId,manager);return room;
}
type Review<T>={label:string;manager:boolean;submit:(fresh:T)=>Promise<(after:T)=>boolean>};
function useDesk<T>(read:()=>Promise<T>,scope?:Scope,refreshOnResume=false){
 const [data,setData]=useState<T|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[note,setNote]=useState(''),[review,setReview]=useState<Review<T>|null>(null);
 const alive=useRef(false),lock=useRef(false);
 async function load(){if(scope)await access(scope);const value=await read();if(scope)await access(scope);return value}
 async function refresh(){if(lock.current)return;lock.current=true;setBusy(true);setError('');setNote('');setReview(null);try{const value=await load();if(alive.current)setData(value)}catch(e){if(alive.current){setData(null);setError(message(e))}}finally{lock.current=false;if(alive.current)setBusy(false)}}
 useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false}},[]);
 useEffect(()=>{if(!refreshOnResume)return;const sub=AppState.addEventListener('change',state=>{if(state==='active')void refresh()});const timer=setInterval(()=>{if(AppState.currentState==='active')void refresh()},30000);return()=>{sub.remove();clearInterval(timer)}},[refreshOnResume]);
 function prepare(label:string,manager:boolean,submit:Review<T>['submit']){if(!data||!scope||lock.current||review||manager&&!scope.manager)return;setError('');setNote('');setReview({label,manager,submit})}
 async function confirm(){
  if(!review||!data||!scope||lock.current)return;lock.current=true;setBusy(true);setError('');setNote('');
  try{const fresh=await load();await access(scope,review.manager);const token=await api.getSession();if(!token||!alive.current)throw Error('Restore the original signed-in session.');await access(scope,review.manager);if(!alive.current||await api.getSession()!==token)throw Error('The signed-in session changed.');
   const checked=await review.submit(fresh);const after=await load();if(!checked(after))throw Error('The saved change could not be verified.');
   if(alive.current){setData(after);setNote('Saved record verified.');setReview(null)}
  }catch(e){if(alive.current){setData(null);setReview(null);setError(message(e)+' Refresh before retrying; a submitted change may already have been applied.')}}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return {data,busy,error,note,review,blocked:busy||!data||!!review,refresh,prepare,confirm,cancel:()=>{if(!lock.current)setReview(null)},fail:setError};
}
type Desk<T>=ReturnType<typeof useDesk<T>>;
function Copy({children}:{children:React.ReactNode}){const {s}=useThemeStyles(styles);return <Text style={s.copy}>{children}</Text>}
function Status<T>({d}:{d:Desk<T>}){const {palette,s}=useThemeStyles(styles);return <>{d.busy&&<ActivityIndicator color={palette.accentOnSurface}/>}{d.error?<Text style={s.error} accessibilityRole="alert">{d.error}</Text>:null}{d.note?<Copy>{d.note}</Copy>:null}{d.review&&<View style={s.record}><Text style={s.title}>Review change</Text><Copy>{d.review.label}</Copy><Action label="Confirm change" disabled={d.busy} onPress={()=>void d.confirm()}/><Action label="Cancel change" secondary disabled={d.busy} onPress={d.cancel}/></View>}<Action label="Refresh saved records" secondary disabled={d.busy||!!d.review} onPress={()=>void d.refresh()}/></>}
function Field({label,value,set,disabled,maxLength,numeric=false}:{label:string;value:string;set:(v:string)=>void;disabled:boolean;maxLength:number;numeric?:boolean}){const {s,palette}=useThemeStyles(styles);return <View style={s.group}><Text style={s.copy}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={set} editable={!disabled} maxLength={maxLength} keyboardType={numeric?'decimal-pad':'default'} autoCorrect={false} placeholderTextColor={palette.muted} style={s.field}/></View>}
type Summary={room:api.Room;games:SavedGame[]|null;balance:PersonalClubBalance|null};
function MyClubs({memberId,openClub,openPayments,disabled}:{memberId:string;openClub:(id:string)=>void;openPayments:(id:string)=>void;disabled:boolean}){
 const {s}=useThemeStyles(styles);
 const d=useDesk(async()=>{
  const session=await api.getSession();if(!session)throw Error('Restore your signed-in account.');
  const membership=async()=>{const [after,latest]=await Promise.all([api.getMe(),api.getRooms()]);if(after.id!==memberId||await api.getSession()!==session)throw Error('The current account changed.');return activeClubs(latest)};
  return readApprovedClubSummaries<api.Room,Summary>(membership,async room=>{
   const scope={roomId:room.id,memberId,manager:false};await access(scope);const games=checkedGames(await api.getGames(room.id),room.id);let balance:PersonalClubBalance|null=null;
   try{const [history,ledger,leaders]=await Promise.all([api.getNativeHistory(room.id),api.getRoomLedger(room.id),api.getLeaders(room.id)]);balance=personalLedger(room.id,memberId,history,games,ledger,leaders)}catch{}
   await access(scope);return {room,games:games.filter(g=>['scheduled','lobby','active'].includes(g.status)).sort((a,b)=>a.scheduled_at-b.scheduled_at),balance};
  },room=>({room,games:null,balance:null}));
 },undefined,true);
 const rows=d.busy||disabled?null:d.data,total=rows?consolidatedPersonalClubBalance(rows.map(r=>r.balance)):null;
 const describe=(b:PersonalClubBalance)=>'To pay '+currency(b.payable)+' · To receive '+currency(b.receivable)+' · Awaiting confirmation '+currency(b.awaiting)+' · Reported not received '+currency(b.disputed)+' (included in due amounts)';
 return <><Copy>Your own saved payment records only. Amounts awaiting receipt are shown separately. No cross-club netting or funds movement.</Copy><Status d={d}/>{rows&&<><Text style={s.title}>{rows.length} approved clubs</Text>{rows.length===0?<Copy>No verified active club memberships.</Copy>:total?<Copy>{describe(total)}</Copy>:<Text style={s.error}>Some payment evidence is unavailable. Combined totals withheld.</Text>}{rows.map(r=><NativeClubOverviewCard key={r.room.id} name={r.room.name} role={r.room.role==='host'?'Host':r.room.role==='cohost'?'Co-host':'Player'} next={r.games===null?'Schedule unavailable':r.games.length?r.games.length+' current sessions · '+savedDate(r.games[0].scheduled_at):'No current sessions'} balances={r.balance?{payable:r.balance.payable,receivable:r.balance.receivable,confirmation:r.balance.awaiting}:null} disabled={d.busy||disabled} clubLabel={'Open club '+r.room.name} paymentLabel={'Open my payments for '+r.room.name} onClub={()=>openClub(r.room.id)} onPayments={()=>openPayments(r.room.id)}>{r.balance&&<><Copy>Reported not received: {currency(r.balance.disputed)} (included in due amounts)</Copy><Copy>Reported sent, awaiting receipt: {currency(r.balance.confirmationPay)} · Incoming, awaiting your confirmation: {currency(r.balance.confirmationReceive)}</Copy></>}</NativeClubOverviewCard>)}</>}</>
}
function Expenses({scope}:{scope:Scope}){
 const {s}=useThemeStyles(styles),d=useDesk(()=>api.getNativeExpenses(scope.roomId).then(v=>checkedExpenses(v,scope.roomId)),scope);
 const [description,setDescription]=useState(''),[amount,setAmount]=useState(''),[notes,setNotes]=useState(''),[category,setCategory]=useState<Category>('food'),[payer,setPayer]=useState(''),[ids,setIds]=useState<string[]>([]);
 const name=(id:string)=>d.data?.members.find(m=>m.user_id===id)?.display_name||'Former or unavailable member';
 function create(){try{
  if(!d.data)return;const body:ExpenseProposal={title:description.trim(),category,amount_cents:expenseAmount(amount),paid_by_user_id:payer,member_ids:[...ids],notes:notes.trim()||undefined},shares=verifiedProposal(body,d.data.members);
  d.prepare(body.title+' · '+currency(body.amount_cents)+' · payer '+name(payer)+' · '+shares.map(x=>name(x.user_id)+': '+currency(x.share_cents)).join('; ')+'. Consent proposal only.',true,async fresh=>{
   verifiedProposal(body,fresh.members);const ack=await api.proposeNativeExpense(scope.roomId,body);if(ack.ok!==true||!ack.id)throw Error('Proposal not acknowledged.');
   return after=>verifyProposalSaved(after,scope.roomId,scope.memberId,ack.id,body);
  })
 }catch(e){d.fail(message(e))}}
 function respond(item:ClubSharedExpense,action:'accepted'|'declined'|'cancel'){
  const share=item.shares.find(x=>x.user_id===scope.memberId);
  d.prepare(action==='cancel'?'Cancel '+item.title+'? No poker records change.':(action==='accepted'?'Accept':'Decline')+' your '+currency(share?.share_cents)+' proposal? No funds move.',action==='cancel',async fresh=>{
   const old=fresh.expenses.find(e=>e.id===item.id);if(!old||old.status!=='proposed'||!equal(old,item))throw Error('Proposal changed. Refresh first.');
   if(action==='cancel'){const ack=await api.cancelNativeExpense(scope.roomId,item.id);if(ack.ok!==true)throw Error('Cancellation not acknowledged.');return after=>after.expenses.some(x=>x.id===item.id&&x.status==='cancelled'&&x.amount_cents===item.amount_cents)}
   if(!share||share.status!=='proposed')throw Error('This share is not awaiting your response.');const ack=await api.respondNativeExpense(scope.roomId,item.id,action);if(ack.ok!==true||ack.status!==action)throw Error('Response not acknowledged.');return after=>after.expenses.some(x=>x.id===item.id&&x.amount_cents===item.amount_cents&&x.shares.some(y=>y.user_id===scope.memberId&&y.share_cents===share.share_cents&&y.status===action));
  })
 }
 return <><Copy>Food, venue and supplies proposals are separate from poker balances. Accepting a share does not move funds or confirm payment.</Copy><Status d={d}/>{d.data?.expenses.length===0&&<Copy>No saved proposals.</Copy>}{d.data?.expenses.map(e=><View key={e.id} style={s.record}><Text style={s.title}>{e.title} · {currency(e.amount_cents)}</Text><Copy>{e.category} · {e.status} · Paid by {name(e.paid_by_user_id)}</Copy>{e.notes?<Copy>{e.notes}</Copy>:null}{e.shares.map(x=><Copy key={x.user_id}>{name(x.user_id)}{x.user_id===scope.memberId?' · You':''}: {currency(x.share_cents)} · {x.status}</Copy>)}{e.status==='proposed'&&<>{e.shares.some(x=>x.user_id===scope.memberId&&x.status==='proposed')&&<><Action label="Accept my share" disabled={d.blocked} onPress={()=>respond(e,'accepted')}/><Action label="Decline my share" secondary disabled={d.blocked} onPress={()=>respond(e,'declined')}/></>}{scope.manager&&<Action label="Cancel proposal" secondary disabled={d.blocked} onPress={()=>respond(e,'cancel')}/>}</>}</View>)}{scope.manager&&d.data&&<View style={s.record}><Text style={s.title}>New shared expense</Text><Field label="Expense description" value={description} set={setDescription} disabled={d.blocked} maxLength={100}/><Field label="Total AUD" value={amount} set={setAmount} disabled={d.blocked} maxLength={9} numeric/><Copy>Category: {category}</Copy><View style={s.wrap}>{categories.map(c=><Action key={c} label={c===category?c+' · Selected':c} secondary={c!==category} disabled={d.blocked} onPress={()=>setCategory(c)}/>)}</View><Field label="Food order or venue notes" value={notes} set={setNotes} disabled={d.blocked} maxLength={240}/><Copy>Approved payer: {payer?name(payer):'Choose a member'}</Copy>{d.data.members.map(m=><Action key={m.user_id} label={'Payer: '+m.display_name+(payer===m.user_id?' · Selected':'')} secondary={payer!==m.user_id} disabled={d.blocked} onPress={()=>setPayer(m.user_id)}/>)}<Copy>Participants ({ids.length} selected)</Copy>{d.data.members.map(m=><Action key={m.user_id} label={(ids.includes(m.user_id)?'Remove ':'Include ')+m.display_name} secondary={!ids.includes(m.user_id)} disabled={d.blocked||ids.length===15&&!ids.includes(m.user_id)} onPress={()=>setIds(old=>old.includes(m.user_id)?old.filter(x=>x!==m.user_id):[...old,m.user_id])}/>)}<Action label="Review expense proposal" disabled={d.blocked} onPress={create}/></View>}</>
}
async function records(scope:Scope){
 await access(scope);const [games,leaders]=await Promise.all([api.getGames(scope.roomId),api.getLeaders(scope.roomId)]),p=linkedPlan(scope.roomId,scope.memberId,games,leaders),details:SavedDetail[]=[];
 for(let i=0;i<p.wanted.length;i+=4)details.push(...await Promise.all(p.wanted.slice(i,i+4).map(g=>api.getSavedGame(g.id))));
 const rows=personalRows(scope.roomId,scope.memberId,games,leaders,details);await access(scope);return rows;
}
function Records({scope}:{scope:Scope}){
 const {s}=useThemeStyles(styles),d=useDesk(()=>records(scope),scope),[review,setReview]=useState(false),[sharing,setSharing]=useState(false),[error,setError]=useState('');const alive=useRef(false),lock=useRef(false);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const grouped=recordGroups(d.data||[]);
 async function share(){if(!review||!d.data||lock.current)return;lock.current=true;setSharing(true);setError('');try{const fresh=await records(scope);if(!equal(fresh,d.data))throw Error('Records changed. Refresh before sharing.');if(alive.current){await Share.share({message:personalCsv(fresh),title:'PKR personal recorded results (CSV text)'});if(alive.current)setReview(false)}}catch(e){if(alive.current)setError(message(e))}finally{lock.current=false;if(alive.current)setSharing(false)}}
 return <><Copy>Monthly and annual personal results from linked saved games. Incomplete evidence is withheld, not treated as zero.</Copy><Status d={d}/>{d.data&&<>{grouped.years.map(y=><View key={y.period} style={s.record}><Text style={s.title}>{y.period}: {currency(y.net,true)}</Text><Copy>{y.count} saved sessions</Copy>{grouped.months.filter(m=>m.period.startsWith(y.period)).map(m=><Copy key={m.period}>{m.period} · {m.count} sessions · {currency(m.net,true)}</Copy>)}</View>)}{d.data.length===0&&<Copy>No linked personal records.</Copy>}{review?<><Copy>Share CSV text containing your own dates and recorded amounts only. Choose the destination yourself; nothing is sent automatically.</Copy><Action label="Confirm share CSV text" disabled={sharing||d.busy} onPress={()=>void share()}/><Action label="Cancel export" secondary disabled={sharing} onPress={()=>setReview(false)}/></>:<Action label="Review personal CSV text" disabled={d.blocked||!d.data.length} onPress={()=>setReview(true)}/>}</>}{error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</>
}
const mealOptions=['standard','vegetarian','none',null] as const;
const mealLabel=(v:ClubMealChoice|null)=>v==='standard'?'Standard meal':v==='vegetarian'?'Vegetarian meal':v==='none'?'No meal':'No preference recorded';
function verifyCoordination(value:ClubCoordination,scope:Scope){
 const id=(s:unknown)=>typeof s==='string'&&s.length>0&&s.length<=128;
 const plain=(s:unknown,min:number,max:number)=>typeof s==='string'&&s.trim().length>=min&&s.length<=max&&!/[\u0000-\u001f<>]/.test(s);
 if(!value||value.event_id!==scope.roomId||value.member_id!==scope.memberId||typeof value.manager!=='boolean'||value.manager&&!scope.manager||!Array.isArray(value.announcements)||!Array.isArray(value.meals)||value.announcements.length>50||value.meals.length>50)throw Error('Club coordination records could not be verified.');
 if(value.announcements.some(a=>!a||!id(a.id)||a.event_id!==scope.roomId||!plain(a.title,3,80)||!plain(a.message,3,500)||!Number.isSafeInteger(a.created_at)||a.created_at<0)||new Set(value.announcements.map(a=>a.id)).size!==value.announcements.length)throw Error('Saved announcements could not be verified.');
 if(value.meals.some(g=>!g||!id(g.id)||g.event_id!==scope.roomId||!Number.isSafeInteger(g.scheduled_at)||g.scheduled_at<0||g.scheduled_at>253402300799||!mealOptions.includes(g.my_choice)||(g.location!==null&&typeof g.location!=='string')||(value.manager?(!g.counts||![g.counts.standard,g.counts.vegetarian,g.counts.none].every(n=>Number.isSafeInteger(n)&&n>=0)):g.counts!==undefined))||new Set(value.meals.map(g=>g.id)).size!==value.meals.length)throw Error('Saved catering records could not be verified.');
 return value;
}

function Coordination({scope}:{scope:Scope}){
 const {s}=useThemeStyles(styles),d=useDesk(async()=>verifyCoordination(await api.getClubCoordination(scope.roomId),scope),scope);
 const [title,setTitle]=useState(''),[body,setBody]=useState('');
 
 function publish(){
  const t=title.trim(),m=body.trim();
  if(t.length<3||t.length>80||m.length<3||m.length>500||/[\u0000-\u001f<>]/.test(t+m)){d.fail('Enter a plain-text title and message.');return}
  d.prepare('Publish "'+t+'" to approved club members?',true,async fresh=>{
   if(!fresh.manager||fresh.announcements.some(a=>a.title===t&&a.message===m))throw Error('Announcement already exists or host access changed.');
   const r=await api.publishClubAnnouncement(scope.roomId,t,m);if(r.ok!==true||!r.id)throw Error('Announcement not acknowledged.');
   return after=>after.announcements.some(a=>a.id===r.id&&a.title===t&&a.message===m);
  });
 }
 function withdraw(a:ClubAnnouncement){
  d.prepare('Withdraw "'+a.title+'"?',true,async fresh=>{
   if(!fresh.manager||!fresh.announcements.some(x=>equal(x,a)))throw Error('Announcement changed.');
   const r=await api.withdrawClubAnnouncement(scope.roomId,a.id);if(!r.ok||r.id!==a.id)throw Error('Withdrawal not acknowledged.');
   return after=>!after.announcements.some(x=>x.id===a.id);
  });
 }
 function choose(g:ClubMeal,choice:ClubMealChoice|null){
  if(g.my_choice===choice)return;
  d.prepare('Save '+mealLabel(choice).toLowerCase()+' for '+savedDate(g.scheduled_at)+'?',false,async fresh=>{
   const row=fresh.meals.find(x=>x.id===g.id);if(!row||row.my_choice!==g.my_choice||row.scheduled_at!==g.scheduled_at)throw Error('Saved game or choice changed.');
   const r=await api.saveClubMeal(scope.roomId,g.id,choice,g.my_choice);if(r.ok!==true||r.game_id!==g.id||r.choice!==choice)throw Error('Meal choice not acknowledged.');
   return after=>after.meals.some(x=>x.id===g.id&&x.my_choice===choice);
  });
 }

 return <><Copy>Private club messages and optional meal planning. No RSVP, order, payment or gameplay change is made.</Copy><Status d={d}/>{d.data&&<><Text style={s.title}>Club announcements</Text>{!d.data.announcements.length&&<Copy>No active announcements.</Copy>}{d.data.announcements.map(a=><View key={a.id} style={s.record}><Text style={s.title}>{a.title}</Text><Copy>{a.message}</Copy>{scope.manager&&d.data?.manager&&<Action label="Withdraw" secondary disabled={d.blocked} onPress={()=>withdraw(a)}/>}</View>)}{scope.manager&&d.data.manager&&<><Field label="Announcement title" value={title} set={setTitle} disabled={d.blocked} maxLength={80}/><Field label="Announcement message" value={body} set={setBody} disabled={d.blocked} maxLength={500}/><Action label="Review announcement" disabled={d.blocked} onPress={publish}/></>}<Text style={s.title}>Game-night catering</Text><Copy>Hosts see aggregate counts, not other members' individual choices. This is not an allergy or safety confirmation; discuss dietary needs privately with your host.</Copy>{!d.data.meals.length&&<Copy>No upcoming sessions accepting meal preferences.</Copy>}{d.data.meals.map(g=><View key={g.id} style={s.record}><Text style={s.title}>{savedDate(g.scheduled_at)} · {g.location||'Venue to be confirmed'}</Text><Copy>My preference: {mealLabel(g.my_choice)}</Copy>{g.counts&&<Copy>Club totals: {g.counts.standard} standard · {g.counts.vegetarian} vegetarian · {g.counts.none} no meal</Copy>}{mealOptions.map(v=><Action key={v??'unset'} label={v===null?'Clear my choice':mealLabel(v)} secondary disabled={d.blocked||v===g.my_choice} onPress={()=>choose(g,v)}/>)}</View>)}</>}</>;
}
function Companion({scope}:{scope:Scope}){
 const {s}=useThemeStyles(styles),d=useDesk(async()=>checkedGames(await api.getGames(scope.roomId),scope.roomId).filter(g=>g.status==='scheduled'||g.status==='lobby').sort((a,b)=>a.scheduled_at-b.scheduled_at),scope),[selected,setSelected]=useState('');
 const game=d.data?.find(g=>g.id===selected)||d.data?.[0];
 return <><Copy>Private read-only display. No player names, financial amounts, gameplay controls or public sharing.</Copy><Status d={d}/>{d.data&&<><View style={s.display}><Text style={s.displayTitle}>{game?'Game night':'No scheduled session'}</Text>{game&&<><Text style={s.displayText}>{savedDate(game.scheduled_at)}</Text><Text style={s.displayText}>{game.location||'Venue to be confirmed'}</Text><Copy>{game.status==='lobby'?'Lobby':'Scheduled'} · {Number.isSafeInteger(game.seats)&&game.seats>0?game.seats+' seats':'Capacity unavailable'}</Copy></>}</View>{d.data.length>1&&d.data.map(g=><Action key={g.id} label={savedDate(g.scheduled_at)} secondary={g.id!==game?.id} onPress={()=>setSelected(g.id)}/>)}</>}</>
}
function Support(){
 const {s}=useThemeStyles(styles),{width,height}=useWindowDimensions(),[details,setDetails]=useState(''),[error,setError]=useState('');
 async function open(url:string){try{await Linking.openURL(url)}catch(e){setError(message(e))}}
 return <><Copy>Recover your original account rather than creating a duplicate. Reconnect and check saved records before retrying an uncertain change. Complete pending gameplay changes before signing out.</Copy><Action label="Installation guide" secondary onPress={()=>void open(api.nativeWebOrigin+'/install')}/><Action label="Account support" secondary onPress={()=>void open(api.nativeWebOrigin+'/support')}/><Action label="Contact support" secondary onPress={()=>void open('mailto:support@mypkr.app?subject=PKR%20support')}/><Copy>Optional technical details exclude account, club, record and credential information.</Copy><Action label="Prepare support details" secondary onPress={()=>setDetails(['PKR native',Platform.OS+' '+String(Platform.Version),'Viewport: '+Math.round(width)+' × '+Math.round(height),'Environment: '+api.nativeEnvironment,'Time: '+new Date().toISOString()].join('\n'))}/>{details&&<><Text selectable style={s.copy}>{details}</Text><Action label="Share reviewed support details" onPress={()=>void Share.share({message:details}).catch(e=>setError(message(e)))}/></>}{error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}</>
}
export function NativeClubExperience({room,memberId,mode,disabled,openClub,openPayments}:{room?:api.Room;memberId:string;mode:Mode;disabled:boolean;openClub:(id:string)=>void;openPayments:(id:string)=>void}){
 const [tool,setTool]=useState<Tool|null>(null);
 const coordinationEnabled=useHostFeature(room?.id||'',memberId,'coordination');
 useEffect(()=>{if(tool==='coordination'&&!coordinationEnabled)setTool(null)},[coordinationEnabled,tool]);
 const options:Tool[]=mode==='home'?['clubs','expenses','display',...(coordinationEnabled?['coordination' as const]:[])]:mode==='payments'?['clubs','expenses']:mode==='results'?['records']:room?['clubs','records','support']:['support'];
 const scope:Scope={roomId:room?.id||'',memberId,manager:room?.role==='host'||room?.role==='cohost'};
 return <Panel title={tool?title[tool]:'Club tools'} kicker="PRIVATE WORKSPACE">{tool?<><Action label="Back to club tools" secondary onPress={()=>setTool(null)}/>{tool==='clubs'?<MyClubs key={memberId} memberId={memberId} disabled={disabled} openClub={id=>{setTool(null);openClub(id)}} openPayments={id=>{setTool(null);openPayments(id)}}/>:tool==='support'?<Support/>:!room?<Copy>Select an approved club first.</Copy>:tool==='expenses'?<Expenses scope={scope}/>:tool==='records'?<Records scope={scope}/>:tool==='coordination'?<Coordination scope={scope}/>:<Companion scope={scope}/>}</>:options.map(v=><Action key={v} label={title[v]} secondary disabled={disabled} onPress={()=>setTool(v)}/>)}</Panel>
}
const styles=(p:Palette)=>StyleSheet.create({copy:{color:p.muted,fontSize:13,lineHeight:19},title:{color:p.ink,fontWeight:'700',fontSize:16},error:{color:p.negative,fontSize:13,lineHeight:19},group:{gap:5},field:{minHeight:44,borderColor:p.line,borderWidth:1,borderRadius:8,backgroundColor:p.raised,color:p.ink,padding:10,fontSize:16},record:{borderWidth:1,borderColor:p.line,borderRadius:10,padding:12,gap:9},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},display:{borderWidth:1,borderColor:p.line,borderRadius:15,backgroundColor:p.raised,minHeight:260,justifyContent:'center',alignItems:'center',padding:20,gap:16},displayTitle:{fontSize:36,color:p.ink,fontWeight:'700',textAlign:'center'},displayText:{fontSize:18,color:p.ink,textAlign:'center'}});
