// Never inspect or delete private recovery payloads during sign-out. The
// encrypted fixed-slot pointers are sufficient to require explicit review.
export function recoveryPointerKeys(environment:string){
 if(!['production','staging','unconfigured'].includes(environment))throw Error('Device environment cannot be verified.');
 const root='pkr_offline_'+environment;
 const prefixes=[root+'.tables','pkr_clock_'+environment,'pkr_hands_'+environment,'pkr_hands_'+environment+'.v3'];
 return [root,...prefixes.flatMap(p=>Array.from({length:6},(_,i)=>p+'.'+i+'.head'))];
}
export async function assertNoRetainedRecovery(environment:string,read:(key:string)=>Promise<string|null>){
 // Even an expired or malformed pointer may be an unsynchronised record.
 // Other-account pointers must not be silently deleted on account switch.
 for(const key of recoveryPointerKeys(environment)){
  let raw:string|null;
  try{raw=await read(key)}catch{throw Error('Saved offline recovery could not be checked. Unlock this device and try again.');}
  if(raw!==null)throw Error('Review and reconcile or explicitly remove retained offline tables, hands and clocks before signing out or switching accounts.');
 }
}
