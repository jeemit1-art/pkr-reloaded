import {assertAuxContinuity} from './offline-session-aux.ts';
import {readHandQueue,queueTail,replaceQueueTail,type HandQueue} from './offline-hand-queue.ts';
import {maxPeerPayload,privateAddress,readPair,noPeer,originalBase,type Pair} from './peer-hand-transfer.ts';
import type {PeerAuthority} from './offline-hand.ts';

type Live=NonNullable<PeerAuthority['live']>;
type Frame={v:2;kind:'checkpoint'|'release'|'detach';pair:string;source:string;target:string;sequence:number;queue:HandQueue;observer?:true};
export type LiveTarget=Pair&{target:string;acknowledged:number;observer:boolean};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const canonical=(q:HandQueue)=>({...q,session:'peer-transfer',at:0,hands:q.hands.map(h=>({...noPeer(h),session:'peer-transfer',at:0}))});
const update=(q:HandQueue,peer:PeerAuthority|undefined,now:number,allowExpired=false)=>{
 const tail=queueTail(q),h=noPeer(tail);
 return replaceQueueTail(q,tail,peer?{...h,peer}:h,now,allowExpired);
};
export function liveTargets(q:HandQueue):LiveTarget[]{const p=queueTail(q).peer,l=p?.live;if(!p||!l||!['primary','retired','closing'].includes(p.role))return [];const standby={pair:p.pair,secret:p.secret,target:l.target,acknowledged:l.acknowledged,observer:false};const observers=(l.observers??[]).map(o=>({...o,observer:true}));return p.role==='retired'?[...observers,standby]:[standby,...observers];}
export const liveFullyAcknowledged=(q:HandQueue|undefined)=>{const p=q&&queueTail(q).peer;return !!(q&&p?.live&&['primary','retired','closing'].includes(p.role)&&liveTargets(q).every(o=>o.acknowledged===p.live!.sequence));};
export const primaryReady=(q:HandQueue|undefined)=>!!(q&&queueTail(q).peer?.role==='primary'&&liveFullyAcknowledged(q));
export function beginLivePrimary(q:HandQueue,pair:Pair,source:string,target:string,now=Date.now(),observers:(Pair&{target:string})[]=[]){
 if(queueTail(q).peer)throw Error('This journal already has local device authority.');
 readPair(pair.pair+':'+pair.secret);
 const local=privateAddress(source),remote=privateAddress(target);
 if(local===remote)throw Error('Use two different device addresses.');
 if(observers.length>3)throw Error('Use at most three read-only observers.');
 const extra=observers.map(o=>({...readPair(o.pair+':'+o.secret),target:privateAddress(o.target),acknowledged:0}));
 return update(q,{role:'primary',...pair,live:{source:local,target:remote,sequence:1,acknowledged:0,...(extra.length?{observers:extra}:{})}},now);
}
export function advanceLivePrimary(before:HandQueue,next:HandQueue,now=Date.now()){
 const p=queueTail(before).peer;
 if(!p?.live||!primaryReady(before))throw Error('The latest checkpoint has not been acknowledged. Retry replication before recording again.');
 if(before.session!==next.session||before.owner!==next.owner||before.id!==next.id||before.room!==next.room||next.at!==before.at||next.hands.length<before.hands.length||next.hands.length>before.hands.length+1||!equal(before.hands.slice(0,-1).map(noPeer),next.hands.slice(0,before.hands.length-1).map(noPeer))||next.hands[before.hands.length-1]?.hand!==queueTail(before).hand)throw Error('The paired journal cannot remove or replace previous hands.');
 assertAuxContinuity(before,next);
 return update(next,{...p,live:{...p.live,sequence:p.live.sequence+1}},now);
}
export function retireLivePrimary(q:HandQueue,now=Date.now()){
 const p=queueTail(q).peer;
 if(!p?.live||!primaryReady(q))throw Error('Confirm the latest backup before transferring authority.');
 return update(q,{...p,role:'retired',live:{...p.live,sequence:p.live.sequence+1}},now,true);
}
export function liveFrame(q:HandQueue,now=Date.now(),pairId?:string){
 const p=queueTail(q).peer;
 if(!p?.live||!['primary','retired','closing'].includes(p.role))throw Error('No live primary checkpoint.');
 // Resend only existing durable observations after expiry; no edit path uses this exemption.
 readHandQueue(JSON.stringify(q),q.session,now,true);
 const target=liveTargets(q).find(o=>o.pair===(pairId??p.pair));if(!target)throw Error('Unknown paired device.');
 const frame:Frame={v:2,kind:p.role==='closing'?'detach':p.role==='retired'&&!target.observer?'release':'checkpoint',pair:target.pair,source:p.live.source,target:target.target,sequence:p.live.sequence,...(target.observer?{observer:true as const}:{}),queue:{...q,session:'peer-transfer',hands:q.hands.map(h=>({...noPeer(h),session:'peer-transfer'}))}};
 const raw=JSON.stringify(frame);
 if(raw.length>maxPeerPayload)throw Error('The encrypted journal exceeds the live transfer limit.');
 return raw;
}
export function acknowledgeLivePrimary(q:HandQueue,raw:string,hash:string,now=Date.now(),expectedPair?:string){
 const p=queueTail(q).peer,a=JSON.parse(raw);
 if(!p?.live||!['primary','retired','closing'].includes(p.role)||a?.v!==2||a.kind!=='ack'||a.pair!==(expectedPair??p.pair)||!liveTargets(q).some(t=>t.pair===a.pair)||a.sequence!==p.live.sequence||a.hash!==hash||!/^[a-f0-9]{64}$/.test(hash))throw Error('The standby did not acknowledge the exact saved checkpoint.');
 const l=p.live;
 return update(q,{...p,live:{...l,acknowledged:a.pair===p.pair?l.sequence:l.acknowledged,...(l.observers?{observers:l.observers.map(o=>o.pair===a.pair?{...o,acknowledged:l.sequence}:o)}:{})}},now,true);
}
export function readLiveCheckpoint(current:HandQueue,raw:string,localIP:string,now=Date.now()){
 if(raw.length>maxPeerPayload)throw Error('Checkpoint exceeds the transfer limit.');
 const p=queueTail(current).peer,f=JSON.parse(raw) as Frame;
 if(!p||!['standby','replica','released','observer','detached'].includes(p.role)||f?.v!==2||!['checkpoint','release','detach'].includes(f.kind)||f.pair!==p.pair||f.observer!==undefined&&f.observer!==true||f.observer===true&&f.kind!=='checkpoint'||p.role!=='standby'&&(p.role==='observer')!==(f.observer===true)||!Number.isSafeInteger(f.sequence)||f.sequence<1||privateAddress(f.target)!==privateAddress(localIP)||privateAddress(f.source)===f.target)throw Error('Checkpoint does not match the reserved standby.');
 const incoming=readHandQueue(JSON.stringify(f.queue),'peer-transfer',now,true);
 if(incoming.owner!==current.owner||incoming.id!==current.id||incoming.room!==current.room||incoming.hands.some(h=>h.peer))throw Error('Checkpoint belongs to a different game or host.');
 if(p.role==='standby'){
  if(f.sequence!==1||f.kind!=='checkpoint'||current.hands.length!==1||!equal(originalBase(incoming.hands[0]),originalBase(current.hands[0]))||!incoming.hands[0].start&&incoming.hands[0].hand!==current.hands[0].hand)throw Error('The first checkpoint does not match the prepared game.');
 }else{
  const old=p.live!;
  assertAuxContinuity(current,incoming);
  if(f.source!==old.source||f.target!==old.target||f.sequence<old.sequence||f.sequence>old.sequence+1)throw Error('Checkpoint is stale, missing or from another source.');
  if(f.sequence===old.sequence){
   if(f.kind!==(p.role==='released'?'release':p.role==='detached'?'detach':'checkpoint')||!equal(canonical(current),canonical(incoming)))throw Error('Two different histories have the same checkpoint sequence.');
  }else{
   if(p.role==='released'||p.role==='detached')throw Error('Recording authority has already been closed; reject further checkpoints.');
   if((f.kind==='release'||f.kind==='detach')&&!equal(canonical(current),canonical(incoming)))throw Error('A release or detach must match the last acknowledged journal exactly.');
   if(incoming.hands.length<current.hands.length||incoming.hands.length>current.hands.length+1||!equal(canonical(current).hands.slice(0,-1),canonical(incoming).hands.slice(0,current.hands.length-1))||incoming.hands[current.hands.length-1]?.hand!==queueTail(current).hand)throw Error('Checkpoint rewrites a previous hand.');
  }
 }
 const at=Math.min(current.at,incoming.at),next=readHandQueue(JSON.stringify({...incoming,at,session:current.session,hands:incoming.hands.map(h=>({...h,at,session:current.session}))}),current.session,now,true);
 const live:Live={source:f.source,target:f.target,sequence:f.sequence,acknowledged:f.sequence};
 return {next:update(next,{role:f.observer?'observer':f.kind==='release'?'released':f.kind==='detach'?'detached':'replica',pair:p.pair,secret:p.secret,live},now,true),source:f.source,sequence:f.sequence,pair:p.pair,released:f.kind==='release',detached:f.kind==='detach'};
}
export function emergencyPromote(q:HandQueue,sourcePhysicallyDisabled:boolean,now=Date.now()){
 const p=queueTail(q).peer;
 if(p?.role!=='replica'||!p.live||p.live.acknowledged!==p.live.sequence||!sourcePhysicallyDisabled)throw Error('A saved backup and confirmation that the original host is disabled are required.');
 return update(q,undefined,now,true);
}

