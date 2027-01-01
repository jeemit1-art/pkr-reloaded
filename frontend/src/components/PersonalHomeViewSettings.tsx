'use client';
import {useEffect,useState} from 'react';

type HomeView='night'|'full';
const KEY='pkr_home_view:v2';
export default function PersonalHomeViewSettings(){
 const [view,setView]=useState<HomeView>('night');
 const [ready,setReady]=useState(false),[storageError,setStorageError]=useState(false);
 useEffect(()=>{
   try{setView(localStorage.getItem(KEY)==='full'?'full':'night');}catch{}
   setReady(true);
 },[]);
 function choose(next:HomeView){
   setView(next);
   setStorageError(false);try{localStorage.setItem(KEY,next);if(localStorage.getItem(KEY)!==next)throw Error('Device preference not confirmed');}catch{setStorageError(true)}
   window.dispatchEvent(new CustomEvent('pkr:home-view-preference',{detail:next}));
 }
 return <div className="v5-owned-preferences pkr-personal-home-choice" data-pkr-v5-owned="home-preference">
  <p>Choose how much detail appears on your Home. The club's shared layout controls which information is prioritised. This preference applies to this browser or installed web app only. It is not synced to other devices.</p>
  <div className="pkr-personal-home-options" role="group" aria-label="Personal Home view">
   <button type="button" onClick={()=>choose('full')} disabled={!ready} aria-pressed={view==='full'}>
    <strong>Complete overview</strong><small>Detailed game, RSVP, payment and result records</small>
   </button>
   <button type="button" onClick={()=>choose('night')} disabled={!ready} aria-pressed={view==='night'}>
    <strong>Game Night Focus</strong><small>Next game, RSVP and the actions you need now.</small>
   </button>
  </div>
  {storageError&&<p role="status">Home preference changed for this session; saving on this device could not be confirmed.</p>}
  <a className="btn btn-ghost" href="/dashboard?home=full">Open complete overview</a>
 </div>;
}
