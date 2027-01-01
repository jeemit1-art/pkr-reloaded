'use client';
// Earlier sharing links remain valid, with exact authenticated destinations.
import {useEffect,useState} from 'react';
import {useParams,useRouter} from 'next/navigation';
import {api,getToken,subscribeAuthSession} from '@/lib/api';
import {legacyGameDestination} from '@/lib/payment-workspace-route';

export default function OldSharingLink(){
 const router=useRouter(),params=useParams(),id=String(Array.isArray(params.id)?params.id[0]:params.id||'');
 const [error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>subscribeAuthSession(()=>setRetry(n=>n+1),false),[]);
 useEffect(()=>{
  let active=true;const controller=new AbortController(),token=getToken();
  setError('');
  const valid=()=>active&&getToken()===token;
  void(async()=>{
   if(!token||!id)throw Error('Sign in to your existing PKR account to open this game.');
   const [person,game]=await Promise.all([api.auth.me(),api.games.get(id,{signal:controller.signal,cache:'no-store'})]);
   if(!valid())return;
   if(game.id!==id||!game.event_id||!person.id)throw Error('The saved game could not be verified.');
   const room=await api.events.get(game.event_id);
   if(!valid())return;
   const kind=new URLSearchParams(window.location.search).get('type')||'';
   router.replace(legacyGameDestination(game,id,room,person.id,kind));
  })().catch(e=>{if(valid())setError(e instanceof Error?e.message:'Unable to open this game.')});
  return()=>{active=false;controller.abort()};
 },[id,router,retry]);
 return <main className="pkr-batch3-legacy-route" data-testid="legacy-game-share">
  <h1>Opening your saved game</h1>
  {error?<><p role="alert">{error}</p><div className="pkr-batch3-legacy-actions"><button type="button" className="btn btn-primary" onClick={()=>setRetry(n=>n+1)}>Retry saved game</button><button type="button" className="btn btn-outline" onClick={()=>router.push('/dashboard')}>Back to my rooms</button></div></>:<p role="status">Checking your club access and saved game…</p>}
 </main>;
}
