/** Non-gameplay modal focus restoration. Never call scrollIntoView: doing so
 * can move the installed app shell behind the modal or disturb page history.
 * Adjust only a scrollable ancestor within the open, opt-in native dialog. */
export function focusScrollDelta(top:number,bottom:number,visibleTop:number,visibleBottom:number,margin=12){
 if(![top,bottom,visibleTop,visibleBottom,margin].every(Number.isFinite)||bottom<=top||visibleBottom<=visibleTop)return 0;
 const start=visibleTop+margin,end=visibleBottom-margin;
 if(end<=start)return 0;
 if(bottom-top>end-start||top<start)return top-start;
 if(bottom>end)return bottom-end;
 return 0;
}
export function installDialogFocusVisibility(dialog:HTMLDialogElement){
 let frame=0,second=0,disposed=false;
 const viewport=window.visualViewport;
 const inputs=['pointerdown','wheel','touchmove'] as const;
 function cancel(){cancelAnimationFrame(frame);cancelAnimationFrame(second);frame=0;second=0}
 function apply(){
  if(disposed||!dialog.open||!dialog.isConnected||document.querySelector('#gameScreen,[data-testid="pkr-member-live"],[data-testid="pkr-tournament-display"]'))return;
  const focused=document.activeElement;
  if(!(focused instanceof HTMLElement)||focused===dialog||!dialog.contains(focused))return;
  if(!focused.matches('input,textarea,select,button,a[href],[tabindex]'))return;
  if(viewport&&viewport.scale!==1)return;
  const viewTop=viewport?.offsetTop??0,viewBottom=viewTop+(viewport?.height??window.innerHeight);
  const outer=dialog.getBoundingClientRect();
  const ancestors:HTMLElement[]=[];
  for(let element=focused.parentElement;element;element=element.parentElement){
   const style=getComputedStyle(element);
   if(element.scrollHeight>element.clientHeight+1&&/^(auto|scroll|overlay)$/.test(style.overflowY))ancestors.push(element);
   if(element===dialog)break;
  }
  for(const element of ancestors){
   if(element!==dialog&&!dialog.contains(element))continue;
   const frame=element.getBoundingClientRect(),target=focused.getBoundingClientRect();
   const top=Math.max(viewTop,outer.top,frame.top+element.clientTop);
   const bottom=Math.min(viewBottom,outer.bottom,frame.top+element.clientTop+element.clientHeight);
   const delta=focusScrollDelta(target.top,target.bottom,top,bottom);
   if(Math.abs(delta)>1)element.scrollTop=Math.max(0,Math.min(element.scrollHeight-element.clientHeight,element.scrollTop+delta));
  }
 }
 function queue(){cancel();frame=requestAnimationFrame(()=>{frame=0;apply();second=requestAnimationFrame(()=>{second=0;apply()})})}
 dialog.addEventListener('focusin',queue);
 inputs.forEach(type=>dialog.addEventListener(type,cancel,{capture:true,passive:true}));
 window.addEventListener('resize',queue,{passive:true});
 viewport?.addEventListener('resize',queue);viewport?.addEventListener('scroll',queue);
 queue();
 return()=>{disposed=true;cancel();dialog.removeEventListener('focusin',queue);inputs.forEach(type=>dialog.removeEventListener(type,cancel,true));window.removeEventListener('resize',queue);viewport?.removeEventListener('resize',queue);viewport?.removeEventListener('scroll',queue)};
}
