// A short-lived, memory-only presentation ticket. Never stored in URLs,
// browser storage or network requests; never contains credentials.
import {hasAuthSession,subscribeAuthSession} from './api';
import {getPageScroll,scrollPageTo,type PageScrollPosition} from './page-scroll';

export type DirectoryFilter='all'|'admins'|'players';
type Ticket={viewer:string;room:string;player:string;from:string;to:string;query:string;filter:DirectoryFilter;expandedPlayer:string|null;position:PageScrollPosition;expires:number};
let ticket:Ticket|null=null;
let unsubscribe:(()=>void)|null=null;
function clear(){
 ticket=null;
 const off=unsubscribe;unsubscribe=null;off?.();
}
function currentPath(){return window.location.pathname+window.location.search+window.location.hash}
function valid(viewer:string,room:string){
 if(!ticket||typeof window==='undefined')return null;
 if(!hasAuthSession()||ticket.expires<Date.now()||ticket.viewer!==viewer||ticket.room!==room){clear();return null}
 return ticket;
}
export function rememberDirectoryReturn(viewer:string,room:string,player:string,target:string,query:string,filter:DirectoryFilter,expandedPlayer:string|null=null){
 clear();
 if(typeof window==='undefined'||!viewer||!room||!player||!hasAuthSession())return;
 const from=new URL(window.location.href),to=new URL(target,from);
 if(from.pathname!=='/events/'+encodeURIComponent(room)||from.searchParams.get('tab')!=='members'||to.origin!==from.origin||to.pathname!=='/results/player/'+encodeURIComponent(player)||to.searchParams.get('room')!==room||to.searchParams.get('from')!=='players')return;
 ticket={viewer,room,player,from:currentPath(),to:to.pathname+to.search+to.hash,query,filter,expandedPlayer,position:getPageScroll(),expires:Date.now()+10*60*1000};
 unsubscribe=subscribeAuthSession(()=>{if(!hasAuthSession())clear()},false);
}
export function directoryReturnHref(viewer:string,room:string,player:string){
 const saved=valid(viewer,room);
 return saved&&saved.player===player&&saved.to===currentPath()?saved.from:null;
}
export function consumeDirectoryReturn(viewer:string,room:string){
 const saved=valid(viewer,room);
 if(!saved||saved.from!==currentPath())return null;
 clear();return {query:saved.query,filter:saved.filter,expandedPlayer:saved.expandedPlayer,position:saved.position};
}
/** Restore after the authenticated roster renders. Stop at the first user
 * interaction, navigation, or bounded timeout; never override deliberate input. */
export function restoreDirectoryPosition(position:PageScrollPosition){
 const href=window.location.href;
 const inputs=['pointerdown','wheel','touchmove','keydown'] as const;
 let frame=0,stopped=false,remaining=12;
 function stop(){if(stopped)return;stopped=true;cancelAnimationFrame(frame);inputs.forEach(x=>window.removeEventListener(x,stop,true))}
 function apply(){
  if(stopped||window.location.href!==href||!hasAuthSession()){stop();return}
  scrollPageTo({left:position.left,top:position.top,behavior:'instant'});
  const actual=getPageScroll();
  if((Math.abs(actual.top-position.top)<2&&Math.abs(actual.left-position.left)<2)||--remaining<=0){stop();return}
  frame=requestAnimationFrame(apply);
 }
 inputs.forEach(x=>window.addEventListener(x,stop,{capture:true,passive:true}));
 frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(apply)});
 return stop;
}
