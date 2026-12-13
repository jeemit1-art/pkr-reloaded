import type {LivePlayer,LiveDetail} from './host-records';

export type SeatDraft={
 owner:string;room:string;game:string;seat:number;user:string;revision?:number;
 before:[number,number,number|null];after:[number,number,number|null];created:number;
};
export function makeDraft(owner:string,g:LiveDetail,p:LivePlayer,after:SeatDraft['after']):SeatDraft{
 if(!owner||g.status!=='active'||g.format!=='cash'||g.historical_import||!p.seat_number||
    p.game_id!==g.id||p.buy_in_total==null||!g.players.some(r=>r.user_id===p.user_id&&r.seat_number===p.seat_number))
  throw Error('Select a verified active cash seat.');
 const draft={owner,room:g.event_id,game:g.id,seat:p.seat_number,user:p.user_id,revision:p.revision,
  before:[p.buy_ins,p.buy_in_total,p.cashout],after,created:Date.now()} as SeatDraft;
 return readDraft(JSON.stringify(draft),owner,g,draft.seat);
}
export function readDraft(value:string,owner:string,g:LiveDetail,seat:number):SeatDraft{
 const d=JSON.parse(value);
 const money=(x:number)=>Number.isSafeInteger(x)&&x>=0;
 const valid=(a:number[])=>Array.isArray(a)&&a.length===3&&money(a[0])&&money(a[1])&&(a[2]===null||money(a[2]));
 if(!d||d.owner!==owner||d.room!==g.event_id||d.game!==g.id||d.seat!==seat||!Number.isInteger(seat)||seat<1||seat>15||
    !d.user||typeof d.user!=='string'||!money(d.created)||(d.revision!==undefined&&!money(d.revision))||
    !valid(d.before)||!valid(d.after)||d.after[0]>1000||(d.after[0]===0)!==(d.after[1]===0)||
    (!d.after[0]&&d.after[2]!==null)||JSON.stringify(d.before)===JSON.stringify(d.after))
  throw Error('Check the seat and enter a valid change before saving a draft.');
 return d;
}
export function draftState(d:SeatDraft,g:LiveDetail){
 const p=g.players.find(p=>p.user_id===d.user);
 if(!p||g.id!==d.game||g.event_id!==d.room||g.format!=='cash'||g.historical_import||p.seat_number!==d.seat)return 'conflict';
 const matches=(a:SeatDraft['after'])=>p.buy_ins===a[0]&&p.buy_in_total===a[1]&&p.cashout===a[2];
 if(matches(d.after))return 'matched';
 if(g.status!=='active')return 'conflict';
 // A host may have confirmed only one of the two separate records.
 if(d.before[2]!==d.after[2]&&(d.before[0]!==d.after[0]||d.before[1]!==d.after[1])&&
    (matches([d.after[0],d.after[1],d.before[2]])||matches([d.before[0],d.before[1],d.after[2]]))&&
    (d.revision===undefined?p.revision===undefined:p.revision===d.revision+1))return 'partial';
 if(!matches(d.before)||p.revision!==d.revision)return 'conflict';
 return 'ready';
}

