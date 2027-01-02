'use client';
import {useEffect,useRef,type KeyboardEvent} from 'react';
import {revealSectionOffset} from '@domain/section-strip-geometry';
export function ReferenceTabs({label,values,current,change,counts}:{label:string;values:string[];current:string;change:(s:string)=>void;counts?:Record<string,number|null|undefined>}){
 const strip=useRef<HTMLElement>(null);
 const selected=values.includes(current)?current:values[0];
 function reveal(){const root=strip.current,tab=root?.querySelector<HTMLElement>('[aria-selected="true"]');if(!root||!tab)return;
  const start=tab.getBoundingClientRect().left-root.getBoundingClientRect().left+root.scrollLeft-root.clientLeft;
  const next=revealSectionOffset(root.scrollLeft,root.clientWidth,root.scrollWidth,start,tab.offsetWidth);
  if(next!==null&&Math.abs(next-root.scrollLeft)>1)root.scrollLeft=next;
 }
 useEffect(()=>{reveal();const observer=new ResizeObserver(reveal);if(strip.current)observer.observe(strip.current);return()=>observer.disconnect()},[selected,values.join('|')]);
 function key(e:KeyboardEvent<HTMLButtonElement>,index:number){const n=values.length;
  const next=e.key==='ArrowRight'?(index+1)%n:e.key==='ArrowLeft'?(index+n-1)%n:e.key==='Home'?0:e.key==='End'?n-1:-1;
  if(next<0||!n)return;e.preventDefault();change(values[next]);strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({preventScroll:true});
 }
 return <nav ref={strip} className="tabs reference-tabs" data-count={values.length} role="tablist" aria-label={label}>{values.map((t,i)=><button type="button" key={t} role="tab" aria-selected={selected===t} tabIndex={selected===t?0:-1} onKeyDown={e=>key(e,i)} onClick={()=>change(t)} aria-label={t} aria-description={typeof counts?.[t]==='number'?String(counts[t])+' records':undefined}>{t}{typeof counts?.[t]==='number'&&<span className="v2-tab-count" aria-hidden="true">{counts[t]}</span>}</button>)}</nav>
}
