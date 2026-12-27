import {useTheme,useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {MemberCard} from './MemberCard';
import {UnconfirmedWrite} from './settlement-review';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,Linking,Pressable,StyleSheet,Text,View} from 'react-native';
import {getGames,getSavedGame,getLeaders,getRoomLedger,getRoomDetail,getSettlementControl,respondToPayment,nativeWebOrigin,nativeEnvironment} from './api';
import type {Room,RoomMember} from './api';
import {verifyPaymentUpdate,currency,isCents,savedDate,verifyGames,verifyDetail,personalGames,personalResult,personalLedger,paymentStatus,paymentAction} from './records';
import type {SavedGame,SavedDetail,SavedPlayer,Leader,PaymentAction} from './records';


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
const errorText=(e:unknown)=>e instanceof Error?e.message:'Could not verify the saved records.';

export async function openWebWorkspace(roomId:string,gameId?:string){
 // No bearer token, invitation or transfer code is ever appended. The website
 // independently authenticates the user and enforces the room's permissions.
 if(nativeEnvironment==='unconfigured'){Alert.alert('PKR is not configured','Use an approved native build.');return;}
 const url=nativeWebOrigin+(gameId?'/games/'+encodeURIComponent(gameId)+'/play':'/events/'+encodeURIComponent(roomId));
 try{await Linking.openURL(url)}catch{Alert.alert('Could not open PKR','Open mypkr.app in your browser and sign in there.')}
}