// Store only the seat references needed to prepare local drafts, without
// names, contact details, links, results tokens or account credentials.
export function seatSnapshot(g:LiveDetail,owner:string,session:string,now=Date.now()){
 if(g.status!=='active'||g.format!=='cash'||g.historical_import||!owner||!session)throw Error('An active cash game is required.');
 const seats=g.players.filter(p=>p.seat_number!==null).map(p=>[p.seat_number,p.user_id,p.buy_ins,p.buy_in_total,p.cashout,p.revision??null]);
 if(!seats.length||seats.some(row=>row[3]===null))throw Error('Assign players and check the recorded amounts first.');
 return JSON.stringify({session,owner,at:now,id:g.id,room:g.event_id,start:g.scheduled_at,capacity:g.seats,seats});
}
export function recoverSeats(raw:string,session:string,now=Date.now()):{owner:string;game:LiveDetail;at:number}{
 const data=JSON.parse(raw);
 const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
 const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
 if(!session||data?.session!==session||!n(data.at)||now<data.at||now-data.at>=12*3600000||
  !id(data.owner)||!id(data.room)||!id(data.id)||!n(data.start)||!n(data.capacity)||data.capacity<2||data.capacity>15||
  !Array.isArray(data.seats)||!data.seats.length||data.seats.length>data.capacity)throw Error('Offline table unavailable. Reconnect to reload the club.');
 const seats=new Set<number>(),users=new Set<string>();
 for(const row of data.seats){
  if(!Array.isArray(row)||row.length!==6||!n(row[0])||row[0]<1||row[0]>data.capacity||seats.has(row[0])||
     !id(row[1])||users.has(row[1])||!n(row[2])||!n(row[3])||
     (row[4]!==null&&!n(row[4]))||(row[5]!==null&&!n(row[5])))throw Error('Offline seat data is incomplete or duplicated.');
  seats.add(row[0]);users.add(row[1]);
 }
 const players=data.seats.map(([seat_number,user_id,buy_ins,buy_in_total,cashout,revision]:[number,string,number,number,number|null,number|null])=>({
  game_id:data.id,seat_number,user_id,buy_ins,buy_in_total,cashout,revision:revision??undefined,net:null,display_name:'Seat '+seat_number
 }));
 return {owner:data.owner,at:data.at,game:{id:data.id,event_id:data.room,scheduled_at:data.start,seats:data.capacity,status:'active',format:'cash',results_token:null,location:null,players}};
}

/** Replace a local draft without moving its original server baseline. A changed
 * revision or a partial server application must be resolved, never rebased. */
export function reviseDraft(previous:SeatDraft|undefined,next:SeatDraft,g:LiveDetail):SeatDraft{
 if(!previous)return next;
 if(previous.owner!==next.owner||previous.room!==next.room||previous.game!==next.game||
    previous.user!==next.user||previous.seat!==next.seat||previous.revision!==next.revision||
    JSON.stringify(previous.before)!==JSON.stringify(next.before)||draftState(previous,g)!=='ready')
  throw Error('The original draft no longer matches this seat. Review the saved server record first.');
 return {...next,created:previous.created};
}

export function offlineSyncBody(d:SeatDraft,g:LiveDetail){
 if(draftState(d,g)!=='ready'||d.revision===undefined||!Number.isSafeInteger(d.revision+1))
  throw Error('A verified original seat revision is required. Review the saved server record first.');
 return {seat_number:d.seat,expected_revision:d.revision,before:d.before,after:d.after};
}

/** A local projection is never a settled or server-confirmed total. */
export function localCashProjection(g:LiveDetail,drafts:SeatDraft[]){
 let recordedIn=0,recordedOut=0,missingOut=0,pending=0,conflicts=0;
 const used=new Set<string>();
 for(const d of drafts){if(used.has(d.user))throw Error('Duplicate local seat drafts.');used.add(d.user);}
 for(const p of g.players){
  if(p.buy_in_total==null)throw Error('Saved buy-in amount unavailable.');
  const d=drafts.find(r=>r.user===p.user_id);
  const state=d?draftState(d,g):null;
  if(state==='conflict'||state==='partial')conflicts++;
  const amount=d&&state==='ready'?d.after:[p.buy_ins,p.buy_in_total,p.cashout] as SeatDraft['after'];
  if(d&&state==='ready')pending++;
  recordedIn+=amount[1];recordedOut+=amount[2]??0;
  if((amount[0]>0||amount[1]>0)&&amount[2]===null)missingOut++;
 }
 conflicts+=drafts.filter(d=>!g.players.some(p=>p.user_id===d.user)).length;
 if(!Number.isSafeInteger(recordedIn)||!Number.isSafeInteger(recordedOut))throw Error('Local cash totals exceed supported precision.');
 return {recordedIn,recordedOut,missingOut,pending,conflicts,difference:recordedIn-recordedOut};
}
