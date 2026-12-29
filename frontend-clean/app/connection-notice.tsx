'use client';
import {useEffect,useState} from 'react';
// Browser connectivity is an indication only; it is not a saved-data or
// offline-game sync attestation. Never retry, discard, or replay a write here.
export function ConnectionNotice(){
 const [state,setState]=useState<'online'|'offline'|'restored'>('online');
 useEffect(()=>{
  const update=()=>setState(previous=>!navigator.onLine?'offline':previous==='offline'?'restored':previous);
  update();window.addEventListener('online',update);window.addEventListener('offline',update);
  return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)};
 },[]);
 if(state==='online')return null;
 return <section className="connection-notice notice" role="status" aria-label="Connection status"><div><strong>{state==='offline'?'Browser reports offline':'Connection reported restored'}</strong><p>{state==='offline'?'Avoid submitting changes until reconnected. Existing gameplay manages its own pending records.':'Verify saved records before retrying an unconfirmed action. This notice does not confirm that any pending change was synchronised.'}</p></div>{state==='restored'&&<button type="button" className="btn link" onClick={()=>setState('online')}>Dismiss connection notice</button>}</section>
}
