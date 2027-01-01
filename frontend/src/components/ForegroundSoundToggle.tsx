'use client';
import PkrGlyph from '@/components/PkrGlyph';
import {useEffect,useState} from 'react';
import {foregroundSoundsEnabled,setForegroundSoundsEnabled,playPkrSound} from '@/lib/sounds';

export default function ForegroundSoundToggle(){
 const [enabled,setEnabled]=useState(false),[storageError,setStorageError]=useState(false);
 useEffect(()=>{setEnabled(foregroundSoundsEnabled());},[]);
 function toggle(){
   const next=!enabled;
   const verified=setForegroundSoundsEnabled(next);setStorageError(!verified);setEnabled(verified?next:foregroundSoundsEnabled());
   if(verified&&next)playPkrSound('approved',true);
 }
 return <div className="pkr-sound-control">
   <div>
     <strong>In-app sounds</strong>
     <p>Optional chime for important changes on this device while PKR is open. Background notification sounds follow your phone settings.</p>{storageError&&<p role="alert">The saved sound preference could not be confirmed. Retry on this device.</p>}
   </div>
   <button type="button" className="btn btn-outline" aria-pressed={enabled}
     onClick={toggle}><PkrGlyph name={enabled?'volume':'volume-off'}/> {enabled?'On':'Off'}</button>
   <button type="button" className="btn btn-ghost"
     onClick={()=>playPkrSound('new-request',true)} aria-label="Play test chime">▶ Test</button>
 </div>;
}