// Keep a durable receipt on the receiving device until the operator resumes.
// Repeated release frames can then be acknowledged after network loss/restart.
export function confirmLiveRelease(q:HandQueue,now=Date.now()){
 const p=queueTail(q).peer;
 if(p?.role!=='released'||!p.live||p.live.sequence!==p.live.acknowledged)throw Error('No verified release receipt is saved on this device.');
 return update(q,undefined,now,true);
}

/** Removing an optional read-only display never alters the hand sequence,
 * source key or recovery standby. A removed observer can never promote. */
export function removeLiveObserver(q:HandQueue,pairId:string,now=Date.now()){
 const p=queueTail(q).peer,l=p?.live;
 if(!p||!l||!['primary','retired'].includes(p.role)||!l.observers?.some(o=>o.pair===pairId))throw Error('Only an optional observer can be disconnected.');
 const {observers,...rest}=l,remaining=observers.filter(o=>o.pair!==pairId);
 return update(q,{...p,live:{...rest,...(remaining.length?{observers:remaining}:{})}},now,true);
}
/** Close replication without transferring authority. The old standby is
 * durably fenced before acknowledging the exact unchanged final snapshot.
 * No gameplay edits or server reconciliation until that receipt is saved. */
export function beginLiveDetach(q:HandQueue,now=Date.now()){
 const p=queueTail(q).peer,l=p?.live;
 if(!p||p.role!=='primary'||!l||l.acknowledged!==l.sequence)throw Error('Confirm the recovery standby has the latest saved checkpoint before ending replication.');
 const {observers,...rest}=l;
 return update(q,{...p,role:'closing',live:{...rest,sequence:l.sequence+1}},now,true);
}
export function confirmDetachedPrimary(q:HandQueue,now=Date.now()){
 const p=queueTail(q).peer,l=p?.live;
 if(!p||p.role!=='closing'||!l||l.acknowledged!==l.sequence)throw Error('Wait for the standby to confirm its durable recording fence.');
 return update(q,undefined,now,true);
}
