// D14 / N07: an in-memory reminder dismissal is scoped to an account and club.
// Route changes are not new app visits. No permissions or provider writes here.
export function createNotificationVisit(){
 const dismissed=new Set<string>(),listeners=new Set<()=>void>();
 let hidden=false;
 const emit=()=>listeners.forEach(fn=>fn());
 const reset=()=>{dismissed.clear();emit()};
 return {
  isDismissed:(scope:string)=>dismissed.has(scope),
  dismiss(scope:string){if(scope&&!dismissed.has(scope)){dismissed.add(scope);emit()}},
  registered(scope:string){if(dismissed.delete(scope))emit()},
  visibility(visible:boolean){if(!visible){hidden=true;return}if(hidden){hidden=false;reset()}},
  restored(){hidden=false;reset()},
  subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
 };
}
let browserVisit:ReturnType<typeof createNotificationVisit>|null=null;
export function browserNotificationVisit(){
 if(typeof window==='undefined')return null;
 if(!browserVisit){
  const visit=createNotificationVisit();
  browserVisit=visit;
  visit.visibility(document.visibilityState==='visible');
  // Keep listening during route transitions even with no mounted Home component.
  document.addEventListener('visibilitychange',()=>visit.visibility(document.visibilityState==='visible'));
  window.addEventListener('pageshow',e=>{if(e.persisted)visit.restored()});
 }
 return browserVisit;
}
