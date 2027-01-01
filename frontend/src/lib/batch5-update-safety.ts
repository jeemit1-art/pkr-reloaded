// Read-only update checks. Never clear stored sessions, queued actions or drafts.
type ReadStorage=Pick<Storage,'length'|'key'|'getItem'>;
export function pendingLocalActions(store:ReadStorage){
 const length=store.length;
 if(!Number.isSafeInteger(length)||length<0)throw Error('Local recovery storage is unavailable.');
 for(let i=0;i<length;i++){
  const key=store.key(i);if(key===null)throw Error('Local recovery storage changed.');
  if(key.startsWith('pkr_pending_conflict_v1_')){
   if(store.getItem(key)!==null)return true;
  }else if(key.startsWith('pkr_pending_v2_')){
   const value=store.getItem(key);if(value===null)throw Error('Local recovery storage changed.');
   const queue:unknown=JSON.parse(value);
   if(!Array.isArray(queue))throw Error('Local recovery records cannot be verified.');
   if(queue.length)return true;
  }
 }
 if(store.length!==length)throw Error('Local recovery storage changed.');
 return false;
}
export function isProtectedLiveRoute(path:string){
 return /^\/games\/[^/]+\/(play|tv)\/?$/.test(path)||/^\/games\/live\/[^/]+\/?$/.test(path)||/^\/instant(?:\/|$)/.test(path);
}
export type DraftGuard={blocked:()=>boolean;dispose:()=>void};
const editable='input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=reset]),textarea,select,[contenteditable=true]';
export function trackUpdateDrafts(doc:Document):DraftGuard{
 const edited=new WeakSet<Element>();
 const change=(event:Event)=>{
  const target=event.target as Element|null;
  if(target&&typeof target.matches==='function'&&target.matches(editable)&&!target.matches('[readonly],:disabled'))edited.add(target);
 };
 doc.addEventListener('input',change,true);doc.addEventListener('change',change,true);
 return {blocked:()=>{
  // Do not infer a successful write from DOM values. The user can finish and
  // close the edited screen. Track elements, never private form contents.
  if(Array.from(doc.querySelectorAll(editable)).some(el=>edited.has(el)))return true;
  return Array.from(doc.querySelectorAll('dialog[open],[role=dialog][aria-modal=true]')).some(el=>el.getClientRects().length>0);
 },dispose:()=>{doc.removeEventListener('input',change,true);doc.removeEventListener('change',change,true);}};
}
export const REFRESH_CONFIRMATION='Refresh PKR now? Finish any open drafts first. Saved games and payment records are unchanged.';
export type RefreshOutcome='refreshed'|'cancelled'|'live-game'|'offline'|'pending-actions'|'unsaved-draft'|'unverified';
type RefreshEnvironment={pathname:string;online:boolean;hasPendingActions?:()=>boolean;hasUnsavedDraft?:()=>boolean;confirm:(message:string)=>boolean;reload:()=>void};
export function refreshAppSafely(environment:RefreshEnvironment):RefreshOutcome{
 if(isProtectedLiveRoute(environment.pathname))return 'live-game';
 if(!environment.online)return 'offline';
 const blocked=():RefreshOutcome|null=>{
  try{if(environment.hasPendingActions?.())return 'pending-actions';if(environment.hasUnsavedDraft?.())return 'unsaved-draft';}catch{return 'unverified';}
  return null;
 };
 const first=blocked();if(first)return first;
 if(!environment.confirm(REFRESH_CONFIRMATION))return 'cancelled';
 const latest=blocked();if(latest)return latest;
 environment.reload();return 'refreshed';
}
export function refreshOutcomeMessage(outcome:RefreshOutcome):string{
 if(outcome==='live-game')return 'Finish or leave the live game before refreshing PKR.';
 if(outcome==='offline')return 'Connect to the internet before refreshing PKR.';
 if(outcome==='pending-actions')return 'Sync and reconcile the pending game changes before refreshing PKR.';
 if(outcome==='unsaved-draft')return 'Finish, save or cancel your open draft and leave the edited screen before refreshing PKR.';
 if(outcome==='unverified')return 'PKR could not verify pending changes. Please try again before refreshing.';
 if(outcome==='cancelled')return 'Refresh cancelled. Your current session is still open.';
 return '';
}
export type WorkspaceProfile='production'|'production-rehearsal'|'staging';
export function workspaceReleasePath(profile:WorkspaceProfile){
 return profile==='production'?'/pkr-app/workspace-proof.json':profile==='production-rehearsal'?'/pkr-app/review-proof.json':'/pkr-review/review-proof.json';
}
export async function checkWorkspaceRelease(profile:WorkspaceProfile,running:string,fetcher:typeof fetch=fetch,signal?:AbortSignal){
 if(!/^[a-f0-9]{40}$/.test(running)||!['production','production-rehearsal','staging'].includes(profile))throw Error('Workspace version is unavailable.');
 const response=await fetcher(workspaceReleasePath(profile),{cache:'no-store',credentials:'omit',redirect:'error',headers:{Accept:'application/json'},signal});
 if(!response.ok||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw Error('Latest workspace version could not be verified.');
 const value=await response.json();
 const entry=profile==='staging'?'/pkr-review/index.html':'/pkr-app/index.html';
 const origin=profile==='staging'?'https://api-staging.mypkr.app':'https://pkr-reloaded-worker.jeemit1.workers.dev';
 if(!value||value.schema!==1||value.environment!==profile||value.entry!==entry||value.api_origin!==origin||value.runtime!=='actual-clean-workspace'||value.sharedOrigin!==true||value.gameplay!=='existing'||value.serviceWorkerMigration!==false||value.billing!==false||value.defaultDashboard!==true||typeof value.commit!=='string'||!/^[a-f0-9]{40}$/.test(value.commit))throw Error('Latest workspace version could not be verified.');
 return {current:running,latest:value.commit as string,available:value.commit!==running};
}
