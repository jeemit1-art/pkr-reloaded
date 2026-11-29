'use client';
import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {APPEARANCE_KEY,VISUAL_STYLE_KEY,DEFAULT_VISUAL_STYLE,isAppearance,isVisualStyle,isAppearanceRoute,resolvedAppearance,type AppearancePreference,type VisualStyle} from '@/lib/personal-appearance';

type AppearanceContext={
 preference:AppearancePreference;choose:(value:AppearancePreference)=>void;
 visualStyle:VisualStyle;chooseStyle:(value:VisualStyle)=>void;ready:boolean;
};
const Context=createContext<AppearanceContext>({preference:'dark',choose:()=>{},visualStyle:DEFAULT_VISUAL_STYLE,chooseStyle:()=>{},ready:false});

export function PersonalAppearanceProvider({children}:{children:ReactNode}){
 const pathname=usePathname()||'';
 const [preference,setPreference]=useState<AppearancePreference>('dark');
 const [visualStyle,setVisualStyle]=useState<VisualStyle>(DEFAULT_VISUAL_STYLE);
 const [ready,setReady]=useState(false);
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
  current.current=value;try{localStorage.setItem(APPEARANCE_KEY,value)}catch{}
  setPreference(value);apply.current();
 };
 const chooseStyle=(value:VisualStyle)=>{
  currentStyle.current=value;try{localStorage.setItem(VISUAL_STYLE_KEY,value)}catch{}
  setVisualStyle(value);apply.current();
 };
 return <Context.Provider value={{preference,choose,visualStyle,chooseStyle,ready}}>{children}</Context.Provider>;
}

const modes:AppearancePreference[]=['light','dark','system'];
export function usePersonalAppearance(){return useContext(Context);}
export function PersonalAppearanceSettings(){
 const {preference,choose,ready}=usePersonalAppearance();
 return <section className="pkr-primary-panel pkr-personal-appearance pkr-no-appearance" data-testid="personal-appearance">
  <h2>PKR identity</h2>
  <div className="pkr-no-brand-identity">
   <img src="/brand/pkr-night-logo.svg" className="pkr-powerplay-on-dark" alt="PKR — Your Private Game Club" width={260} height={89}/>
   <img src="/brand/pkr-powerplay-logo-light.svg" className="pkr-powerplay-on-light" alt="PKR — Your Private Game Club" width={260} height={89}/>
   <span>THE NIGHT IS ON.</span>
  </div>
  <p>One approved PKR brand: electric blue, coral and citron. Select a display mode for this device. The same Home, Games, Players, Results and Payments functions remain available in every mode.</p>
  <div className="pkr-no-mode-choices" role="group" aria-label="PKR colour mode">
   {modes.map(mode=><button type="button" key={mode} disabled={!ready} aria-pressed={preference===mode}
    onClick={()=>choose(mode)} className={preference===mode?'is-active':''}>
    <strong>{mode==='dark'?'Dark':mode==='light'?'Light':'Follow device'}</strong>
    <small>{mode==='dark'?'Midnight ink':mode==='light'?'Bright paper':'Use your device setting'}</small>
   </button>)}
  </div>
  <p className="pkr-no-mode-help">Your choice only changes the colours on this device. It does not affect any players, games, RSVP responses or payments.</p>
 </section>;
}
