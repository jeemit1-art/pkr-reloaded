import React,{createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Image,Pressable,StyleSheet,Text,View,useColorScheme} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {brand,palettes,validAppearance,resolveAppearance,type Appearance,type Mode,type Palette} from './theme-tokens';
import {presentationPalette,isReferencePalette} from './reference-presentation';
import {applyReferenceFonts,useReferenceFonts} from './reference-fonts';
const KEY='pkr_native_appearance_v1';
type ContextValue={palette:Palette;mode:Mode;preference:Appearance;choose:(v:Appearance)=>void;ready:boolean;storageError:boolean;referenceFontsReady:boolean};
const ThemeContext=createContext<ContextValue>({palette:palettes.dark,mode:'dark',preference:'dark',choose:()=>{},ready:false,storageError:false,referenceFontsReady:false});
export function ThemeProvider({children}:React.PropsWithChildren){
 const [referenceFontsReady,fontError]=useReferenceFonts();
 const [preference,setPreference]=useState<Appearance>('dark'),[ready,setReady]=useState(false),[storageError,setStorageError]=useState(false);
 const changed=useRef(false),writes=useRef<Promise<unknown>>(Promise.resolve()),revision=useRef(0);
 const device=useColorScheme(),mode=resolveAppearance(preference,device);
 useEffect(()=>{let active=true;SecureStore.getItemAsync(KEY).then(v=>{if(active&&!changed.current&&validAppearance(v))setPreference(v)}).catch(()=>{if(active)setStorageError(true)}).finally(()=>{if(active)setReady(true)});return()=>{active=false}},[]);
 function choose(v:Appearance){
  changed.current=true;const current=++revision.current;setPreference(v);setStorageError(false);
  writes.current=writes.current.catch(()=>{}).then(async()=>{await SecureStore.setItemAsync(KEY,v);if(await SecureStore.getItemAsync(KEY)!==v)throw Error('Device preference not confirmed')}).catch(()=>{if(current===revision.current)setStorageError(true)});
 }
 return <ThemeContext.Provider value={{palette:palettes[mode],mode,preference,choose,ready,storageError,referenceFontsReady:referenceFontsReady&&!fontError}}>{children}</ThemeContext.Provider>;
}
export function useTheme(){return useContext(ThemeContext)}
// This provider keeps its identity when the scope changes. No additional
// appearance preference, component remount or game-state reset is introduced.
export function ReferencePresentation({enabled,children}:React.PropsWithChildren<{enabled:boolean}>){
 const inherited=useTheme();
 const value=useMemo(()=>({...inherited,palette:presentationPalette(inherited.mode,enabled)}),[inherited,enabled]);
 return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useThemeStyles<S>(factory:(p:Palette)=>S){const {palette,referenceFontsReady}=useTheme();const s=useMemo(()=>applyReferenceFonts(factory(palette),referenceFontsReady&&isReferencePalette(palette)),[factory,palette,referenceFontsReady]);return {palette,s}}
export function Wordmark({width=136,alwaysDark=false}:{width?:number;alwaysDark?:boolean}){
 const {mode,palette}=useTheme();
 const light=mode==='light'&&!alwaysDark;
 const reference=isReferencePalette(palette)&&!alwaysDark;
 return <Image accessible accessibilityLabel="PKR" accessibilityRole="image" resizeMode="contain" source={reference?require('../assets/reference-wordmark.png'):light?require('../assets/pkr-wordmark-light.png'):require('../assets/pkr-wordmark-dark.png')} style={{width,height:width*385/1110}}/>;
}
export function AppearanceControl(){
 const {palette,preference,choose,ready,storageError}=useTheme(),[open,setOpen]=useState(false);
 return <View style={{backgroundColor:palette.chrome,borderBottomWidth:1,borderBottomColor:palette.line,paddingHorizontal:14,paddingVertical:6,gap:8}}>
  <Pressable accessibilityRole="button" accessibilityLabel="Appearance settings" accessibilityState={{expanded:open}} onPress={()=>setOpen(v=>!v)} style={{minHeight:34,justifyContent:'center',alignItems:'flex-end'}}><Text style={{fontSize:13,fontWeight:'700',color:palette.chromeInk}}>Appearance · {preference==='system'?'Device':preference==='dark'?'Dark':'Light'} {open?'⌃':'⌄'}</Text></Pressable>
  {open&&<><View style={{flexDirection:'row',flexWrap:'wrap',gap:8,paddingBottom:8}}>{(['dark','light','system'] as const).map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:preference===v,disabled:!ready}} disabled={!ready} onPress={()=>choose(v)} style={{flex:1,minWidth:85,minHeight:46,borderRadius:10,borderWidth:1,borderColor:palette.line,backgroundColor:preference===v?palette.accent:palette.paper,alignItems:'center',justifyContent:'center'}}><Text style={{fontSize:14,fontWeight:'800',color:preference===v?palette.accentText:palette.ink}}>{v==='system'?'Follow device':v==='dark'?'Dark':'Light'}</Text></Pressable>)}</View>
   <Text style={{color:palette.chromeMuted,fontSize:12,paddingBottom:6}}>{storageError?'Appearance changed for this session; device storage could not be confirmed.':'Appearance is saved on this device. Your club and financial records are unchanged.'}</Text></>}
 </View>;
}
export function Hero({kicker,title,detail,role}:{kicker:string;title:string;detail?:string;role?:string}){
 return <View style={hero.card}>
  <View style={hero.top}><Text style={hero.kicker}>{kicker}</Text>{role&&<Text style={hero.role}>{role}</Text>}</View>
  <Text style={hero.title}>{title}</Text>
  {!!detail&&<Text style={hero.body}>{detail}</Text>}
 </View>;
}
const hero=StyleSheet.create({
 card:{backgroundColor:brand.slate,borderWidth:1,borderColor:brand.border,borderRadius:16,padding:18,gap:9,overflow:'hidden'},
 top:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:8},
 kicker:{color:'#C6D3E7',fontSize:12,fontWeight:'800',letterSpacing:1.2,flexShrink:1},
 role:{color:brand.midnight,backgroundColor:brand.citron,borderRadius:7,paddingHorizontal:9,paddingVertical:6,fontSize:11,fontWeight:'900',letterSpacing:.4},
 title:{fontSize:32,lineHeight:37,fontWeight:'900',color:brand.paper,letterSpacing:-.8},
 tagline:{fontSize:14,fontWeight:'900',letterSpacing:1.5,color:brand.citron},
 body:{color:'#C6D3E7',fontSize:15,lineHeight:22},
 decoration:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',borderTopWidth:1,borderTopColor:brand.border,paddingTop:12,marginTop:5},
 suits:{color:brand.citron,fontSize:23,fontWeight:'700',letterSpacing:3},
 chip:{width:42,height:42,borderRadius:21,borderWidth:4,borderColor:brand.citron,alignItems:'center',justifyContent:'center',backgroundColor:brand.midnight},
 chipInner:{width:24,height:24,borderRadius:12,borderWidth:1,borderColor:brand.citron,alignItems:'center',justifyContent:'center'},
 chipText:{fontSize:14,color:brand.citron,fontWeight:'900'}
});
export function GamePass({date,venue,status,seats,confirmed}:{date:string;venue:string;status:string;seats:number;confirmed?:number}){
 return <View style={pass.card}><View style={pass.top}><Wordmark width={112} alwaysDark/><Text style={pass.status}>{status==='active'?'LIVE':status==='lobby'?'LOBBY':'UPCOMING'}</Text></View><Text style={pass.date}>{date}</Text><Text style={pass.venue}>{venue}</Text><View style={pass.rule}/><View style={pass.stats}><View style={pass.metric}><Text style={pass.number}>{seats}</Text><Text style={pass.label}>SEATS</Text></View>{confirmed!==undefined&&<View style={pass.metric}><Text style={pass.number}>{confirmed}</Text><Text style={pass.label}>CONFIRMED</Text></View>}<Text style={pass.suit}>♠</Text></View></View>
}
const pass=StyleSheet.create({
 card:{backgroundColor:brand.slate,borderWidth:1,borderColor:brand.border,borderRadius:14,padding:16,gap:10},
 top:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},
 status:{color:brand.midnight,backgroundColor:brand.citron,fontWeight:'900',fontSize:11,borderRadius:6,padding:7},
 date:{color:brand.paper,fontWeight:'900',fontSize:23,lineHeight:28},
 venue:{color:'#C6D3E7',fontSize:15,lineHeight:20},
 rule:{borderTopColor:brand.border,borderTopWidth:1,borderStyle:'dashed'},
 stats:{flexDirection:'row',alignItems:'center',gap:20,flexWrap:'wrap'},
 metric:{gap:3},number:{color:brand.citron,fontSize:25,fontWeight:'900',fontVariant:['tabular-nums']},label:{color:'#C6D3E7',fontSize:11,fontWeight:'800',letterSpacing:.5},suit:{marginLeft:'auto',fontSize:38,color:brand.citron}
});
