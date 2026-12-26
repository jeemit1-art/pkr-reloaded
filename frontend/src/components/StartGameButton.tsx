'use client';

import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {useRouter} from 'next/navigation';
import {api} from '@/lib/api';
import PkrGlyph from '@/components/PkrGlyph';

export const isStartableGame=(status:string)=>status==='scheduled'||status==='lobby';

/** All host entry surfaces use the same existing, server-authorised start transaction.
 * A stale page or uncertain response cannot initiate an automatic retry.
 */
export default function StartGameButton({gameId,status,canManage,className='btn btn-primary',style,disabled=false}:{
 gameId:string;status:string;canManage:boolean;className?:string;style?:CSSProperties;disabled?:boolean;
}){
 const router=useRouter();
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[needsPassword,setNeedsPassword]=useState(false),[password,setPassword]=useState('');
 const pending=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 async function start(){
  if(pending.current||disabled||!canManage||!isStartableGame(status))return;
  pending.current=true;setBusy(true);setError('');
  try{
   const current=await api.games.get(gameId,{cache:'no-store'});
   if(!mounted.current)return;
   if(current.id!==gameId)throw Error('The selected game could not be verified. Refresh and try again.');
   if(current.status==='active'){
    router.push('/games/'+encodeURIComponent(gameId)+'/play');
    return;
   }
   if(!isStartableGame(current.status))throw Error('This game is no longer scheduled or in the lobby. Refresh to review its saved status.');
   const result=await api.games.start(gameId,password);
   if(!result?.ok)throw Error('The start was not confirmed. Refresh the game before retrying.');
   if(mounted.current){setPassword('');router.push('/games/'+encodeURIComponent(gameId)+'/play');}
  }catch(e){
   if(!mounted.current)return;
   const message=e instanceof Error?e.message:'Could not confirm game start.';
   if(message==='Wrong password'){
    setNeedsPassword(true);setPassword('');setError('Enter the game password to start this session.');
   }else setError(message+' Check the game status before retrying.');
  }finally{pending.current=false;if(mounted.current)setBusy(false);}
 }
 if(!canManage||!isStartableGame(status))return null;
 return <>
  {needsPassword&&<label style={{gridColumn:'1 / -1',width:'100%',flexBasis:'100%',display:'grid',gap:4,fontSize:13}}>
   Game password
   <input type="password" autoComplete="off" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/>
  </label>}
  <button type="button" data-testid={'start-game-'+gameId} className={className} style={style}
    disabled={disabled||busy||(needsPassword&&!password)} onClick={()=>void start()} aria-busy={busy}>
   <PkrGlyph name="cards" size={18}/><span>{busy?'Starting…':'Start Game'}</span>
  </button>
  {error&&<p role="alert" style={{gridColumn:'1 / -1',flexBasis:'100%',width:'100%',fontSize:12,margin:'4px 0',color:'var(--red)'}}>{error}</p>}
 </>;
}
