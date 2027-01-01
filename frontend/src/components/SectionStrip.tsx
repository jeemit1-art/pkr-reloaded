'use client';
import {useEffect,useRef,useState,type HTMLAttributes,type KeyboardEvent} from 'react';
import {revealSectionOffset} from '@/lib/section-strip-geometry';

type Props=HTMLAttributes<HTMLElement>&{enabled?:boolean};
function reveal(node:HTMLElement,target:HTMLElement){
 const outer=node.getBoundingClientRect(),inner=target.getBoundingClientRect();
 const next=revealSectionOffset(node.scrollLeft,node.clientWidth,node.scrollWidth,node.scrollLeft+inner.left-outer.left-node.clientLeft,inner.width);
 if(next!==null&&Math.abs(next-node.scrollLeft)>1)node.scrollLeft=next;
}
/** Only scroll the strip. Preserve normal button activation and route handlers. */
export default function SectionStrip({enabled=true,children,onKeyDown,...props}:Props){
 const ref=useRef<HTMLElement>(null),[overflow,setOverflow]=useState(false);
 useEffect(()=>{
  const node=ref.current;if(!enabled||!node)return;
  let frame=0,disposed=false;
  function queue(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(disposed||!node)return;
   setOverflow(node.scrollWidth>node.clientWidth+2);
   const focused=document.activeElement;
   const selected=node.querySelector<HTMLElement>('button[aria-current="page"],a[aria-current="page"],[aria-selected="true"]');
   const target=focused instanceof HTMLElement&&node.contains(focused)?focused:selected;
   if(target)reveal(node,target);
  })}
  const resize=new ResizeObserver(queue);
  function observe(){if(!node)return;resize.disconnect();resize.observe(node);for(const child of Array.from(node.children))resize.observe(child)}
  const mutation=new MutationObserver(()=>{observe();queue()});
  observe();mutation.observe(node,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-current','aria-selected','disabled']});
  queue();window.addEventListener('resize',queue);
  return()=>{disposed=true;cancelAnimationFrame(frame);resize.disconnect();mutation.disconnect();window.removeEventListener('resize',queue)};
 },[enabled]);
 function keyboard(event:KeyboardEvent<HTMLElement>){
  onKeyDown?.(event);
  if(!enabled||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const node=ref.current;if(!node)return;
  const items=Array.from(node.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')).filter(x=>x.getClientRects().length>0);
  const index=items.indexOf(event.target as HTMLElement);if(index<0)return;
  const next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowLeft'?Math.max(0,index-1):Math.min(items.length-1,index+1);
  event.preventDefault();items[next].focus({preventScroll:true});reveal(node,items[next]);
 }
 // Preserve the approved V5 spacing: an extra sibling inside a grid
 // introduced another section gap even on a narrow three-tab directory.
 // Keep the visible scrollbar and announce the scroll affordance in-place.
 return <nav {...props} ref={ref} {...(enabled?{'data-pkr-batch3-tabs':'true','data-pkr-batch3-overflow':overflow?'true':'false','aria-description':overflow?'Swipe or use left and right arrow keys to reach more sections.':props['aria-description']}:{})} onKeyDown={keyboard}>{children}</nav>;
}
