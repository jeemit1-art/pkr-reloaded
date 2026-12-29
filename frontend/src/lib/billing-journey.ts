/** Browser-only navigation intent and saved entitlement presentation.
 * Never store payment credentials, create a charge or infer payment from a URL.
 */
export type HostPlan='starter'|'pro';
export type BillingReturn='returned'|'cancelled'|'ambiguous';
export type SavedAccess={id:string;plan:string;is_active:boolean;has_payment?:boolean;plan_expires_at?:number|null;free_game_available?:boolean;free_game_in_progress?:boolean;billing_portal_available?:boolean};
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const KEY='pkr_host_plan_intent_v2',LEGACY='pkr_host_plan_intent';
const MAX_AGE=30*60*1000;
export function planChoice(value:unknown):HostPlan|null{return value==='starter'||value==='pro'?value:null}
export function clearPlanIntent(storage:StorageLike){
  try{storage.removeItem(KEY);storage.removeItem(LEGACY);}catch{}
}
export function savePlanIntent(storage:StorageLike,plan:HostPlan,now=Date.now()){
  try{clearPlanIntent(storage);storage.setItem(KEY,JSON.stringify({plan,at:now}));}catch{}
}
export function takePlanIntent(storage:StorageLike,query:URLSearchParams,now=Date.now()):HostPlan|null{
  const explicit=planChoice(query.get('subscribe'));
  // An invite/room selection or checkout return takes priority over an old host prompt.
  const otherJourney=['room','group','scanInvite','upgraded','upgrade_cancelled','invite','view'].some(k=>query.has(k));
  let saved:HostPlan|null=null;
  try{
    const value=JSON.parse(storage.getItem(KEY)||'null');
    if(value&&Number.isSafeInteger(value.at)&&value.at<=now&&now-value.at<=MAX_AGE)
      saved=planChoice(value.plan);
  }catch{}
  clearPlanIntent(storage);
  return otherJourney?null:explicit||saved;
}
export function returnKind(query:URLSearchParams):BillingReturn|null{
  const yes=query.getAll('upgraded'),no=query.getAll('upgrade_cancelled');
  if(!yes.length&&!no.length)return null;
  if(yes.length===1&&yes[0]==='1'&&!no.length)return 'returned';
  if(no.length===1&&no[0]==='1'&&!yes.length)return 'cancelled';
  return 'ambiguous';
}
export function withoutQueryKeys(href:string,keys:string[]){
  const url=new URL(href);
  for(const key of keys)url.searchParams.delete(key);
  return url.pathname+url.search+url.hash;
}
export function hasVerifiedPaidAccess(user:SavedAccess,now=Math.floor(Date.now()/1000)){
  return (user.plan==='starter'||user.plan==='pro')&&user.is_active===true&&user.has_payment===true&&
    Number.isSafeInteger(user.plan_expires_at)&&Number(user.plan_expires_at)>now;
}
export function billingAccessLabel(user:SavedAccess,now=Math.floor(Date.now()/1000)){
  if(user.plan==='lifetime')return 'Lifetime host access';
  if(hasVerifiedPaidAccess(user,now))return (user.plan==='pro'?'Pro':'Starter')+' host access active';
  if(user.has_payment)return 'Subscription needs attention';
  if(user.free_game_in_progress)return 'Free first game in progress';
  if(user.free_game_available)return 'One free cash game available';
  return 'No active paid host plan';
}
export async function refreshSavedAccess<T extends SavedAccess>(userId:string,read:()=>Promise<T>,signal:AbortSignal,
  attempts=4,delay=1500,onRead?:(user:T)=>void):Promise<'active'|'pending'|'unavailable'|'cancelled'>{
  let readable=false;
  for(let n=0;n<Math.min(Math.max(attempts,1),6);n++){
    if(signal.aborted)return 'cancelled';
    try{
      const value=await read();
      if(signal.aborted)return 'cancelled';
      if(value.id!==userId)return 'unavailable';
      readable=true;onRead?.(value);
      if(hasVerifiedPaidAccess(value))return 'active';
      if(value.plan==='lifetime')return 'active';
    }catch{if(signal.aborted)return 'cancelled';}
    if(n+1>=attempts)break;
    await new Promise<void>(resolve=>{
      if(signal.aborted){resolve();return;}
      const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve()};
      const timer=setTimeout(finish,Math.max(0,delay));
      signal.addEventListener('abort',finish,{once:true});
    });
  }
  return signal.aborted?'cancelled':readable?'pending':'unavailable';
}
export function approvedSupportAddress(value:unknown):string|null{
  return typeof value==='string'&&/^[a-z0-9][a-z0-9._+-]{0,63}@mypkr\.app$/i.test(value)?value:null;
}

export const LEGAL_POLICY_VERSION='2026-12-25-v1';
// Public environment values only. A backend approval alone cannot present a
// new checkout if the served legal identity or version is missing.
export function legalPolicyPublished(version:unknown,operator:unknown,privacy:unknown,support:unknown){
  return version===LEGAL_POLICY_VERSION&&typeof operator==='string'&&operator.trim().length>0&&
    !!approvedSupportAddress(privacy)&&!!approvedSupportAddress(support);
}
