
import {readHandJournal,pendingHand,localHandId,type HandJournal} from './offline-hand.ts';
import {resultAccounting,type LocalOpening} from './offline-hand-accounting.ts';
export const offlineHandLimit=12;
export type HandQueue={v:2;session:string;owner:string;id:string;room:string;at:number;hands:HandJournal[]};
export const queueTail=(q:HandQueue)=>q.hands[q.hands.length-1];
export const pendingQueue=(q:HandQueue)=>q.hands.some(pendingHand);
export function singleHandQueue(h:HandJournal):HandQueue{return {v:2,session:h.session,owner:h.owner,id:h.id,room:h.room,at:h.at,hands:[h]};}
function closing(h:HandJournal):LocalOpening[]{
 if(!h.result||!h.stack)throw Error('Record the actual previous full-hand result before continuing.');
 const a=resultAccounting(h,h.result.choices).audit;
 const rows=a.stacks.map(s=>[s.seat_number,s.closing_chips] as LocalOpening).sort((a,b)=>a[0]-b[0]);
 if(a.unsettled_pot_chips!==0||rows.some(p=>p[1]<1||p[1]>1000000000))throw Error('A player has no chips or counts exceed the supported limit. Reconnect to reconcile rebuys, eliminations or seat changes.');
 return rows;
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function readHandQueue(raw:string,scope:string,now=Date.now(),allowExpired=false):HandQueue{
 const p=JSON.parse(raw);
 if(p?.v===1)return singleHandQueue(readHandJournal(raw,scope,now,allowExpired));
 if(!p||p.v!==2||p.session!==scope||!Array.isArray(p.hands)||p.hands.length<1||p.hands.length>offlineHandLimit)throw Error('Invalid local hand queue.');
 const q=p as HandQueue,ids=new Set<string>(),results=new Set<string>(),actions=new Set<string>();
 const first=readHandJournal(JSON.stringify(q.hands[0]),scope,now,allowExpired);
 for(let i=0;i<q.hands.length;i++){
  const h=readHandJournal(JSON.stringify(q.hands[i]),scope,now,allowExpired);
  if(h.owner!==q.owner||h.id!==q.id||h.room!==q.room||h.at!==q.at||h.rosterHash!==first.rosterHash||!equal(h.roster,first.roster)||ids.has(h.hand)||h.result&&results.has(h.result.id))throw Error('Local hands have inconsistent table or result identities.');
  ids.add(h.hand);if(h.result)results.add(h.result.id);
  for(const a of h.actions){if(actions.has(a.id))throw Error('Duplicate observed action across local hands.');actions.add(a.id);}
  if(i){
   const prev=q.hands[i-1],c=h.start?.continuation;
   if(!prev.result||!prev.stack||!h.start||!c||h.number!==prev.number+1||h.start.previous!==prev.number||c.hand!==prev.hand||c.result!==prev.result.id||h.start.capacity!==prev.stack.layout.capacity||!equal(c.opening,closing(prev)))throw Error('Local hand sequence or chip continuity changed.');
  }
 }
 return q;
}
export function replaceQueueTail(q:HandQueue,record:HandJournal,next:HandJournal,now=Date.now()){
 if(!equal(queueTail(q),record)||record.hand!==next.hand||record.number!==next.number)throw Error('Local hand changed. Reload before editing.');
 return readHandQueue(JSON.stringify({...q,hands:[...q.hands.slice(0,-1),next]}),q.session,now);
}
export function appendLocalHand(q:HandQueue,handId:string,emptyHash:string,now=Date.now()){
 readHandQueue(JSON.stringify(q),q.session,now);
 if(q.hands.length>=offlineHandLimit)throw Error('Twelve local hands are queued. Reconnect and reconcile before continuing.');
 const prev=queueTail(q);
 if(!prev.result||!prev.stack||!localHandId(handId)||prev.number>=1000000)throw Error('Finish the previous local hand first.');
 const next:HandJournal={v:1,session:q.session,owner:q.owner,id:q.id,room:q.room,at:q.at,hand:handId,number:prev.number+1,mode:'full',
  roster:prev.roster,rosterHash:prev.rosterHash,base:{hash:emptyHash,count:0,last:null,street:'pre',pot:0,board:[]},board:[],actions:[],
  start:{capacity:prev.stack.layout.capacity,previous:prev.number,continuation:{hand:prev.hand,result:prev.result.id,opening:closing(prev)}}};
 return readHandQueue(JSON.stringify({...q,hands:[...q.hands,next]}),q.session,now);
}
// Remove only the oldest explicitly read-back-confirmed hand. The remaining
// queue is still one crash-safe cache record and retains its original lease.
export function removeConfirmedHand(q:HandQueue,hand:string,now=Date.now()):HandQueue|null{
 if(q.hands[0].hand!==hand||!pendingHand(q.hands[0]))throw Error('Reconcile local hands in order.');
 return q.hands.length===1?null:readHandQueue(JSON.stringify({...q,hands:q.hands.slice(1)}),q.session,now,true);
}