export function ResultsWorkspace({roomId,memberId,refreshKey,player,initialGameId=''}:{player?:string;roomId:string;memberId:string;refreshKey:number;initialGameId?:string}){
 const {s,palette}=useThemeStyles(styles);

 const [mode,setMode]=useState<'my'|'club'>(initialGameId?'club':'my'),[limit,setLimit]=useState(5),[reload,setReload]=useState(0),[clubLimit,setClubLimit]=useState(20);
 const [state,setState]=useState<{games:SavedGame[];leaders:Leader[];personal:{game:SavedGame;player:SavedPlayer}[];missing:number}|null>(null);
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
      const selection=personalGames(self[0],memberId,games,roomId,limit);missing=selection.missing;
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
 },[roomId,memberId,mode,limit,reload,refreshKey]);
 useEffect(()=>{
  let active=true;setDetail(null);setDetailError('');
  if(!detailId)return;
  getSavedGame(detailId).then(d=>verifyDetail(d,roomId,detailId)).then(d=>{if(active)setDetail(d)}).catch(e=>{if(active)setDetailError(errorText(e))});
  return()=>{active=false};
 },[roomId,detailId,reload,refreshKey]);
 function changeMode(value:'my'|'club'){if(value===mode)return;setMode(value);setDetailId('');setDetail(null);setState(null);setLoading(true);}
 const net=state?.personal.reduce((sum,r)=>sum+(r.player.net as number),0);
 const verified=!!state&&!historyError&&!state.missing&&state.personal.length>0;
 const financialTotal=(key:'buy_in_total'|'cashout')=>{if(!verified||!state||state.personal.some(r=>!isCents(r.player[key])))return '—';const amount=state.personal.reduce((n,r)=>n+(r.player[key] as number),0);return isCents(amount)?currency(amount):'—';};
 return <>
  <Panel title={player?player+' · results':'Saved game results'} kicker="RESULTS">
   <Small>Verified results from your club. Select a saved game to inspect the original amounts.</Small>
   <View style={s.wrap}>{(['my','club'] as const).map(m=><Pressable key={m} accessibilityRole="button" accessibilityState={{selected:mode===m}} onPress={()=>changeMode(m)} style={[s.pill,mode===m?s.selected:null]}><Text style={[s.pillText,mode===m?s.selectedText:null]}>{m==='my'?(player?'Player history':'My performance'):'Club results'}</Text></Pressable>)}</View>
   {mode==='my'&&<View style={s.wrap}>{[5,10,20].map(n=><Pressable key={n} accessibilityRole="button" accessibilityState={{selected:limit===n}} onPress={()=>{if(limit!==n){setState(null);setLoading(true);setLimit(n);setDetailId('');}}} style={[s.pill,limit===n?s.selected:null]}><Text style={[s.pillText,limit===n?s.selectedText:null]}>Last {n}</Text></Pressable>)}</View>}
   {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:state&&<>
    {mode==='my'&&<>
     {!!historyError&&<Small>{historyError}</Small>}
     {state.missing>0&&<Text accessibilityRole="alert" style={s.errorText}>{state.missing} linked game(s) could not be verified. The combined result is withheld.</Text>}
     <View style={s.stats}><Stat label="Verified games" value={String(state.personal.length)}/><Stat label="Recorded net" value={!historyError&&!state.missing&&state.personal.length&&isCents(net)?currency(net,true):'—'}/></View>
     <View style={s.stats}><Stat label="Recorded buy-ins" value={financialTotal('buy_in_total')}/><Stat label="Recorded cash-outs" value={financialTotal('cashout')}/><Stat label="Profitable games" value={verified?String(state.personal.filter(r=>(r.player.net as number)>0).length):'—'}/><Stat label="Average per game" value={verified&&isCents(net)?currency(Math.round(net/state.personal.length),true):'—'}/></View>
     {state.personal.map(r=><Pressable key={r.game.id} accessibilityRole="button" onPress={()=>setDetailId(r.game.id)} style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{savedDate(r.game.scheduled_at)}</Text><Small>{r.game.location||'Venue not recorded'}</Small></View><Amount value={r.player.net} sign/></Pressable>)}
     {!state.personal.length&&!historyError&&<Small>No verified results in this selection.</Small>}
     <Small>Only account-linked saved records are counted. No automatic name matching.</Small>
    </>}
    {mode==='club'&&(state.games.length?state.games.slice(0,clubLimit).map(g=><Pressable key={g.id} accessibilityRole="button" onPress={()=>setDetailId(g.id)} style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{savedDate(g.scheduled_at)}</Text><Small>{g.location||'Venue not recorded'}{g.historical_import?' · Imported history':''}</Small></View><Text style={s.link}>View ›</Text></Pressable>):<Small>No completed games yet.</Small>)}
    {mode==='club'&&state.games.length>clubLimit&&<Action label="Show more saved games" secondary onPress={()=>setClubLimit(v=>v+20)}/>}
   </>}
  </Panel>
  {!!detailId&&<Panel title={detail?savedDate(detail.scheduled_at):'Game details'} kicker="SAVED RECORD">
   <Action label="Close details" onPress={()=>{setDetailId('');setDetail(null);setDetailError('')}} secondary/>
   {detailError?<Failure message={detailError} retry={()=>setReload(x=>x+1)}/>:!detail?<Spinner/>:<>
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
 return <Panel title="My payment records" kicker="PAYMENTS">
  <Small>Only transfers recorded against your verified account are included. The host must start settlement before confirmations are available. PKR does not send money.</Small>
  {loading?<Spinner/>:error?<Failure message={error} retry={()=>setReload(n=>n+1)}/>:data&&<>
   <View style={s.stats}><Stat label="Recorded to pay" value={currency(data.payable)}/><Stat label="Recorded to receive" value={currency(data.receivable)}/></View>
   <Stat label="Awaiting receipt confirmation" value={currency(data.awaiting)}/>
   {!!(data.historicalGames||data.unverified)&&<Text style={s.notice}>Historical payment evidence is unverified for {data.historicalGames} imported game(s) and {data.unverified} legacy transfer(s). Those amounts are excluded from totals.</Text>}
   <View style={s.wrap}>{(['open','all'] as const).map(f=><Pressable key={f} accessibilityRole="button" accessibilityState={{selected:filter===f}} style={[s.pill,filter===f?s.selected:null]} onPress={()=>setFilter(f)}><Text style={[s.pillText,filter===f?s.selectedText:null]}>{f==='open'?'Outstanding / unverified':'All recorded'}</Text></Pressable>)}</View>
   {!visible.length&&<Small>No matching recorded transfers for this account. This does not establish that all historical games were paid.</Small>}
   {visible.map(row=><View style={s.transfer} key={row.transfer.id}>
    <View style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{row.direction==='pay'?'To ':'From '}{row.counterparty}</Text><Small>{savedDate(row.game.scheduled_at)}</Small></View><Text style={[s.amount,{color:row.direction==='pay'?palette.negative:palette.positive}]}>{currency(row.transfer.amount)}</Text></View>
    <Text style={s.status}>{paymentStatus(row.transfer.status)}</Text>
    {paymentAction(row.transfer,memberId,true).map(a=><Action key={a} secondary disabled={busy} label={a==='sent'?'Mark as already sent':a==='received'?'Confirm received':'Report not received'} onPress={()=>confirm(row,a)}/>)}
   </View>)}
   {!!notice&&<Text accessibilityRole="alert" style={s.notice}>{notice}</Text>}
   <Action label="Refresh payment records" secondary disabled={busy} onPress={()=>setReload(n=>n+1)}/>
  </>}
 </Panel>;
}

export function ClubWorkspace({room,refreshKey,viewer,section='all'}:{viewer:string;room:Room;refreshKey:number;section?:'players'|'standings'|'all'}){
 const {s,palette}=useThemeStyles(styles);

 const [focus,setFocus]=useState(''),[leaderFocus,setLeaderFocus]=useState('');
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
 return <>
  {showPlayers&&<Panel title={room.name} kicker="CLUB DIRECTORY">
   <Small>Approved members of your poker club. Open a profile to review its permitted details.</Small>
   {error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!members?<Spinner/>:members.map(m=><View key={m.id}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:focus===m.id}} onPress={()=>setFocus(focus===m.id?'':m.id)} style={s.row}>
     <Text style={[s.rowTitle,s.grow]}>{m.name}</Text><Text style={s.status}>{m.role==='host'?'Host':m.role==='cohost'?'Co-host':'Member'} {focus===m.id?'−':'›'}</Text>
    </Pressable>
    {focus===m.id&&<MemberCard member={m} room={room} viewer={viewer} refreshKey={refreshKey}/>}
   </View>)}
  </Panel>}
  {showStandings&&<Panel title="Club standings" kicker="RECORDED RESULTS">
   {error?<Failure message={error} retry={()=>setReload(x=>x+1)}/>:!leaders?<Spinner/>:!leaders.length?<Small>No verified standings to show.</Small>:leaders.map((l,i)=><View key={l.user_id}><Pressable style={s.row} accessibilityRole="button" accessibilityState={{expanded:leaderFocus===l.user_id}} onPress={()=>setLeaderFocus(leaderFocus===l.user_id?'':l.user_id)}><View style={s.rank}><Text style={s.rankText}>{i+1}</Text></View><View style={s.grow}><Text style={s.rowTitle}>{l.display_name}</Text><Small>{l.games_played} recorded game(s) · View profile</Small></View><Amount value={l.total_net} sign/></Pressable>{leaderFocus===l.user_id&&<ResultsWorkspace key={room.id+':'+l.user_id} roomId={room.id} memberId={l.user_id} refreshKey={refreshKey} player={l.display_name}/>}</View>)}
   <Small>Entries requiring identity review are excluded from this view. Historical results only.</Small>
  </Panel>}
  {section==='all'&&(room.role==='host'||room.role==='cohost')&&<Panel title="Host workspace">
   <Small>Native host controls include planning, hand records, the tournament clock and reviewed cash-game finalisation. Remaining advanced settings and settlement reviews are available in the existing browser console.</Small>
   <Action label="Open PKR host console ↗" onPress={()=>void openWebWorkspace(room.id)}/>
  </Panel>}
 </>;
}

