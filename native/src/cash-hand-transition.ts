
/** Observed cash-game rebuys between completed hands. Monetary values are
 * integer cents; chips are independently physically counted, never inferred
 * from a buy-in amount. One recorded additional entry per seat per boundary.
 * This is an accounting record, not a payment or a chip purchase mechanism. */
export type CashRow=[string,number,number,number,number]; // ID, seat, count, total cents, revision
export type SeatMove=[number,number]; // previous physical seat, new physical seat
export type ObservedRebuy=[number,number,number]; // seat, added chips, observed cash cents
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const uid=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function cashRows(raw:unknown):CashRow[]{
 if(!Array.isArray(raw)||raw.length<2||raw.length>15||raw.some(r=>!Array.isArray(r)||r.length!==5||!uid(r[0])||!n(r[1])||r[1]<1||r[1]>15||!n(r[2])||r[2]<1||r[2]>1000||!n(r[3])||r[3]<1||!n(r[4]))||new Set(raw.map(r=>r[0])).size!==raw.length||new Set(raw.map(r=>r[1])).size!==raw.length)
  throw Error('Exact seated cash records and revisions are required.');
 return (raw as CashRow[]).map(r=>[...r] as CashRow).sort((a,b)=>a[1]-b[1]);
}
export function observedRebuys(raw:unknown,rows:CashRow[]):ObservedRebuy[]{
 if(!Array.isArray(raw)||raw.length>rows.length||raw.some(r=>!Array.isArray(r)||r.length!==3||!n(r[0])||!rows.some(p=>p[1]===r[0])||!n(r[1])||r[1]<1||r[1]>1000000000||!n(r[2])||r[2]<1||r[2]>1000000000)||new Set(raw.map(r=>r[0])).size!==raw.length)
  throw Error('Record the actual additional chips and cash amount for each unique rebuy seat.');
 return (raw as ObservedRebuy[]).map(r=>[...r] as ObservedRebuy).sort((a,b)=>a[0]-b[0]);
}

function movePairs(raw:unknown,capacity=15):SeatMove[]{
 if(!n(capacity)||capacity<2||capacity>15||!Array.isArray(raw)||raw.length>capacity||
  raw.some(m=>!Array.isArray(m)||m.length!==2||!n(m[0])||!n(m[1])||m[0]<1||m[0]>capacity||m[1]<1||m[1]>capacity||m[0]===m[1])||
  new Set(raw.map(m=>m[0])).size!==raw.length||new Set(raw.map(m=>m[1])).size!==raw.length)throw Error('Review unique physical source and destination seats.');
 return (raw as SeatMove[]).map(m=>[...m] as SeatMove).sort((a,b)=>a[0]-b[0]);
}
export function observedSeatMoves(raw:unknown,rows:CashRow[],capacity=15):SeatMove[]{
 const moves=movePairs(raw,capacity);
 if(rows.some(p=>p[1]>capacity)||moves.some(m=>!rows.some(r=>r[1]===m[0])))throw Error('A moved seat is not in the verified roster.');
 const occupied=rows.map(r=>moves.find(m=>m[0]===r[1])?.[1]??r[1]);
 if(new Set(occupied).size!==occupied.length)throw Error('Two existing players cannot occupy the same physical seat. Record both sides of a swap.');
 return moves;
}
export function projectCashRebuys(before:unknown,raw:unknown,rawMoves:unknown=[],capacity=15):CashRow[]{
 const rows=cashRows(before),rebuys=observedRebuys(raw,rows),moves=observedSeatMoves(rawMoves,rows,capacity);
 return cashRows(rows.map(r=>{
  const topup=rebuys.find(x=>x[0]===r[1]),move=moves.find(x=>x[0]===r[1]);
  return [r[0],move?.[1]??r[1],r[2]+(topup?1:0),r[3]+(topup?.[2]??0),r[4]+(move?2:topup?1:0)];
 }));
}
export function originalCashRows(after:unknown,raw:unknown,rawMoves:unknown=[],capacity=15):CashRow[]{
 const rows=cashRows(after),moves=movePairs(rawMoves,capacity);
 // Reconstruct identities at the previous physical seats first, so rebuy
 // evidence remains associated with the same player when seats are swapped.
 const originalSeats=cashRows(rows.map(r=>{
  const move=moves.find(m=>m[1]===r[1]);return [r[0],move?.[0]??r[1],r[2],r[3],r[4]];
 }));
 const rebuys=observedRebuys(raw,originalSeats);
 const before=cashRows(originalSeats.map(r=>{
  const topup=rebuys.find(x=>x[0]===r[1]),move=moves.find(x=>x[0]===r[1]);
  return [r[0],r[1],r[2]-(topup?1:0),r[3]-(topup?.[2]??0),r[4]-(move?2:topup?1:0)];
 }));
 if(JSON.stringify(projectCashRebuys(before,rebuys,moves,capacity))!==JSON.stringify(rows))throw Error('Cash rebuy or seat movement does not reconcile.');
 return before;
}
export function carriedOpening(closing:[number,number][],rebuys:ObservedRebuy[],moves:SeatMove[]=[]):[number,number][]{
 if(!Array.isArray(closing)||closing.length<2||closing.length>15||closing.some(r=>!Array.isArray(r)||r.length!==2||!n(r[0])||r[0]<1||r[0]>15||!n(r[1]))||new Set(closing.map(r=>r[0])).size!==closing.length||rebuys.some(r=>!closing.some(p=>p[0]===r[0]))||moves.some(m=>!closing.some(p=>p[0]===m[0])))throw Error('Previous closing stack evidence is invalid.');
 const opening=closing.map(([seat,chips])=>[moves.find(m=>m[0]===seat)?.[1]??seat,chips+(rebuys.find(r=>r[0]===seat)?.[1]??0)] as [number,number]).sort((a,b)=>a[0]-b[0]);
 if(new Set(opening.map(p=>p[0])).size!==opening.length)throw Error('Two stacks cannot occupy the same physical seat.');
 if(opening.some(r=>!n(r[1])||r[1]<1||r[1]>1000000000))throw Error('A player has no chips or the count exceeds the supported limit. Record an observed cash rebuy or reconcile eliminations online.');
 return opening;
}
