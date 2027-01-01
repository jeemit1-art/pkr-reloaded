'use client';
import {hasAuthSession,subscribeAuthSession} from './api';
import {getPageScroll,type PageScrollPosition} from './page-scroll';
import {paymentReturnOrigin} from './payment-workspace-route';
type Ticket={viewer:string;room:string;game:string;from:string;position:PageScrollPosition;limit:number;expires:number};
let ticket:Ticket|null=null;
let unsubscribe:(()=>void)|null=null;
function clear(){ticket=null;const stop=unsubscribe;unsubscribe=null;stop?.()}
function path(){return window.location.pathname+window.location.search+window.location.hash}
function valid(viewer:string,room:string){
 if(!ticket||typeof window==='undefined')return null;
 if(!hasAuthSession()||ticket.expires<Date.now()||ticket.viewer!==viewer||ticket.room!==room){clear();return null}
 return ticket;
}
export function rememberPaymentReturn(viewer:string,room:string,game:string,limit:number){
 clear();if(typeof window==='undefined'||!viewer||!room||!game||!hasAuthSession())return;
 const from=paymentReturnOrigin(path(),room);if(!from)return;
 ticket={viewer,room,game,from,position:getPageScroll(),limit:Math.max(20,Math.min(10000,limit)),expires:Date.now()+10*60*1000};
 unsubscribe=subscribeAuthSession(()=>{if(!hasAuthSession())clear()},false);
}
export function gamePaymentReturnHref(viewer:string,room:string,game:string){
 const saved=valid(viewer,room);if(!saved||saved.game!==game||window.location.pathname!=='/games/'+encodeURIComponent(game)||new URLSearchParams(window.location.search).get('from')!=='payments')return null;
 return saved.from;
}
export function consumePaymentReturn(viewer:string,room:string){
 const saved=valid(viewer,room);if(!saved||paymentReturnOrigin(path(),room)!==saved.from)return null;
 clear();return {position:saved.position,limit:saved.limit};
}
