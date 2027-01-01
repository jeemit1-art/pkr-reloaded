'use client';
import {useReachableTabs} from './use-reachable-tabs';
export default function ReachableTabs<T extends string>({label,values,current,change,reference=false}:{label:string;values:readonly T[];current:T;change:(value:T)=>void;reference?:boolean}){
 const nav=useReachableTabs(current,true,values.join('|'));
 return <div className="reachable-tab-bar"><nav className={'tabs'+(reference?' reference-tabs':'')} data-count={values.length} data-pkr-reachable-tabs="true" role="tablist" aria-label={label} ref={nav.ref} onKeyDown={nav.onKeyDown}>{values.map(t=><button type="button" key={t} role="tab" tabIndex={current===t?0:-1} aria-selected={current===t} onClick={()=>change(t)}>{t}</button>)}</nav>{nav.overflow&&<small className="tab-overflow-cue">Scroll or use arrow keys for more tabs</small>}</div>
}
