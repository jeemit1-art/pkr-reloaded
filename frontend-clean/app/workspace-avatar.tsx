'use client';
import {useState} from 'react';
function Photo({src,fallback}:{src:string;fallback:string}){
 const [state,setState]=useState<'loading'|'loaded'|'failed'>('loading');
 return <span className="avatar-content"><span className="avatar-fallback" style={{visibility:state==='loaded'?'hidden':'visible'}}>{fallback}</span>{state!=='failed'&&<img src={src} alt="" referrerPolicy="no-referrer" style={{visibility:state==='loaded'?'visible':'hidden'}} onLoad={()=>setState('loaded')} onError={()=>setState('failed')}/>}</span>
}
export function Avatar({name,src,emoji}:{name:string;src?:string|null;emoji?:string|null}){
 const fallback=emoji||name.trim().split(/\s+/).slice(0,2).map(n=>Array.from(n)[0]||'').join('').toUpperCase()||'?';
 return <span className="avatar">{src?<Photo key={src} src={src} fallback={fallback}/>:<span className="avatar-fallback">{fallback}</span>}</span>
}
