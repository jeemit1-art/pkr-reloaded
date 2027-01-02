'use client';
import {useState} from 'react';
import {avatarSources,avatarInitials} from '@domain/batch4-avatar';
function Photo({sources,fallback}:{sources:string[];fallback:string}){
 const [index,setIndex]=useState(0),[loaded,setLoaded]=useState(false),src=sources[index];
 return <span className="avatar-content"><span className="avatar-fallback" style={{visibility:loaded?'hidden':'visible'}}>{fallback}</span>{src&&<img key={src} src={src} alt="" referrerPolicy="no-referrer" style={{visibility:loaded?'visible':'hidden'}} onLoad={()=>setLoaded(true)} onError={()=>{setLoaded(false);setIndex(i=>i+1)}}/>}</span>
}
export function Avatar({name,src,linkedSrc,emoji}:{name:string;src?:string|null;linkedSrc?:string|null;emoji?:string|null}){
 const fallback=emoji||avatarInitials(name),sources=avatarSources(src,linkedSrc,emoji);
 return <span className="avatar">{sources.length?<Photo key={JSON.stringify(sources)} sources={sources} fallback={fallback}/>:<span className="avatar-fallback">{fallback}</span>}</span>
}
