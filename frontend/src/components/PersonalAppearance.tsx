'use client';
import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {APPEARANCE_KEY,VISUAL_STYLE_KEY,DEFAULT_VISUAL_STYLE,isAppearance,isVisualStyle,isAppearanceRoute,resolvedAppearance,type AppearancePreference,type VisualStyle} from '@/lib/personal-appearance';

type AppearanceContext={
 preference:AppearancePreference;choose:(value:AppearancePreference)=>void;
 visualStyle:VisualStyle;chooseStyle:(value:VisualStyle)=>void;ready:boolean;storageError:boolean;
};
const Context=createContext<AppearanceContext>({preference:'dark',choose:()=>{},visualStyle:DEFAULT_VISUAL_STYLE,chooseStyle:()=>{},ready:false,storageError:false});

export function PersonalAppearanceProvider({children}:{children:ReactNode}){
 const pathname=usePathname()||'';
 const [preference,setPreference]=useState<AppearancePreference>('dark');
 const [visualStyle,setVisualStyle]=useState<VisualStyle>(DEFAULT_VISUAL_STYLE);
 const [ready,setReady]=useState(false),[storageError,setStorageError]=useState(false);
 const current=useRef<AppearancePreference>('dark');
 const currentStyle=useRef<VisualStyle>(DEFAULT_VISUAL_STYLE);
 const apply=useRef<()=>void>(()=>{});
 useLayoutEffect(()=>{
  try{
   const saved=localStorage.getItem(APPEARANCE_KEY);
   if(isAppearance(saved))current.current=saved;
   const style=localStorage.getItem(VISUAL_STYLE_KEY);
   if(isVisualStyle(style))currentStyle.current=style;
  }catch{}
  const media=window.matchMedia('(prefers-color-scheme: dark)');
  const root=document.documentElement;
  const sync=()=>{
   if(isAppearanceRoute(window.location.pathname)){
    const resolved=resolvedAppearance(current.current,media.matches);
    root.setAttribute('data-pkr-personal-theme',resolved);
    root.setAttribute('data-pkr-personal-style','private-club');
    root.style.colorScheme=resolved;
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content',resolved==='light'?'#F5F5EF':'#0B0D14');
   }else{
    root.removeAttribute('data-pkr-personal-theme');
    root.removeAttribute('data-pkr-personal-style');
    root.style.removeProperty('color-scheme');
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content','#0B0D14');
   }
   setPreference(current.current);
   setVisualStyle(currentStyle.current);
   setReady(true);
  };
  apply.current=sync;sync();
  const storage=(event:StorageEvent)=>{
   if(event.key!==APPEARANCE_KEY&&event.key!==VISUAL_STYLE_KEY&&event.key!==null)return;
   if(event.key===APPEARANCE_KEY||event.key===null){
    const next=event.key===null?null:event.newValue;
    current.current=isAppearance(next)?next:'dark';
   }
   if(event.key===VISUAL_STYLE_KEY||event.key===null){
    const next=event.key===null?null:event.newValue;
    currentStyle.current=isVisualStyle(next)?next:DEFAULT_VISUAL_STYLE;
   }
   sync();
  };
  media.addEventListener('change',sync);
  window.addEventListener('storage',storage);
  return()=>{media.removeEventListener('change',sync);window.removeEventListener('storage',storage);apply.current=()=>{};};
 },[pathname]);
 const choose=(value:AppearancePreference)=>{
  current.current=value;setStorageError(false);try{localStorage.setItem(APPEARANCE_KEY,value);if(localStorage.getItem(APPEARANCE_KEY)!==value)throw Error('Device preference not confirmed')}catch{setStorageError(true)}
  setPreference(value);apply.current();
 };
 const chooseStyle=(value:VisualStyle)=>{
  currentStyle.current=value;try{localStorage.setItem(VISUAL_STYLE_KEY,value)}catch{}
  setVisualStyle(value);apply.current();
 };
 return <Context.Provider value={{preference,choose,visualStyle,chooseStyle,ready,storageError}}>{children}</Context.Provider>;
}

const modes:AppearancePreference[]=['light','dark','system'];
export function usePersonalAppearance(){return useContext(Context);}
export function PersonalAppearanceSettings(){
 const {preference,choose,ready,storageError}=usePersonalAppearance();
 return <section className="pkr-primary-panel pkr-personal-appearance pkr-no-appearance" data-testid="personal-appearance">
  <div className="pkr-appearance-copy"><h2>Appearance</h2><p>PKR Power Play is the shared product identity. Choose the colour mode for this device only. It does not change the club’s layout.</p></div>
  <div className="pkr-no-mode-choices" role="group" aria-label="PKR colour mode">
   {modes.map(mode=><button type="button" key={mode} disabled={!ready} aria-pressed={preference===mode}
    onClick={()=>choose(mode)} className={preference===mode?'is-active':''}>
    <strong>{mode==='dark'?'Dark':mode==='light'?'Light':'Follow device'}</strong>
   </button>)}
  </div>{storageError&&<p role="status">Colour mode changed for this session; saving on this device could not be confirmed.</p>}
 </section>;
}
