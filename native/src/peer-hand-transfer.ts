import {readHandQueue,queueTail,pendingQueue,replaceQueueTail,type HandQueue} from './offline-hand-queue.ts';
import {removeCashGuests} from './cash-hand-transition.ts';
import type {HandJournal} from './offline-hand.ts';
export const maxPeerPayload=2_000_000;
export type Pair={pair:string;secret:string};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function readPair(value:string):Pair{
 const m=value.trim().match(/^([a-f0-9]{32}):([a-f0-9]{64})$/);
 if(!m)throw Error('Enter the exact pairing code shown on the standby device.');
 return {pair:m[1],secret:m[2]};
}
export function noPeer(h:HandJournal):HandJournal{const {peer,...rest}=h;return rest;}
export function originalBase(h:HandJournal){
 const batch=h.start?.guests??h.start?.tournamentGuests??[];
 return [h.number,h.mode,h.start?.previous??null,h.start?.capacity??null,h.rosterHash,h.base,h.roster.filter(r=>!batch.some(g=>g[0]===r[0])),h.cash?removeCashGuests(h.cash,batch,h.start?.capacity??15):null,h.cashIdentityVersion??null,h.guestCapable??null,h.tournamentGuestTerms??null,h.tournamentGuestCutoff??1,h.termsCapable??null,h.anteCapable??null,h.tournamentEntriesRevision??null,h.stage?.levels??null,h.stage?.before??null];
}
export function standbyQueue(q:HandQueue,pair:Pair,now=Date.now()){
 readPair(pair.pair+':'+pair.secret);
 if(q.hands.length!==1||pendingQueue(q))throw Error('Prepare a clean standby recovery record before pairing.');
 const tail=queueTail(q);
 return replaceQueueTail(q,tail,{...tail,peer:{role:'standby',...pair}},now);
}
export function retireQueue(q:HandQueue,pair:Pair,now=Date.now()){
 readPair(pair.pair+':'+pair.secret);
 const tail=queueTail(q);
 if(tail.peer?.role==='retired'){
  if(tail.peer.pair!==pair.pair||tail.peer.secret!==pair.secret)throw Error('This source is already fenced to a different standby.');
  return readHandQueue(JSON.stringify(q),q.session,now);
 }
 if(tail.peer)throw Error('A standby cannot transfer recording authority.');
 return replaceQueueTail(q,tail,{...tail,peer:{role:'retired',...pair}},now);
}
export function outgoingCheckpoint(q:HandQueue,now=Date.now()){
 const tail=queueTail(q);
 if(tail.peer?.role!=='retired')throw Error('Fence the source before sending.');
 readHandQueue(JSON.stringify(q),q.session,now);
 const transfer={...q,session:'peer-transfer',hands:q.hands.map(h=>({...noPeer(h),session:'peer-transfer'}))};
 return JSON.stringify({v:1,pair:tail.peer.pair,queue:transfer});
}
export function receiveCheckpoint(standby:HandQueue,raw:string,now=Date.now()){
 if(raw.length>maxPeerPayload)throw Error('Checkpoint exceeds the transfer limit.');
 const tail=queueTail(standby),p=JSON.parse(raw);
 if(tail.peer?.role!=='standby'||standby.hands.length!==1||p?.v!==1||p.pair!==tail.peer.pair||!p.queue)throw Error('No matching standby authority.');
 const source=readHandQueue(JSON.stringify(p.queue),'peer-transfer',now);
 if(source.id!==standby.id||source.room!==standby.room||source.owner!==standby.owner||source.hands.some(h=>h.peer)||!equal(originalBase(source.hands[0]),originalBase(tail))||(!source.hands[0].start&&source.hands[0].hand!==tail.hand))throw Error('Different game, owner, or original hand evidence. No changes imported.');
 const result={...source,at:Math.min(source.at,standby.at),session:standby.session,hands:source.hands.map(h=>({...h,at:Math.min(source.at,standby.at),session:standby.session}))};
 return readHandQueue(JSON.stringify(result),standby.session,now);
}
export function privateAddress(s:string){
 const parts=s.trim().split('.');
 if(parts.length!==4||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>255||String(Number(p))!==p))throw Error('Enter a private IPv4 Wi-Fi address.');
 const [a,b]=parts.map(Number);
 if(!(a===10||a===172&&b>=16&&b<=31||a===192&&b===168))throw Error('Only a private local Wi-Fi address is supported.');
 return parts.join('.');
}
