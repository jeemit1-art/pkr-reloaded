import {recoverSeats,readDraft,draftState,makeDraft,reviseDraft,type SeatDraft} from './cash-drafts.ts';
import {readClock,changeLocalClock,type OfflineClockRecord} from './offline-clock.ts';
import {cashRows,originalCashRows,removeCashGuests,type CashRow} from './cash-hand-transition.ts';
import type {HandJournal} from './offline-hand.ts';
import type {HandQueue} from './offline-hand-queue.ts';

export const auxScope='peer-aux';
const eq=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export type SessionAux={v:1;cash?:{snapshot:string;initial:SeatDraft[];drafts:SeatDraft[]};clock?:{initial:OfflineClockRecord;record:OfflineClockRecord}};
type Identity=Pick<HandJournal,'owner'|'id'|'room'>;
export function auxCashGame(snapshot:string){
 const data=JSON.parse(snapshot);
 return recoverSeats(snapshot,auxScope,data.at).game;
}
export function cashAuxSnapshot(first:HandJournal){
 if(!first.cash||first.cashIdentityVersion!==2)throw Error('Verified cash seat revisions are required for shared drafts.');
 const base=originalCashRows(removeCashGuests(first.cash,first.start?.guests??[],first.start?.capacity??first.stack?.layout.capacity??15),first.start?.continuation?.rebuys??[],first.start?.continuation?.moves??[],first.start?.capacity??first.stack?.layout.capacity??15);
 return JSON.stringify({session:auxScope,owner:first.owner,id:first.id,room:first.room,at:first.at,start:0,capacity:first.start?.capacity??first.stack?.layout.capacity??15,seats:base.map(p=>[p[1],p[0],p[2],p[3],null,p[4]])});
}
export function readAuxClock(raw:OfflineClockRecord,identity:Identity,now=Date.now(),allowExpired=false){
 if(!raw||raw.owner!==identity.owner||raw.id!==identity.id||raw.room!==identity.room||raw.session!==auxScope)throw Error('Shared clock belongs to another session.');
 const validationNow=allowExpired?Math.min(now,raw.at+12*3600000-1):now;
 return readClock(JSON.stringify(raw),auxScope,validationNow);
}
export function clockOrigin(r:OfflineClockRecord){
 return [r.owner,r.id,r.room,r.base,r.levels,r.entries,r.eliminations,r.seats];
}
export function readSessionAux(raw:unknown,h:Identity,now=Date.now(),allowExpired=false):SessionAux{
 const a=raw as SessionAux;
 if(!a||a.v!==1||(!a.cash&&!a.clock)||a.cash&&a.clock)throw Error('Invalid shared cash or clock journal.');
 if(a.cash){
  const data=JSON.parse(a.cash.snapshot),g=auxCashGame(a.cash.snapshot);
  if(data.owner!==h.owner||g.id!==h.id||g.event_id!==h.room||data.at>now||!Array.isArray(a.cash.initial)||!Array.isArray(a.cash.drafts))throw Error('Shared cash draft identity changed.');
  for(const rows of [a.cash.initial,a.cash.drafts]){
   if(rows.length>15||new Set(rows.map(d=>d.seat)).size!==rows.length||new Set(rows.map(d=>d.user)).size!==rows.length)throw Error('Duplicate shared seat draft.');
   for(const d of rows){
    readDraft(JSON.stringify(d),h.owner,g,d.seat);
    if(d.created>now||draftState(d,g)!=='ready'||d.revision===undefined)throw Error('Shared draft does not match original verified cash revision.');
   }
  }
 }
 if(a.clock){
  const initial=readAuxClock(a.clock.initial,h,now,allowExpired),record=readAuxClock(a.clock.record,h,now,allowExpired);
  if(!eq(clockOrigin(initial),clockOrigin(record))||initial.at!==record.at||record.local.anchor<initial.local.anchor||record.local.level<initial.local.level)throw Error('Original shared clock evidence changed.');
 }
 return a;
}
export function validateAuxQueue(q:HandQueue,now=Date.now(),allowExpired=false){
 const last=q.hands[q.hands.length-1],a=last.aux;
 if(q.hands.slice(0,-1).some(h=>h.aux))throw Error('Shared records must stay in the newest durable checkpoint.');
 if(!a)return;
 readSessionAux(a,last,now,allowExpired);
 if(a.cash){
  const original=auxCashGame(cashAuxSnapshot(q.hands[0])),base=auxCashGame(a.cash.snapshot);
  const rows=(g:typeof base)=>g.players.map(p=>[p.user_id,p.seat_number,p.buy_ins,p.buy_in_total,p.revision]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
  if(!eq(rows(original),rows(base)))throw Error('Shared cash origin does not match the recorded game.');
  for(const d of a.cash.drafts)for(const h of q.hands){
   const row=h.cash?.find(p=>p[0]===d.user);
   if(!row||row[1]!==d.seat||row[2]!==d.before[0]||row[3]!==d.before[1]||row[4]!==d.revision)throw Error('Independent cash draft overlaps a recorded hand boundary. Review one record before the other.');
  }
 }
 if(a.clock&&!last.tournamentEntriesRevision)throw Error('Shared clock requires verified tournament evidence.');
}
export function putSharedDraft(a:SessionAux,h:Identity,seat:number,after:SeatDraft['after'],now=Date.now()){
 if(!a.cash)throw Error('No prepared cash record.');
 const g=auxCashGame(a.cash.snapshot),p=g.players.find(p=>p.seat_number===seat);
 if(!p)throw Error('Select an original verified cash seat.');
 const before=a.cash.drafts.find(d=>d.seat===seat);
 const draft=reviseDraft(before,{...makeDraft(h.owner,g,p,after),created:before?.created??now},g);
 return readSessionAux({...a,cash:{...a.cash,drafts:[...a.cash.drafts.filter(d=>d.seat!==seat),draft].sort((a,b)=>a.seat-b.seat)}},h,now);
}
export function dropSharedDraft(a:SessionAux,h:Identity,seat:number,now=Date.now()){
 if(!a.cash)throw Error('No prepared cash record.');
 return readSessionAux({...a,cash:{...a.cash,drafts:a.cash.drafts.filter(d=>d.seat!==seat)}},h,now);
}
export function changeSharedClock(a:SessionAux,h:Identity,op:'pause'|'resume'|'next',now=Date.now()){
 if(!a.clock)throw Error('No prepared clock.');
 return readSessionAux({...a,clock:{...a.clock,record:changeLocalClock(a.clock.record,op,now)}},h,now);
}
export function assertAuxContinuity(before:HandQueue,next:HandQueue){
 const a=before.hands[before.hands.length-1].aux,b=next.hands[next.hands.length-1].aux;
 if(!a&&!b)return;
 if(!a||!b||!eq(a.cash?.snapshot,b.cash?.snapshot)||!eq(a.cash?.initial,b.cash?.initial)||!eq(a.clock?.initial,b.clock?.initial)||a.clock&&(!b.clock||b.clock.record.local.anchor<a.clock.record.local.anchor||b.clock.record.local.level<a.clock.record.local.level))throw Error('Shared auxiliary record was removed, rebased or rolled back.');
}