const styles=(palette:Palette)=>StyleSheet.create({
 panel:{backgroundColor:palette.paper,borderColor:palette.line,borderWidth:1,borderRadius:20,padding:18,gap:12},
 kicker:{fontSize:11,fontWeight:'800',letterSpacing:1.4,color:palette.muted},
 heading:{fontSize:22,fontWeight:'800',color:palette.ink,letterSpacing:-0.4},
 muted:{fontSize:14,lineHeight:20,color:palette.muted,flexShrink:1},
 row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10,paddingVertical:11,borderBottomWidth:1,borderBottomColor:palette.line},
 rowTitle:{fontSize:15,fontWeight:'700',color:palette.ink,flexShrink:1},
 grow:{flex:1,minWidth:0,gap:4},
 amount:{fontSize:17,fontWeight:'800',color:palette.ink,fontVariant:['tabular-nums'],flexShrink:1,textAlign:'right'},
 stats:{flexDirection:'row',flexWrap:'wrap',gap:8},
 stat:{flex:1,minWidth:95,backgroundColor:palette.bg,padding:12,borderRadius:12,gap:5},
 statLabel:{fontSize:12,lineHeight:16,color:palette.muted,fontWeight:'600'},
 statValue:{fontSize:17,color:palette.ink,fontWeight:'800',fontVariant:['tabular-nums']},
 action:{minHeight:48,justifyContent:'center',alignItems:'center',padding:12,borderRadius:12,backgroundColor:palette.accent},
 actionText:{fontSize:15,fontWeight:'800',color:palette.accentText,textAlign:'center'},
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
 transfer:{borderWidth:1,borderColor:palette.line,borderRadius:14,padding:12,gap:10},
 notice:{backgroundColor:palette.soft,color:palette.ink,padding:12,borderRadius:10,fontSize:14,lineHeight:20},
 error:{backgroundColor:palette.soft,padding:12,borderRadius:12,gap:8},
 errorText:{fontSize:14,lineHeight:20,color:palette.negative},
 wait:{gap:8,alignItems:'center',padding:15},
 rank:{width:30,height:30,alignItems:'center',justifyContent:'center',borderRadius:9,backgroundColor:palette.bg},
 rankText:{color:palette.ink,fontWeight:'800',fontSize:13}
});
