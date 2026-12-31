// N01: a UI safeguard only. The authenticated Worker remains authoritative.
// Never persist a JWT, endpoint, subscription key or delivery claim here.
export const PUSH_TEST_COOLDOWN_SECONDS=60;
const MAX_RETRY_SECONDS=600;
const STORAGE_PREFIX='pkr:push-test-retry:v1:';
export type PushTestAck={accepted:boolean;meaning:string;retry_after_seconds?:number};
export function normalisePushRetry(value:unknown):number {
 const n=typeof value==='number'?value:typeof value==='string'&&/^\d{1,3}$/.test(value)?Number(value):NaN;
 return Number.isSafeInteger(n)&&n>=PUSH_TEST_COOLDOWN_SECONDS&&n<=MAX_RETRY_SECONDS?n:PUSH_TEST_COOLDOWN_SECONDS;
}
export class PushTestRetryError extends Error {
 readonly retrySeconds:number;
 constructor(value:unknown){const seconds=normalisePushRetry(value);super('Please wait '+seconds+' seconds before testing again.');this.name='PushTestRetryError';this.retrySeconds=seconds;}
}
// Decode the existing JWT subject only for presentation scoping. This is NOT
// authentication, authorisation, membership verification or a saved credential.
export function pushTestScope(roomId:string,token:string|null):string {
 if(!roomId||roomId.length>128)return '';
 let sub='';
 if(token){try{const payload=token.split('.')[1];if(payload&&payload.length<=16384){const value=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));if(typeof value.sub==='string'&&value.sub.length<=128)sub=value.sub;}}catch{/* synthetic/unknown session: memory-only fallback */}}
 return JSON.stringify([roomId,sub]);
}
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export function createPushTestRetry(now:()=>number=Date.now,storage:()=>Store|null=()=>{try{return typeof window==='undefined'?null:window.sessionStorage}catch{return null}}){
 const until=new Map<string,number>(),pending=new Set<string>(),listeners=new Set<()=>void>();
 const persistent=(scope:string)=>{try{const value=JSON.parse(scope);return Array.isArray(value)&&value.length===2&&typeof value[1]==='string'&&!!value[1]}catch{return false}};
 function publish(){for(const listener of [...listeners])listener()}
 function seconds(scope:string):number {
  if(!scope)return 0;
  const t=now();let end=until.get(scope)||0;
  if(persistent(scope)){try{const stored=Number(storage()?.getItem(STORAGE_PREFIX+scope)||0);if(Number.isFinite(stored))end=Math.max(end,stored)}catch{/* unavailable storage does not block the app */}}
  const remaining=Math.min(MAX_RETRY_SECONDS,Math.max(0,Math.ceil((end-t)/1000)));
  return pending.has(scope)?Math.max(1,remaining):remaining;
 }
 function set(scope:string,interval:number){
  if(!scope)return;
  const end=now()+interval*1000;until.set(scope,end);
  if(persistent(scope)){try{storage()?.setItem(STORAGE_PREFIX+scope,String(end))}catch{}}
 }
 function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)}}
 async function run<T extends PushTestAck>(scope:string,request:()=>Promise<T>):Promise<T>{
  if(!scope)throw Error('Choose a club before sending a notification test.');
  const remaining=seconds(scope);if(remaining||pending.has(scope))throw Error('Please wait '+Math.max(1,remaining)+' seconds before testing again.');
  for(const [key,end] of until)if(end<=now()&&!pending.has(key))until.delete(key);
  pending.add(scope);set(scope,PUSH_TEST_COOLDOWN_SECONDS);publish();let interval=PUSH_TEST_COOLDOWN_SECONDS;
  try{const response=await request();interval=normalisePushRetry(response.retry_after_seconds);return response}
  catch(error){if(error instanceof PushTestRetryError)interval=error.retrySeconds;throw error}
  finally{pending.delete(scope);set(scope,interval);publish()}
 }
 return {seconds,subscribe,run};
}
export const pushTestRetry=createPushTestRetry();
export function pushTestButtonLabel(seconds:number,readyLabel:string,busy=false):string {
 return busy?'Sending…':seconds>0?'Retry in '+seconds+'s':readyLabel;
}
