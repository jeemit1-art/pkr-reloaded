// Verify persisted settings, including a write whose acknowledgement was lost.
export type QuietSetting={start_hour:number;end_hour:number;timezone:string};
type Preferences={available:boolean;preferences:{category:string;enabled:boolean}[]};
type Quiet={available:boolean;quiet:QuietSetting|null};
export function preferenceMatches(r:Preferences,category:string,enabled:boolean){
 if(r?.available!==true||!Array.isArray(r.preferences)||r.preferences.some(p=>!p||typeof p.category!=='string'||typeof p.enabled!=='boolean')||new Set(r.preferences.map(p=>p.category)).size!==r.preferences.length)throw Error('Saved alert preferences could not be verified.');
 const item=r.preferences.find(p=>p.category===category);if(!item)throw Error('This alert category is unavailable.');
 return item.enabled===enabled;
}
export function quietMatches(r:Quiet,desired:QuietSetting|null){
 if(r?.available!==true)throw Error('Saved quiet hours could not be verified.');
 const q=r.quiet;
 if(q!==null&&(!q||!Number.isInteger(q.start_hour)||q.start_hour<0||q.start_hour>23||!Number.isInteger(q.end_hour)||q.end_hour<0||q.end_hour>23||typeof q.timezone!=='string'||!q.timezone.trim()))throw Error('Saved quiet hours could not be verified.');
 return desired===null?q===null:!!q&&q.start_hour===desired.start_hour&&q.end_hour===desired.end_hour&&q.timezone===desired.timezone;
}
export async function confirmSavedSetting<T>(read:()=>Promise<T>,write:()=>Promise<unknown>,matches:(r:T)=>boolean,active:()=>boolean):Promise<T>{
 const check=()=>{if(!active())throw Error('Account or club changed. Reopen settings.')};
 check();const before=await read();check();if(matches(before))return before;
 try{await write()}catch{/* A lost reply is not proof that the write failed. */}
 check();let after:T;
 try{after=await read()}catch{throw Error('The saved change could not be checked. Retry to check the current setting before another save.')}
 check();if(!matches(after))throw Error('The requested change is not confirmed in saved settings. Review and retry.');
 return after;
}
