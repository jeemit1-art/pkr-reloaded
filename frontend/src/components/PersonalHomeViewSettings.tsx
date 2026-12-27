'use client';
import {useEffect,useState} from 'react';

type HomeView='night'|'full';
const KEY='pkr_home_view:v2';
export default function PersonalHomeViewSettings(){
 const [view,setView]=useState<HomeView>('night');
 const [ready,setReady]=useState(false);
 useEffect(()=>{
   try{setView(localStorage.getItem(KEY)==='full'?'full':'night');}catch{}
   setReady(true);
 },[]);
 function choose(next:HomeView){
   setView(next);
   try{localStorage.setItem(KEY,next);}catch{}
   window.dispatchEvent(new CustomEvent('pkr:home-view-preference',{detail:next}));
 }
 return <div className="v5-owned-preferences pkr-personal-home-choice" data-pkr-v5-owned="home-preference">
  <p>Home opens the approved Game Night overview by default. The complete club overview remains available for club management and detailed tools. This choice only affects your own display.</p>
  <div className="pkr-personal-home-options" role="group" aria-label="Personal Home view">
   <button type="button" onClick={()=>choose('full')} disabled={!ready} aria-pressed={view==='full'}>
    <strong>Complete overview</strong><small>Detailed game, RSVP, payment and result records</small>
   </button>
   <button type="button" onClick={()=>choose('night')} disabled={!ready} aria-pressed={view==='night'}>
    <strong>Game Night Focus</strong><small>Approved game-night overview and next actions</small>
   </button>
  </div>
  <a className="btn btn-ghost" href="/dashboard?home=full">Open complete overview</a>
 </div>;
}
