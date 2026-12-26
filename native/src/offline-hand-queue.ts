import {validateAuxQueue} from './offline-session-aux.ts';
import {readHandStage,advanceHandStage,type HandStage} from './hand-stage.ts';
import {reviewEntryBatch,readEntryPolicy,type ObservedTournamentEntry} from './tournament-entry-observations.ts';
import {tournamentContinuation,type ObservedElimination} from './tournament-hand-transition.ts';

import {readHandJournal,pendingHand,pendingBoundary,localHandId,tournamentRegistrationAvailable,type HandJournal} from './offline-hand.ts';
import {resultAccounting,localCompletion,type LocalOpening} from './offline-hand-accounting.ts';
import {suggestNextDealer} from './poker/hand-start-layout.ts';
import {carriedOpening,observedRebuys,observedSeatMoves,projectCashRebuys,projectCashGuests,guestOpening,readGuestPrefix,reviewTournamentGuests,type ObservedGuest,type ObservedRebuy,type SeatMove} from './cash-hand-transition.ts';
import {sessionHandLimit} from './sharded-hand-cache.ts';
export const offlineHandLimit=sessionHandLimit;
export type HandQueue={v:2;session:string;owner:string;id:string;room:string;at:number;hands:HandJournal[]};
export const queueTail=(q:HandQueue)=>q.hands[q.hands.length-1];
export const pendingQueue=(q:HandQueue)=>q.hands.some(h=>!!h.peer||!!h.aux||pendingHand(h)||pendingBoundary(h));
export function singleHandQueue(h:HandJournal):HandQueue{return {v:2,session:h.session,owner:h.owner,id:h.id,room:h.room,at:h.at,hands:[h]};}
function closing(h:HandJournal):LocalOpening[]{
 if(!h.result||!h.stack)throw Error('Record the actual previous full-hand result before continuing.');
 const a=resultAccounting(h,h.result.choices).audit;
 const rows=a.stacks.map(s=>[s.seat_number,s.closing_chips] as LocalOpening).sort((a,b)=>a[0]-b[0]);
 if(a.unsettled_pot_chips!==0)throw Error('The previous hand is not fully accounted for.');
 return rows;
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function entryPolicyForStage(prev:HandJournal,stage?:HandStage){return prev.tournamentEntryPolicy&&stage?readEntryPolicy([stage.after[1],...prev.tournamentEntryPolicy.slice(1)]):prev.tournamentEntryPolicy;}
function followingEvidence(prev:HandJournal,raw:ObservedRebuy[]=[],rawMoves:SeatMove[]=[],rawEliminations:ObservedElimination[]=[],rawEntries:ObservedTournamentEntry[]=[],stage?:HandStage,rawGuests:ObservedGuest[]=[],rawTournamentGuests:ObservedGuest[]=[]){
 if(rawGuests.length&&(!prev.cash||!prev.guestCapable||prev.cashIdentityVersion!==2||prev.tournamentEntriesRevision))throw Error('Prepare a verified cash table for new guests.');
 if(prev.tournamentEntriesRevision){
  if(raw.length||rawMoves.length)throw Error('Reconnect to review additional tournament entries or seat changes.');
  const entries=reviewEntryBatch(rawEntries,entryPolicyForStage(prev,stage),prev.roster,rawEliminations.map(e=>e[0]));
  const prefix=[...(prev.tournamentEntryPrefix??[]),...entries];
  if(prefix.length>120||new Set(prefix.map(e=>e[0])).size!==prefix.length)throw Error('Duplicate or excessive additional entry receipts. Reconnect to reconcile.');
  const e=tournamentContinuation(prev.roster,closing(prev),rawEliminations,false,entries);
  const guests=reviewTournamentGuests(rawTournamentGuests,prev.tournamentGuestTerms??[1,0],prev.stack?.layout.capacity??15);
  if(guests.length&&(!prev.tournamentGuestTerms||prev.tournamentGuestClosed||!stage||stage.before[1]>(prev.tournamentGuestCutoff??1)||stage.after[1]>(prev.tournamentGuestCutoff??1)||prefix.length||e.eliminated.length||guests.some(g=>e.roster.some(r=>r[0]===g[0]||r[1]===g[1]))))throw Error('Late registration is closed or conflicts with a registered seat.');
  const roster=[...e.roster,...guests.map(g=>[g[0],g[1],1] as HandJournal['roster'][number])].sort((a,b)=>a[1]-b[1]);
  return {cash:undefined,roster,opening:guestOpening(e.opening,guests,prev.stack?.layout.capacity??15,true),rebuys:[],moves:[],eliminations:e.eliminated,entries,prefix};
 }
 if(rawTournamentGuests.length)throw Error('Verified tournament registration is required.');
 if(rawEntries.length)throw Error('Verified tournament entry evidence is required.');
 if(rawEliminations.length)throw Error('Prepare verified tournament entry evidence before recording offline eliminations.');
 if((raw.length||rawMoves.length)&&!prev.cash)throw Error('Prepare the cash table online with verified financial revisions before recording a change.');
 if(rawMoves.length&&prev.cashIdentityVersion!==2)throw Error('Reprepare the older cash journal before moving seats.');
 const capacity=prev.stack?.layout.capacity??15;
 const rebuys=prev.cash?observedRebuys(raw,prev.cash):[];
 const moves=prev.cash?observedSeatMoves(rawMoves,prev.cash,capacity):[];
 const cash=prev.cash?projectCashGuests(projectCashRebuys(prev.cash,rebuys,moves,capacity),rawGuests,capacity):undefined;
 const roster=cash?cash.map(p=>[p[0],p[1],p[2]] as HandJournal['roster'][number]):prev.roster;
 return {cash,roster,opening:guestOpening(carriedOpening(closing(prev),rebuys,moves),rawGuests,capacity),rebuys,moves,eliminations:[] as ObservedElimination[],entries:[] as ObservedTournamentEntry[],prefix:[] as ObservedTournamentEntry[]};
}
export function readHandQueue(raw:string,scope:string,now=Date.now(),allowExpired=false):HandQueue{
 const p=JSON.parse(raw);
 if(p?.v===1)return singleHandQueue(readHandJournal(raw,scope,now,allowExpired));
 if(!p||p.v!==2||p.session!==scope||!Array.isArray(p.hands)||p.hands.length<1||p.hands.length>offlineHandLimit)throw Error('Invalid local hand queue.');
 const q=p as HandQueue,ids=new Set<string>(),results=new Set<string>(),actions=new Set<string>(),eliminations=new Set<string>();
 const first=readHandJournal(JSON.stringify(q.hands[0]),scope,now,allowExpired);
 for(let i=0;i<q.hands.length;i++){
  const h=readHandJournal(JSON.stringify(q.hands[i]),scope,now,allowExpired);
  if(h.owner!==q.owner||h.id!==q.id||h.room!==q.room||h.at!==q.at||h.rosterHash!==first.rosterHash||h.cashIdentityVersion!==first.cashIdentityVersion||h.tournamentEntriesRevision!==first.tournamentEntriesRevision||!!h.stage!==!!first.stage||!equal(h.stage?.levels,first.stage?.levels)||!equal(h.stage?h.tournamentEntryPolicy?.slice(1):h.tournamentEntryPolicy,first.stage?first.tournamentEntryPolicy?.slice(1):first.tournamentEntryPolicy)||h.termsCapable!==first.termsCapable||h.anteCapable!==first.anteCapable||h.guestCapable!==first.guestCapable||!equal(h.tournamentGuestTerms,first.tournamentGuestTerms)||h.tournamentGuestCutoff!==first.tournamentGuestCutoff||h.peer&&i!==q.hands.length-1||ids.has(h.hand)||h.result&&results.has(h.result.id))throw Error('Local hands have inconsistent table or result identities.');
  ids.add(h.hand);if(h.result)results.add(h.result.id);
  for(const a of h.actions){if(actions.has(a.id))throw Error('Duplicate observed action across local hands.');actions.add(a.id);}
  if(h.terminal&&i!==q.hands.length-1)throw Error('No hand can follow a recorded tournament finish.');
  for(const e of [...(h.start?.continuation?.eliminations??[]),...(h.terminal?.eliminations??[])]){if(eliminations.has(e[2]))throw Error('Duplicate observed elimination across local hands.');eliminations.add(e[2]);}
  if(i){
   const prev=q.hands[i-1],c=h.start?.continuation;
   if(!prev.result||!prev.stack||!h.start||!c||h.number!==prev.number+1||h.start.previous!==prev.number||c.hand!==prev.hand||c.result!==prev.result.id||h.start.capacity!==prev.stack.layout.capacity)throw Error('Local hand sequence changed.');
   if(h.stage&&(!prev.stage||!equal(h.stage.before,prev.stage.after)))throw Error('Recorded stage chain changed.');
   const expected=followingEvidence(prev,c.rebuys??[],c.moves??[],c.eliminations??[],c.entries??[],h.stage,h.start.guests??[],h.start.tournamentGuests??[]);
   if(!equal(h.tournamentGuestPrefix??[],[...(prev.tournamentGuestPrefix??[]),...(h.start.tournamentGuests??[])]))throw Error('Tournament guest chain changed.');
   const closed=!!(prev.tournamentGuestTerms&&(prev.tournamentGuestClosed||!h.stage||h.stage.after[1]>(prev.tournamentGuestCutoff??1)||expected.entries.length||expected.eliminations.length));
   if(!!h.tournamentGuestClosed!==closed)throw Error('Tournament registration closure changed.');
   if(!equal(h.cashGuestPrefix??[],[...(prev.cashGuestPrefix??[]),...(h.start.guests??[])]))throw Error('Provisional guest chain changed.');
   if(!equal(c.opening,expected.opening)||!equal(h.cash,expected.cash)||!equal(h.roster,expected.roster)||!equal(c.rebuys??[],expected.rebuys)||!equal(c.moves??[],expected.moves)||!equal(c.eliminations??[],expected.eliminations)||!equal(c.entries??[],expected.entries)||!equal(h.tournamentEntryPrefix??[],expected.prefix))throw Error('Local chip or cash continuity changed.');
  }
 }
 validateAuxQueue(q,now,allowExpired);
 return q;
}
export function replaceQueueTail(q:HandQueue,record:HandJournal,next:HandJournal,now=Date.now(),allowExpired=false){
 if(!equal(queueTail(q),record)||record.hand!==next.hand||record.number!==next.number)throw Error('Local hand changed. Reload before editing.');
 return readHandQueue(JSON.stringify({...q,hands:[...q.hands.slice(0,-1),next]}),q.session,now,allowExpired);
}
export function appendLocalHand(q:HandQueue,handId:string,emptyHash:string,now=Date.now(),rebuys:ObservedRebuy[]=[],moves:SeatMove[]=[],eliminations:ObservedElimination[]=[],entries:ObservedTournamentEntry[]=[],requestedStage?:HandStage){
 readHandQueue(JSON.stringify(q),q.session,now);
 if(q.hands.length>=offlineHandLimit)throw Error('The local hand queue is full. Reconnect and reconcile before continuing.');
 const prev=queueTail(q);
 if(prev.peer&&prev.peer.role!=='primary')throw Error('This device is read-only.');
 if(prev.terminal)throw Error('The tournament finish is already recorded.');
 if(!prev.result||!prev.stack||!localHandId(handId)||prev.number>=1000000)throw Error('Finish the previous local hand first.');
 const completion=localCompletion(prev);if(!completion.ready)throw Error(completion.reason);
 const stage=prev.stage?readHandStage(requestedStage??advanceHandStage(prev.stage,prev.stage.after[1],Math.floor(now/1000)),Math.floor(now/1000)):undefined;
 if(requestedStage&&!stage||stage&&(!equal(stage.before,prev.stage?.after)||!equal(stage.levels,prev.stage?.levels)))throw Error('The next stage must continue the prepared structure.');
 const evidence=followingEvidence(prev,rebuys,moves,eliminations,entries,stage),policy=entryPolicyForStage(prev,stage);
 const dealer=suggestNextDealer(prev.stack.layout.capacity,evidence.roster.map(p=>p[1]),prev.stack.layout.dealer_seat);
 const next:HandJournal={v:1,session:q.session,owner:q.owner,id:q.id,room:q.room,at:q.at,hand:handId,number:prev.number+1,mode:'full',
  roster:evidence.roster,rosterHash:prev.rosterHash,...(evidence.cash?{cash:evidence.cash}:{}),...(prev.cashIdentityVersion?{cashIdentityVersion:prev.cashIdentityVersion}:{}),...(prev.guestCapable?{guestCapable:true}:{}),...(prev.cashGuestPrefix?.length?{cashGuestPrefix:prev.cashGuestPrefix}:{}),...(prev.tournamentGuestTerms?{tournamentGuestTerms:prev.tournamentGuestTerms,...(prev.tournamentGuestCutoff!==undefined?{tournamentGuestCutoff:prev.tournamentGuestCutoff}:{}),...(prev.tournamentGuestClosed||!stage||stage.after[1]>(prev.tournamentGuestCutoff??1)||evidence.entries.length||evidence.eliminations.length?{tournamentGuestClosed:true as const}:{})}:{}),...(prev.tournamentGuestPrefix?.length?{tournamentGuestPrefix:prev.tournamentGuestPrefix}:{}),...(prev.peer?{peer:prev.peer}:{}),...(prev.aux?{aux:prev.aux}:{}),...(prev.termsCapable?{termsCapable:true}:{}),...(prev.anteCapable?{anteCapable:true}:{}),...(prev.tournamentEntriesRevision?{tournamentEntriesRevision:prev.tournamentEntriesRevision}:{}),...(policy?{tournamentEntryPolicy:policy}:{}),...(stage?{stage}:{}),...(evidence.prefix.length?{tournamentEntryPrefix:evidence.prefix}:{}),base:{hash:emptyHash,count:0,last:null,street:'pre',pot:0,board:[]},board:[],actions:[],
  start:{capacity:prev.stack.layout.capacity,previous:prev.number,...(dealer!==null?{dealer_hint:dealer}:{}),continuation:{hand:prev.hand,result:prev.result.id,opening:evidence.opening,...(evidence.rebuys.length?{rebuys:evidence.rebuys}:{}),...(evidence.moves.length?{moves:evidence.moves}:{}),...(evidence.eliminations.length?{eliminations:evidence.eliminations}:{}),...(evidence.entries.length?{entries:evidence.entries}:{})}}};
 const {peer,aux,...previous}=prev;
 return readHandQueue(JSON.stringify({...q,hands:[...q.hands.slice(0,-1),previous,next]}),q.session,now);
}
// Remove only the oldest explicitly read-back-confirmed hand. The remaining
// queue is still one crash-safe cache record and retains its original lease.
export function removeConfirmedHand(q:HandQueue,hand:string,now=Date.now()):HandQueue|null{
 if(queueTail(q).aux)throw Error('Restore shared cash or clock records before removing confirmed hands.');
 if(q.hands[0].hand!==hand||!pendingHand(q.hands[0]))throw Error('Reconcile local hands in order.');
 return q.hands.length===1?null:readHandQueue(JSON.stringify({...q,hands:q.hands.slice(1)}),q.session,now,true);
}

export function addPreparedGuest(q:HandQueue,guest:ObservedGuest,now=Date.now()){
 readHandQueue(JSON.stringify(q),q.session,now);
 const prev=queueTail(q);
 if(prev.peer&&prev.peer.role!=='primary'||!prev.start||prev.stack||!prev.cash||!prev.guestCapable||prev.cashIdentityVersion!==2||prev.tournamentEntriesRevision)throw Error('Prepare an unstarted verified cash hand before registering a guest.');
 const batch=readGuestPrefix([...(prev.start.guests??[]),guest]),prefix=readGuestPrefix([...(prev.cashGuestPrefix??[]),guest]),cash=projectCashGuests(prev.cash,[guest],prev.start.capacity);
 const start={...prev.start,guests:batch,...(prev.start.continuation?{continuation:{...prev.start.continuation,opening:guestOpening(prev.start.continuation.opening,[guest],prev.start.capacity)}}:{})};
 const next:HandJournal={...prev,cash,roster:cash.map(p=>[p[0],p[1],p[2]]),cashGuestPrefix:prefix,start};
 return replaceQueueTail(q,prev,next,now);
}

export function addPreparedTournamentGuest(q:HandQueue,guest:ObservedGuest,now=Date.now(),approveLate=false){
 readHandQueue(JSON.stringify(q),q.session,now);
 const prev=queueTail(q);
 if(prev.peer&&prev.peer.role!=='primary'||!prev.start||!prev.tournamentGuestTerms||!prev.tournamentEntriesRevision||prev.cash||!tournamentRegistrationAvailable(prev)||prev.start.previous>0&&!approveLate)throw Error('Confirm a verified open registration boundary and explicitly approve late registration.');
 const batch=reviewTournamentGuests([...(prev.start.tournamentGuests??[]),guest],prev.tournamentGuestTerms,prev.start.capacity);
 if(prev.roster.some(p=>p[0]===guest[0]||p[1]===guest[1])||prev.roster.length>=prev.start.capacity)throw Error('The tournament guest seat or identity is occupied.');
 const roster=[...prev.roster,[guest[0],guest[1],1] as HandJournal['roster'][number]].sort((a,b)=>a[1]-b[1]);
 const prefix=reviewTournamentGuests([...(prev.tournamentGuestPrefix??[]),guest],prev.tournamentGuestTerms,prev.start.capacity);
 const continuation=prev.start.continuation;
 const next:HandJournal={...prev,roster,tournamentGuestPrefix:prefix,start:{...prev.start,tournamentGuests:batch,...(continuation?{lateRegistration:true,continuation:{...continuation,opening:guestOpening(continuation.opening,[guest],prev.start.capacity,true)}}:{})}};
 return replaceQueueTail(q,prev,next,now);
}
