'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {api,getToken} from '@domain/api';
import {PushTestRetryError} from '@domain/push-test-retry';
import {deliveryEvidence,parseEvidence,confirmEvidence,evidenceKey,type Permission,type DevicePlatform,type DeliveryEvidence} from '@domain/device-delivery';
export type WebDelivery={permission:Permission;registered:boolean|null;platform:DevicePlatform;installed:boolean;evidence:DeliveryEvidence|null};
const empty:WebDelivery={permission:'unknown',registered:null,platform:'desktop',installed:false,evidence:null};
const changed='pkr:delivery-evidence-changed';
function browserFacts():WebDelivery{
 if(typeof window==='undefined')return empty;
 return {...empty,permission:typeof Notification==='undefined'?'unsupported':Notification.permission,platform:/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'ios':/android/i.test(navigator.userAgent)?'android':'desktop',installed:window.matchMedia('(display-mode: standalone)').matches||(navigator as Navigator&{standalone?:boolean}).standalone===true};
}
async function context(roomId:string,expectedMember?:string){
 const facts=browserFacts();let key:string|null=null,endpoint:string|null=null;
 const token=getToken();if(!roomId||!token)return {facts,key,endpoint,token};
 try{
  const me=await api.auth.me();if(!me.id||expectedMember&&me.id!==expectedMember||getToken()!==token)return {facts,key,endpoint,token};
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||facts.platform==='ios'&&!facts.installed)return {facts,key,endpoint,token};
  const r=await navigator.serviceWorker.getRegistration('/dashboard');
  if(!r){facts.registered=false;return {facts,key,endpoint,token}}
  if(!r.active||r.active.state!=='activated'||new URL(r.active.scriptURL).origin!==location.origin||new URL(r.active.scriptURL).pathname!=='/sw.js')return {facts,key,endpoint,token};
  const sub=await r.pushManager.getSubscription();if(!sub){facts.registered=false;return {facts,key,endpoint,token}}
  endpoint=sub.endpoint;
  try{const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([me.id,roomId,endpoint])));key=evidenceKey(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''));if(key)facts.evidence=parseEvidence(localStorage.getItem(key));}catch{}
  try{const result=await api.events.pushStatus(roomId,endpoint);facts.registered=typeof result.subscribed==='boolean'?result.subscribed:null}catch{facts.registered=null}
  if(getToken()!==token)return {facts:browserFacts(),key:null,endpoint:null,token:null};
 }catch{facts.registered=null}
 return {facts,key,endpoint,token};
}
export async function readWebDelivery(roomId:string,memberId?:string){return (await context(roomId,memberId)).facts}
function save(key:string|null,e:DeliveryEvidence):boolean{if(!key)return false;try{localStorage.setItem(key,JSON.stringify(e));if(localStorage.getItem(key)!==JSON.stringify(e))return false;window.dispatchEvent(new Event(changed));return true}catch{return false}}
export async function recordedWebTest(roomId:string,memberId?:string){
 const c=await context(roomId,memberId);
 if(!c.token||getToken()!==c.token||!c.endpoint||c.facts.permission!=='granted'||c.facts.registered!==true)throw Error('Permission and club registration must be verified before a real test.');
 try{const ack=await api.events.testPush(roomId,c.endpoint);if(getToken()===c.token)save(c.key,deliveryEvidence(ack));return ack;}
 catch(e){if(getToken()===c.token&&!(e instanceof PushTestRetryError)&&!(e instanceof Error&&/^Please wait \d+ seconds/.test(e.message)))save(c.key,deliveryEvidence(null));throw e;}
}
export async function confirmWebTest(roomId:string,memberId:string|undefined,expected:number){
 const c=await context(roomId,memberId);if(!c.key||!c.token||getToken()!==c.token||c.facts.registered!==true)throw Error('This test could not be verified for the current device.');
 const result=confirmEvidence(parseEvidence(localStorage.getItem(c.key)),expected);if(!result)throw Error('The saved test changed. Recheck before confirming receipt.');if(!save(c.key,result))throw Error('Receipt confirmation could not be saved on this device.');
}
export function useWebDelivery(roomId:string,memberId?:string,enabled=true){
 const scope=JSON.stringify([roomId,memberId||'',enabled]),liveScope=useRef(scope),generation=useRef(0);liveScope.current=scope;
 const [value,setValue]=useState<{scope:string;facts:WebDelivery;checking:boolean}>({scope:'',facts:empty,checking:true});
 const recheck=useCallback(async()=>{if(liveScope.current!==scope)return;const seq=++generation.current;if(!enabled||!roomId){setValue({scope,facts:browserFacts(),checking:false});return}setValue(v=>({scope,facts:v.scope===scope?v.facts:browserFacts(),checking:true}));const facts=await readWebDelivery(roomId,memberId);if(generation.current===seq&&liveScope.current===scope)setValue({scope,facts,checking:false});},[scope,enabled,roomId,memberId]);
 useEffect(()=>{void recheck();if(!enabled)return;const refresh=()=>{if(document.visibilityState==='visible')void recheck()};window.addEventListener('focus',refresh);window.addEventListener('pkr:push-changed',refresh);window.addEventListener(changed,refresh);window.addEventListener('storage',refresh);document.addEventListener('visibilitychange',refresh);return()=>{++generation.current;window.removeEventListener('focus',refresh);window.removeEventListener('pkr:push-changed',refresh);window.removeEventListener(changed,refresh);window.removeEventListener('storage',refresh);document.removeEventListener('visibilitychange',refresh)}},[recheck,enabled]);
 const facts=value.scope===scope?value.facts:empty;
 return {facts,checking:value.scope!==scope||value.checking,recheck,confirm:async()=>{if(!facts.evidence)throw Error('No verified test.');await confirmWebTest(roomId,memberId,facts.evidence.testedAt);await recheck()}};
}
