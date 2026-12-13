'use client';
import type {ReactNode} from 'react';
import PkrGlyph from '@/components/PkrGlyph';
import './saved-role-surfaces.css';
export function PkrEntryBrand({label='PRIVATE POKER CLUB',logo='/brand/pkr-powerplay-wordmark-compact.svg'}:{label?:string;logo?:string}){
 return <header className="pkr-entry-brand"><a href="/" aria-label="PKR home"><img src={logo} alt="PKR Power Play" width={168} height={52}/></a><span>{label}</span></header>;
}
export function SavedViewStatus({status,checkedAt,refresh,label='saved records'}:{status:string;checkedAt:number;refresh:()=>void;label?:string}){
 const ready=status==='ready',stale=status==='stale';
 return <div className={'pkr-saved-status '+(ready?'ready':'attention')} data-testid="pkr-saved-status">
  <span role="status"><i aria-hidden="true"/>{ready?'Up to date':stale?'Connection interrupted · last confirmed '+label:status==='loading'?'Loading '+label+'…':status==='denied'?'Access not verified':'Unable to refresh '+label}{checkedAt>0&&<small>Checked {new Date(checkedAt).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',second:'2-digit'})}</small>}</span>
  <button type="button" className="pkr-saved-refresh" onClick={refresh}><PkrGlyph name="refresh" size={16}/> Refresh</button>
 </div>;
}
export function SavedViewEmpty({title,children,refresh}:{title:string;children:ReactNode;refresh:()=>void}){
 return <main className="pkr-role-surface pkr-saved-empty"><PkrEntryBrand/><section className="pkr-role-card"><h1>{title}</h1><p role="status">{children}</p><button className="btn btn-primary" type="button" onClick={refresh}>Refresh</button><a className="btn btn-ghost" href="/dashboard">Back to my club</a></section></main>;
}
