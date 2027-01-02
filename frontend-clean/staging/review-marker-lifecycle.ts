// Staging-only document lifecycle. Do not let a departing document retain
// React timers, observers, dialogs or private-workspace subscriptions while
// WebKit tears down its rendering context. A history-cache suspension is
// different: retain the mounted workspace so Back/Forward can restore it.
// No network request, credential change, mutation, reload or unload prompt.
type ReviewRoot={unmount:()=>void};
type PageEvents=Pick<Window,'addEventListener'|'removeEventListener'>;
export function disposeStagingRootOnExit(root:ReviewRoot,events:PageEvents=window){
 let disposed=false;
 const exit=(event:PageTransitionEvent)=>{
  if(event.persisted||disposed)return;
  disposed=true;
  events.removeEventListener('pagehide',exit);
  root.unmount();
 };
 events.addEventListener('pagehide',exit);
 return ()=>events.removeEventListener('pagehide',exit);
}
