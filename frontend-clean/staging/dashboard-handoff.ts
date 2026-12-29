// This module is copied only into the archived, credential-free branded
// staging candidate. Production and the original gameplay routes never use it.
type Entry={origin:string;pathname:string;search:string;hash:string;online:boolean;pendingPlan:boolean};
export type Profile='staging'|'production';
const activeProfile:Profile=process.env.NEXT_PUBLIC_PKR_PRODUCTION_WORKSPACE==='1'?'production':'staging';
const originFor=(profile:Profile)=>profile==='production'?'https://mypkr.app':'https://staging.mypkr.app';
const targetFor=(profile:Profile)=>profile==='production'?'/pkr-app/index.html':'/pkr-review/index.html';
export const redesignedDashboard=targetFor(activeProfile);
export function eligibleDashboard(entry:Entry,profile:Profile=activeProfile){
 if(entry.origin!==originFor(profile)||entry.pathname!=='/dashboard'||entry.hash||!entry.online||entry.pendingPlan)return false;
 const q=new URLSearchParams(entry.search),keys=Array.from(q.keys());
 return keys.length===0||(keys.length===1&&keys[0]==='code'&&Boolean(q.get('code')));
}
export function captureDashboardEntry():Entry{
 let pendingPlan=true;
 try{pendingPlan=Boolean(sessionStorage.getItem('pkr_host_plan_intent_v2')||sessionStorage.getItem('pkr_host_plan_intent'))}catch{}
 return {origin:location.origin,pathname:location.pathname,search:location.search,hash:location.hash,online:navigator.onLine,pendingPlan};
}
export function verifiedDashboardTarget(initial:Entry,me:{id?:string},rooms:readonly {id?:string;role?:string;status?:string}[],current:Entry,profile:Profile=activeProfile){
 // The original dashboard must have completed its own authentication and
 // stripped the OAuth code. An explicitly empty saved list can now enter
 // the guided first-use screen; archived/unknown memberships retain legacy.
 if(!eligibleDashboard(initial,profile)||!eligibleDashboard(current,profile)||current.search||!me.id||!Array.isArray(rooms))return null;
 if(rooms.length>0&&!rooms.some(r=>r?.id&&r.status==='active'&&['host','cohost','member'].includes(r.role||'')))return null;
 return targetFor(profile);
}
