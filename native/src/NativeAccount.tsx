import React,{useEffect,useRef,useState,type ReactNode} from 'react';
import {Image,Pressable,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {useThemeStyles} from './theme';
import type {Palette} from './theme-tokens';
import {referenceLayout} from './reference-presentation';
import {sharedLayoutName,sharedLayoutPreview,type SharedLayout} from './shared-layout-choice';
import {V5NativeIcon} from './V5Home';
import {Panel,Action} from './NativeWorkspace';
import {getGames,getLeaders,getSavedGame,getRoomLedger,type Player,type Room} from './api';
import {verifyGames,personalGamesForPeriod,personalResult,personalLedger,isCents,currency} from './records';
export type AccountView='my-profile'|'appearance'|'devices'|'notifications'|'profile'|'privacy'|'club'|'records'|'inbox';
export const accountSections=[{id:'my-profile',label:'My profile',icon:'users'},{id:'appearance',label:'Appearance',icon:'sun'},{id:'devices',label:'Security & devices',icon:'settings'},{id:'notifications',label:'Notifications',icon:'bell'},{id:'profile',label:'Subscription',icon:'wallet'},{id:'privacy',label:'Privacy & support',icon:'settings'},{id:'club',label:'Club settings',icon:'users'}] as const;
export function AccountPortrait({person,large=false}:{person:Player;large?:boolean}){
 const {s}=useThemeStyles(styles),[failed,setFailed]=useState(false);
 const size=large?68:50;useEffect(()=>setFailed(false),[person.avatar_url]);
 return <View style={[s.avatar,{width:size,height:size,borderRadius:size/2}]}><Text style={[s.avatarText,large&&{fontSize:22}]}>{person.name.trim().split(/\s+/).slice(0,2).map(n=>n[0]?.toUpperCase()).join('')||'PKR'}</Text>{person.avatar_url&&!failed&&<Image source={{uri:person.avatar_url}} onError={()=>setFailed(true)} style={{position:'absolute',width:size,height:size,borderRadius:size/2}}/>}</View>;
}
export function AccountHeading({title,caption}:{title:string;caption:string}){const {s}=useThemeStyles(styles);return <View style={s.heading}><Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text><Text style={s.caption}>{caption}</Text></View>}
export function AccountRow({title,caption,children}:{title:string;caption?:string;children?:ReactNode}){const {s}=useThemeStyles(styles);return <View style={s.row}><View style={s.grow}><Text style={s.rowTitle}>{title}</Text>{caption&&<Text style={s.caption}>{caption}</Text>}</View>{children}</View>}
export function AccountText({children}:{children:ReactNode}){const {s}=useThemeStyles(styles);return <Text style={s.caption}>{children}</Text>}
export function AccountChoice({title,caption,selected,disabled=false,onPress}:{title:string;caption?:string;selected:boolean;disabled?:boolean;onPress:()=>void}){const {s}=useThemeStyles(styles);return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress} style={[s.choice,selected&&s.choiceSelected,disabled&&s.disabled]}><Text style={s.rowTitle}>{title}</Text>{caption&&<Text style={s.caption}>{caption}</Text>}</Pressable>}
export function NativeSharedLayoutPreview({layout,proposed}:{layout:SharedLayout;proposed:boolean}){
 const {s,palette}=useThemeStyles(styles);
 return <View testID="native-shared-layout-preview" style={{padding:12,borderWidth:1,borderColor:palette.line,borderRadius:10,gap:8,minWidth:0}}>
  <Text accessibilityRole="header" style={s.rowTitle}>{proposed?'Unsaved preview: ':'Current layout: '}{sharedLayoutName(layout)}</Text>
  <Text style={s.caption}>Home section order{proposed?' · nothing has changed for members yet.':'.'}</Text>
  {sharedLayoutPreview(layout).map((label,i)=><View key={label} style={{flexDirection:'row',alignItems:'center',gap:10,minHeight:44}}><Text style={[s.rowTitle,{minWidth:22,textAlign:'center'}]}>{i+1}</Text><Text style={[s.caption,{flex:1,minWidth:0}]}>{label}</Text></View>)}
 </View>;
}
export function AccountLayout({person,room,view,busy,onSelect,onSupport,onSignOut,children}:{person:Player;room?:Room;view:AccountView;busy:boolean;onSelect:(v:AccountView)=>void;onSupport:()=>void;onSignOut:()=>void;children:ReactNode}){
 const {s,palette}=useThemeStyles(styles),{width,fontScale}=useWindowDimensions(),layout=referenceLayout(width),wide=!layout.mobile&&fontScale<1.4,active=view==='records'?'my-profile':view==='inbox'?'notifications':view,manager=room?.role==='host'||room?.role==='cohost';
 const [indexOpen,setIndexOpen]=useState(false);
 useEffect(()=>setIndexOpen(false),[view,person.id,room?.id]);
 function choose(v:AccountView){setIndexOpen(false);onSelect(v)}
 return <View testID="v5-native-account" style={[s.root,{gap:layout.gap}]}><View style={s.heading}><Text style={s.eyebrow}>YOUR PKR ACCOUNT</Text><Text accessibilityRole="header" style={[s.title,{fontSize:layout.titleSize,lineHeight:Math.ceil(layout.titleSize*1.12)}]}>Account & settings</Text><Text style={s.caption}>Your personal account, this device’s preferences and the selected club’s settings.</Text></View>{!wide&&<Action label={indexOpen?'Back to '+(accountSections.find(x=>x.id===active)?.label||'account'):'All account settings'} secondary disabled={busy} onPress={()=>setIndexOpen(v=>!v)}/>}<View style={[s.workspace,wide&&s.workspaceWide]}>
  {(wide||indexOpen)&&<View style={[s.index,wide&&{width:layout.accountIndex}]}>{wide&&<View style={s.identity}><AccountPortrait person={person}/><View style={s.grow}><Text style={s.rowTitle}>{person.name}</Text><Text style={s.caption}>Signed in</Text></View></View>}
   <View accessibilityLabel="Account sections" style={[s.nav,wide&&s.navWide]}>{accountSections.map(section=>{const current=active===section.id;return <Pressable key={section.id} accessibilityRole="tab" accessibilityState={{selected:current,disabled:busy}} disabled={busy} onPress={()=>choose(section.id)} style={[s.navButton,wide?s.navButtonWide:section.id==='club'?s.clubNav:s.navTile,current&&s.navSelected,busy&&s.disabled]}><V5NativeIcon name={section.icon} size={18} colour={current?palette.accentOnSurface:palette.muted}/><Text style={[s.navLabel,wide&&s.navLabelWide,current&&s.navLabelSelected]}>{section.id==='club'&&!manager?'My club':section.label}</Text>{wide&&<V5NativeIcon name="chevron" size={14}/>}</Pressable>})}</View>
   {view!=='devices'&&(view!=='my-profile'||indexOpen)&&<Pressable accessibilityRole="button" accessibilityLabel="Sign out" accessibilityState={{disabled:busy}} disabled={busy} onPress={onSignOut} style={[s.navButton,{alignItems:'flex-start',minHeight:48},busy&&s.disabled]}><Text style={{color:palette.negative,fontWeight:'600'}}>Sign out</Text></Pressable>}
   {wide&&<View style={s.help}><Text style={s.rowTitle}>Need help?</Text><AccountText>Account recovery and support.</AccountText><Action label="Open support" secondary onPress={onSupport}/></View>}
  </View>}{(wide||!indexOpen)&&<View style={[s.content,!wide&&{marginTop:4}]}>{children}</View>}
 </View></View>
}
export function AccountRecordSummary({room,person,refreshKey,onOpen}:{room:Room;person:Player;refreshKey:number;onOpen:(view:'overview'|'settlements')=>void}){
 const {s,palette}=useThemeStyles(styles);
 const [data,setData]=useState<{games:number|null;net:number|null;toPay:number|null;warning:string}|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;setData(null);setError('');
  void (async()=>{
   try{
    const [rawGames,leaders]=await Promise.all([getGames(room.id),getLeaders(room.id)]);
    if(!active)return;const games=verifyGames(rawGames,room.id).filter(g=>g.status==='settled'),matches=leaders.filter(l=>l.user_id===person.id);
    if(matches.length!==1)throw Error(matches.length?'Player identity requires host review.':'No linked settled results yet.');
    const self=matches[0],selection=personalGamesForPeriod(self,person.id,games,room.id,'all');let missing=selection.missing,net=0,count=0,positive=0;
    for(let i=0;i<selection.wanted.length;i+=4){
     const batch=selection.wanted.slice(i,i+4),result=await Promise.allSettled(batch.map(g=>getSavedGame(g.id)));
     if(!active)return;
     result.forEach((v,index)=>{try{if(v.status!=='fulfilled')throw Error();const p=personalResult(v.value,room.id,batch[index].id,selection.refs.get(batch[index].id));if(!isCents(p.net))throw Error();net+=p.net;count++;if(p.net>0)positive++}catch{missing++}});
    }
    const verified=!missing&&isCents(net)&&count===self.games_played&&net===self.total_net&&positive===self.games_won;
    let toPay:number|null=null,warning=verified?'':'Linked records could not be fully reconciled.';
    try{
     const ledger=await getRoomLedger(room.id),l=personalLedger(ledger,room.id,person.id),coverage=games.every(g=>ledger.games.some(entry=>entry.id===g.id)),alias=self.source_game_players?.some(r=>r.user_id!==person.id);
     const amount=l.items.filter(r=>r.direction==='pay'&&r.transfer.status!=='paid'&&r.transfer.status!=='legacy').reduce((n,r)=>n+r.transfer.amount,0);
     if(coverage&&!l.historicalGames&&!l.unverified&&!alias&&isCents(amount))toPay=amount;else warning=[warning,'Some settlement evidence is unverified.'].filter(Boolean).join(' ');
    }catch{warning=[warning,'Settlement totals could not be verified.'].filter(Boolean).join(' ')}
    if(active)setData({games:verified?count:null,net:verified?net:null,toPay,warning});
   }catch(e){if(active)setError(e instanceof Error?e.message:'Saved records unavailable.')}
  })();return()=>{active=false};
 },[room.id,person.id,refreshKey]);
 return <Panel title="My poker records"><AccountText>Open your verified game results and settlements.</AccountText><View style={s.metrics}>{[{label:'Games played',value:data?.games??'—'},{label:'Recorded net',value:data?.net==null?'—':currency(data.net,true),net:data?.net},{label:'To pay',value:data?.toPay==null?'—':currency(data.toPay)}].map((m,i)=><View key={m.label} style={[s.metric,i>0&&s.metricDivider]}><Text style={s.caption}>{m.label}</Text><Text style={[s.metricValue,m.net!=null&&{color:m.net>0?palette.positive:m.net<0?palette.negative:palette.ink}]}>{m.value}</Text></View>)}</View><AccountText>{error||data?.warning||(!data?'Checking linked saved records…':'Poker results and payment status are separate records.')}</AccountText><Action label="View my poker record" onPress={()=>onOpen('overview')}/><Action label="My settlements" secondary onPress={()=>onOpen('settlements')}/></Panel>
}
const styles=(p:Palette)=>StyleSheet.create({
 root:{gap:24,minWidth:0,width:'100%',maxWidth:1200,alignSelf:'center'},heading:{gap:5,minWidth:0},title:{fontSize:32,lineHeight:39,fontWeight:'700',letterSpacing:-1.4,color:p.ink},eyebrow:{fontSize:10,fontWeight:'700',letterSpacing:1.2,color:p.muted},sectionTitle:{fontSize:24,fontWeight:'700',letterSpacing:-.5,color:p.ink},caption:{fontSize:13,lineHeight:20,color:p.muted},workspace:{minWidth:0},workspaceWide:{flexDirection:'row',alignItems:'flex-start',gap:16},index:{gap:14,minWidth:0},identity:{flexDirection:'row',alignItems:'center',gap:10,paddingBottom:12,borderBottomWidth:1,borderColor:p.line},avatar:{backgroundColor:p.raised,borderColor:p.line,borderWidth:1,overflow:'hidden',justifyContent:'center',alignItems:'center'},avatarText:{fontSize:17,fontWeight:'700',color:p.ink},grow:{flex:1,minWidth:0,gap:4},nav:{flexDirection:'row',flexWrap:'wrap',gap:4,borderWidth:1,borderColor:p.line,borderRadius:11,backgroundColor:p.paper,padding:4},navWide:{flexDirection:'column',flexWrap:'nowrap',gap:3,borderWidth:0,backgroundColor:'transparent',padding:0},navButton:{minHeight:44,paddingVertical:9,paddingHorizontal:6,borderRadius:8,borderWidth:1,borderColor:p.line,alignItems:'center',justifyContent:'center',gap:4},navTile:{flexGrow:1,flexBasis:'30%',minHeight:44,borderColor:'transparent'},clubNav:{width:'100%',flexDirection:'row',minHeight:44,gap:10},navButtonWide:{width:'100%',flexDirection:'row',justifyContent:'flex-start',minHeight:47,paddingHorizontal:12,borderColor:'transparent',gap:10},navSelected:{backgroundColor:p.raised,borderColor:p.line},navLabel:{fontSize:11,textAlign:'center',fontWeight:'600',color:p.muted,flexShrink:1},navLabelWide:{fontSize:13,flex:1,textAlign:'left'},navLabelSelected:{color:p.selectedInk,fontWeight:'700'},disabled:{opacity:.55},help:{borderTopWidth:1,borderColor:p.line,paddingTop:12,gap:7},content:{flex:1,minWidth:0,gap:18},row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',paddingVertical:12,borderBottomWidth:1,borderColor:p.line,gap:12,minHeight:55},rowTitle:{fontSize:14,fontWeight:'600',color:p.ink},choice:{borderWidth:1,borderColor:p.line,borderRadius:9,padding:14,minHeight:65,backgroundColor:p.bg,gap:5,justifyContent:'center'},choiceSelected:{borderColor:p.accentOnSurface,backgroundColor:p.raised},metrics:{flexDirection:'row',gap:5},metric:{flex:1,minWidth:0,padding:5,gap:5},metricDivider:{borderLeftWidth:1,borderColor:p.line,paddingLeft:9},metricValue:{fontSize:19,fontWeight:'700',color:p.ink,fontVariant:['tabular-nums']}
});
