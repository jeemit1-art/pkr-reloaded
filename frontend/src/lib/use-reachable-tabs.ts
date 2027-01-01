'use client';
import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
function reveal(container:HTMLElement,button:HTMLElement){
 const outer=container.getBoundingClientRect(),inner=button.getBoundingClientRect();
 if(inner.left<outer.left)container.scrollLeft+=inner.left-outer.left;
 else if(inner.right>outer.right)container.scrollLeft+=inner.right-outer.right;
}
export function useReachableTabs(active:string,enabled=true,signature=''){
 const ref=useRef<HTMLElement|null>(null),[overflow,setOverflow]=useState(false);
 useEffect(()=>{
  const element=ref.current;if(!enabled||!element){setOverflow(false);return}
  const update=()=>setOverflow(element.scrollWidth>element.clientWidth+2);
  const select=()=>{const selected=element.querySelector<HTMLElement>('[aria-selected="true"],[aria-current="page"]');if(selected)reveal(element,selected);update()};
  const frame=requestAnimationFrame(select);
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(select);
  observer?.observe(element);for(const button of element.querySelectorAll('button'))observer?.observe(button);
  window.addEventListener('resize',select);element.addEventListener('scroll',update,{passive:true});
  return()=>{cancelAnimationFrame(frame);observer?.disconnect();window.removeEventListener('resize',select);element.removeEventListener('scroll',update)};
 },[active,enabled,signature]);
 function onKeyDown(e:KeyboardEvent<HTMLElement>){
  if(!enabled||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
  const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])')),focused=buttons.indexOf(document.activeElement as HTMLButtonElement);
  if(focused<0||!buttons.length)return;
  const rtl=getComputedStyle(e.currentTarget).direction==='rtl',step=(e.key==='ArrowRight'?1:-1)*(rtl?-1:1);
  const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(focused+step+buttons.length)%buttons.length;
  e.preventDefault();buttons[next].focus({preventScroll:true});reveal(e.currentTarget,buttons[next]);
  if(e.currentTarget.getAttribute('role')==='tablist')buttons[next].click();
 }
 return {ref,onKeyDown,overflow};
}
