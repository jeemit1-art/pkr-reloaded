// This module and stylesheet are imported by the staging entry only.
// The shared workspace receives an optional read-only presentation slot.
// Only a tab-local visual preference is stored; no account, API or history changes.
import React,{useEffect,useState} from 'react';
import Workspace from '../app/workspace';
import {initialReviewMarkers,reviewPreferenceKey} from './review-marker-query';
import './review-markers.css';
type ReviewSection='Home'|'Games'|'Players'|'Results'|'Payments'|'Account';
const notes:Record<ReviewSection,{heading:string;items:readonly string[]}>={
 Home:{heading:'Home overview',items:['Role-aware next-game card and primary action.','Compact action queue, RSVPs and approvals.','Recent games, personal balances and club summary.']},
 Games:{heading:'Games and planning',items:['Compact next session and recent game list.','Persistent Overview, Calendar, RSVPs & sharing and History tabs.','Host planning and scheduling tools; existing live table unchanged.']},
 Players:{heading:'Player directory and invitations',items:['Compact roster, search, filters, counts and avatars.','Five-tab player profile with saved game and payment details.','Club/game invitation scope and approval visibility where authorised.']},
 Results:{heading:'Results and reporting',items:['Overview, Standings and Game records with period controls.','Clear loading, unavailable and verified record states.','Drill into original game/player records; no estimated totals.']},
 Payments:{heading:'Payments and reconciliation',items:['My payments / Club payments according to permission.','Separate payable, receivable and confirmation amounts.','Single ledger with search, filters, export and record review.']},
 Account:{heading:'Account and settings',items:['Profile identity and sign out brought forward.','Organised settings index, appearance and device security.','Notifications separated from delivery diagnostics; subscription status retained.']}
};
function ReviewNotes({section,hide}:{section:ReviewSection;hide:()=>void}){
 const note=notes[section];
 return <aside className="pkr-v2-review-notes" data-testid="staging-v2-review-notes" data-review-section={section} aria-label="V2 review notes">
  <div className="pkr-v2-review-head"><div><span className="pkr-v2-review-label">STAGING · V2 CHANGED</span><strong>{note.heading}</strong></div><button type="button" onClick={hide}>Hide review markers</button></div>
  <ul>{note.items.map(item=><li key={item}>{item}</li>)}</ul>
  <p>Amber outlines identify changed areas visible in this view. Some controls depend on your role or saved records.</p>
  {section==='Home'&&<p>Also review the public landing page, product tour, pricing, original sign-in, installation and support. The live game table is unchanged.</p>}
 </aside>;
}
function initialDisplay(){
 let saved:string|null=null,reloading=false;
 try{saved=sessionStorage.getItem(reviewPreferenceKey)}catch{}
 try{reloading=(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='reload'}catch{}
 return initialReviewMarkers(new URLSearchParams(location.search),reloading,saved);
}
export function StagingWorkspace(){
 const [marked,setMarked]=useState(initialDisplay);
 useEffect(()=>{
  if(marked)document.documentElement.dataset.pkrV2Review='on';
  else delete document.documentElement.dataset.pkrV2Review;
  try{sessionStorage.setItem(reviewPreferenceKey,marked?'shown':'hidden')}catch{}
  return()=>{delete document.documentElement.dataset.pkrV2Review};
 },[marked]);
 const hide=()=>setMarked(false);
 return <Workspace reviewNotes={marked?section=><ReviewNotes section={section} hide={hide}/>:undefined}/>;
}
