import * as SecureStore from 'expo-secure-store';
import {getOfflineScope,nativeEnvironment,nativeRsvpKey} from './api';
import {shardedHandCache} from './sharded-hand-cache';
import {offlineCache} from './offline-cache';
import {readHandQueue,queueTail,replaceQueueTail,type HandQueue} from './offline-hand-queue';
import {auxScope,auxCashGame,cashAuxSnapshot,clockOrigin,readSessionAux,readAuxClock,type SessionAux} from './offline-session-aux';
import {readDraft,draftState,type SeatDraft} from './cash-drafts';
import {type OfflineClockRecord} from './offline-clock';
const store={get:(k:string)=>SecureStore.getItemAsync(k),set:(k:string,v:string)=>SecureStore.setItemAsync(k,v,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),remove:(k:string)=>SecureStore.deleteItemAsync(k)};
export const handRecoveryCache=shardedHandCache(store,'pkr_hands_'+nativeEnvironment);
export const clockRecoveryCache=offlineCache(store,'pkr_clock_'+nativeEnvironment,true);
const eq=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const locks=new Map<string,Promise<unknown>>();
export function withOfflineRecordLock<T>(id:string,work:()=>Promise<T>):Promise<T>{
 const prev=locks.get(id)??Promise.resolve(),next=prev.then(work,work),tail=next.catch(()=>undefined);
 locks.set(id,tail);
 void tail.then(()=>{if(locks.get(id)===tail)locks.delete(id);});
 return next;
}
const listeners=new Set<(id:string)=>void>();
export function subscribeOfflineRecords(fn:(id:string)=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};}
export function notifyOfflineRecords(id:string){for(const fn of listeners)fn(id);}
export async function assertIndependentWritable(id:string){
 const scope=await getOfflineScope();
 if(!scope)throw Error('Recover the verified offline sign-in before editing.');
 const data=await handRecoveryCache.list(scope,Date.now(),true);
 if(data.damaged)throw Error('Some local records cannot be opened. Review them before editing.');
 const row=data.rows.find(x=>x.id===id);
 if(row){const tail=queueTail(readHandQueue(row.raw,scope,Date.now(),true));if(tail.peer||tail.aux)throw Error('This table uses the shared journal. Make changes in its shared cash/clock panel, or restore records after transfer.');}
}
export const sharedDraftKey=(id:string,owner:string,seat:number)=>'draft.'+nativeRsvpKey(id,owner)+'.'+seat;
async function rawDrafts(q:HandQueue){return Promise.all(Array.from({length:15},(_,i)=>store.get(sharedDraftKey(q.id,q.owner,i+1))));}
function neutralClock(raw:string,q:HandQueue,allowExpired=false){
 const data=JSON.parse(raw);
 if(data.session!==q.session)throw Error('Clock belongs to another sign-in.');
 return readAuxClock({...data,session:auxScope},q,Date.now(),allowExpired);
}
async function rawClock(q:HandQueue){
 const data=await clockRecoveryCache.list(q.session,Date.now(),true);
 if(data.damaged)throw Error('Some local clock records cannot be opened.');
 return data.rows.find(x=>x.id===q.id)?.raw??null;
}
async function confirmScope(q:HandQueue){if(await getOfflineScope()!==q.session)throw Error('Sign-in changed.');}
export async function captureSharedRecords(q:HandQueue,standby=false){
 await confirmScope(q);
 const tail=queueTail(q);
 if(tail.aux){if(standby)throw Error('Resolve the existing shared records before reserving a standby.');return q;}
 const savedDrafts=await rawDrafts(q),clockRaw=await rawClock(q);
 if(standby&&savedDrafts.some(x=>x!==null))throw Error('Resolve independent standby cash drafts before pairing.');
 let aux:SessionAux|undefined;
 if(q.hands[0].cash&&q.hands[0].cashIdentityVersion===2&&!standby){
  const snapshot=cashAuxSnapshot(q.hands[0]),g=auxCashGame(snapshot);
  const drafts=savedDrafts.flatMap((raw,i)=>raw?[readDraft(raw,q.owner,g,i+1)]:[]);
  if(drafts.some(d=>draftState(d,g)!=='ready'||d.revision===undefined))throw Error('An independent draft conflicts with the verified cash origin.');
  aux={v:1,cash:{snapshot,initial:drafts,drafts}};
 }else if(!standby&&savedDrafts.some(x=>x!==null))throw Error('Prepare verified cash revisions before transferring independent drafts.');
 if(clockRaw){
  const record=neutralClock(clockRaw,q);
  if(standby&&record.local.anchor!==record.at)throw Error('Resolve the independently edited standby clock before pairing.');
  if(!standby){if(aux||!tail.tournamentEntriesRevision)throw Error('Prepared cash and clock records disagree.');aux={v:1,clock:{initial:record,record}};}
 }
 await confirmScope(q);
 return aux?replaceQueueTail(q,tail,{...tail,aux}):q;
}
export async function restoreSharedRecords(q:HandQueue){
 await confirmScope(q);
 const tail=queueTail(q);if(tail.peer||!tail.aux)throw Error('Recover recording authority before restoring shared records.');
 const a=readSessionAux(tail.aux,tail,Date.now(),true);
 if(a.cash){
  const old=await rawDrafts(q),g=auxCashGame(a.cash.snapshot);
  for(let i=0;i<old.length;i++)if(old[i]!==null){
   const d=readDraft(old[i]!,q.owner,g,i+1),initial=a.cash.initial.find(x=>x.seat===i+1),next=a.cash.drafts.find(x=>x.seat===i+1);
   if(!eq(d,initial)&&!eq(d,next))throw Error('Existing independent cash draft differs. No shared records have been overwritten.');
  }
  for(let i=1;i<=15;i++){
   await confirmScope(q);
   const k=sharedDraftKey(q.id,q.owner,i),d=a.cash.drafts.find(d=>d.seat===i);
   if(d){const value=JSON.stringify(d);await store.set(k,value);if(await store.get(k)!==value)throw Error('Shared cash draft was not confirmed. Retain and retry the journal.');}
   else if(old[i-1]!==null){await store.remove(k);if(await store.get(k)!==null)throw Error('Shared cash draft removal was not confirmed.');}
  }
 }
 if(a.clock){
  const old=await rawClock(q);
  if(old){
   const r=neutralClock(old,q,true);
   const pristine=r.local.anchor===r.at&&eq(clockOrigin(r),clockOrigin(a.clock.initial));
   if(!eq(r,a.clock.initial)&&!eq(r,a.clock.record)&&!pristine)throw Error('Existing independently changed clock differs. Retain the journal.');
  }
  const restored={...a.clock.record,session:q.session};
  await confirmScope(q);await clockRecoveryCache.save(q.session,q.id,restored.at,JSON.stringify(restored));
  const check=await rawClock(q);
  if(!check||!eq(neutralClock(check,q,true),a.clock.record))throw Error('Shared clock read-back not confirmed. Retain and retry.');
 }
 await confirmScope(q);
 const {aux,...next}=tail;
 return replaceQueueTail(q,tail,next,Date.now(),true);
}
