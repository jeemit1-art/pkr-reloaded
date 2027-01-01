// PAY05: read-only, bounded and identity-scoped club balance snapshots.
// Shared verbatim with native. No amount is derived from results or names.
type ClubIdentity={id:string;name:string;role?:string;status?:string};
const membershipKey=(rooms:readonly ClubIdentity[])=>JSON.stringify(rooms.map(r=>[r.id,r.name,r.role||'',r.status||'']).sort((a,b)=>a[0].localeCompare(b[0])));
export async function readApprovedClubSummaries<C extends ClubIdentity,R>(
 readMembership:()=>Promise<C[]>,readRoom:(club:C)=>Promise<R>,unavailable:(club:C)=>R,current:()=>boolean=()=>true
):Promise<R[]>{
 function check(){if(!current())throw Error('The original club overview is no longer active.')}
 for(let attempt=0;attempt<2;attempt++){
  check();const clubs=await readMembership();check();
  if(clubs.length>40||new Set(clubs.map(r=>r.id)).size!==clubs.length)throw Error('Approved club list could not be verified.');
  const rows:R[]=[];
  for(let offset=0;offset<clubs.length;offset+=3){
   check();const batch=await Promise.all(clubs.slice(offset,offset+3).map(async club=>{try{return await readRoom(club)}catch{return unavailable(club)}}));check();rows.push(...batch);
  }
  const latest=await readMembership();check();
  if(membershipKey(clubs)===membershipKey(latest))return rows;
  // A revoked club's saved amounts must never survive a membership refresh.
  // Start again with the new authorised set; continuous changes fail closed.
 }
 throw Error('Club memberships changed again. Refresh your approved clubs.');
}
export type DirectionalClubBalance={payable:number;receivable:number;awaiting:number;confirmationPay:number;confirmationReceive:number;disputed:number;disputedCount:number};
export function combinedClubBalances(rows:readonly (DirectionalClubBalance|null)[]):DirectionalClubBalance|null{
 if(!rows.length)return null;
 const out:DirectionalClubBalance={payable:0,receivable:0,awaiting:0,confirmationPay:0,confirmationReceive:0,disputed:0,disputedCount:0};
 const keys=Object.keys(out) as (keyof DirectionalClubBalance)[];
 for(const row of rows){
  if(!row||!keys.every(k=>Number.isSafeInteger(row[k])&&row[k]>=0)||row.confirmationPay+row.confirmationReceive!==row.awaiting||row.disputed>row.payable+row.receivable)return null;
  for(const k of keys){out[k]+=row[k];if(!Number.isSafeInteger(out[k]))return null}
 }
 return out;
}
