// P07: read invalidation only. Never replay a mutation or put private data in an event.
const EVENT='pkr:club-summary-changed';
export function clubSummaryMutation(path:string,method:string):boolean{
 if(!['POST','PUT','PATCH','DELETE'].includes(method.toUpperCase()))return false;
 const p=path.split('?')[0];
 return /^\/events\/[^/]+(?:\/(?:games|members\/[^/]+|join-requests\/[^/]+\/decision|phone-contacts(?:\/[^/]+)?|invite|end|reopen|dashboard-layout))?$/.test(p)
  || /^\/games\/[^/]+(?:\/(?:rsvp|rsvp-board|rsvp-policy|rsvp-arrivals|seat(?:\/[^/]+)?|cancel|transfers\/(?:[^/]+\/(?:status|respond)|bulk-status)))?$/.test(p)
  || /^\/invitations\/v1\/(?:clubs\/[^/]+(?:\/[^/]+\/(?:decide|phone-decision|revoke|reissue))?|claim\/[^/]+|my-invitations\/[^/]+|phone\/[^/]+\/complete|games\/[^/]+\/(?:rsvp|waitlist|match-rsvp|revoke-access))$/.test(p);
}
export function notifyClubMutation(path:string,method:string){
 if(typeof window!=='undefined'&&clubSummaryMutation(path,method))window.dispatchEvent(new Event(EVENT));
}
// Scope is evaluated again at commit time. A->B->A invalidates the first A.
export function refreshGate(current:()=>string){
 let generation=0,disposed=false;
 return {begin(scope=current()){const ticket=++generation;return ()=>!disposed&&ticket===generation&&current()===scope},invalidate(){generation++},dispose(){disposed=true;generation++}};
}
export function reuseRecords<T>(old:T[]|undefined,next:T[]):T[]{return old&&JSON.stringify(old)===JSON.stringify(next)?old:next}
export function subscribeClubRefresh(refresh:()=>void,pollMs=30000):()=>void{
 if(typeof window==='undefined')return ()=>{};
 let timer:number|undefined,disposed=false;
 const schedule=()=>{if(disposed||document.visibilityState!=='visible')return;window.clearTimeout(timer);timer=window.setTimeout(()=>{if(!disposed&&document.visibilityState==='visible')refresh()},80)};
 const events=[EVENT,'pkr:approval-queue-changed','focus','pageshow','online'];
 events.forEach(name=>window.addEventListener(name,schedule));
 document.addEventListener('visibilitychange',schedule);
 const poll=pollMs>0?window.setInterval(schedule,pollMs):undefined;
 return()=>{disposed=true;window.clearTimeout(timer);if(poll!==undefined)window.clearInterval(poll);events.forEach(name=>window.removeEventListener(name,schedule));document.removeEventListener('visibilitychange',schedule)};
}
