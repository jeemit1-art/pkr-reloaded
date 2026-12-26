
/** Additional-entry receipts record physical events only. They never
 * authorise payment. Initial offline support is bounded to a verified
 * unchanged, running tournament level. */
export type TournamentEntryPolicy=[number,number,number,number,number,number]; // level, starting chips, rebuy allowed, last rebuy level, addon allowed, addon chips
export type ObservedTournamentEntry=[string,string,number,'rebuy'|'addon',number,number,number]; // durable id, account, seat, type, chips, recorded cents, level
export type TournamentReceipt=[string,string,string,number,number,number]; // id, recorded name, type, chips, cents, server timestamp
type Identity={user_id:string;display_name:string;seat_number:number|null};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
export function readEntryPolicy(raw:unknown):TournamentEntryPolicy{
 if(!Array.isArray(raw)||raw.length!==6||!raw.every(n)||raw[0]<1||raw[0]>100||raw[1]<1||raw[1]>1000000000||![0,1].includes(raw[2])||raw[3]>100||![0,1].includes(raw[4])||raw[5]>1000000000)throw Error('Review the saved tournament entry configuration.');
 return raw.slice() as TournamentEntryPolicy;
}
export function readTournamentEntries(raw:unknown):ObservedTournamentEntry[]{
 if(!Array.isArray(raw)||raw.length>120||raw.some(r=>!Array.isArray(r)||r.length!==7||typeof r[0]!=='string'||!/^native-entry-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(r[0])||!id(r[1])||!n(r[2])||r[2]<1||r[2]>15||!['rebuy','addon'].includes(r[3])||!n(r[4])||r[4]<1||r[4]>1000000000||!n(r[5])||r[5]>100000000000||!n(r[6])||r[6]<1||r[6]>100)||new Set(raw.map(r=>r[0])).size!==raw.length)throw Error('Review unique observed tournament entry receipts.');
 return raw.map(r=>r.slice()) as ObservedTournamentEntry[];
}
export function reviewEntryBatch(raw:unknown,policy:unknown,roster:[string,number,...unknown[]][],eliminated:string[]){
 const rows=readTournamentEntries(raw);if(!rows.length)return rows;
 const p=readEntryPolicy(policy);
 if(rows.length>15||new Set(rows.map(r=>r[1])).size!==rows.length||rows.some(r=>!roster.some(x=>x[0]===r[1]&&x[1]===r[2])||eliminated.includes(r[1])||r[6]!==p[0]||(r[3]==='rebuy'?(p[2]!==1||p[0]>p[3]||r[4]!==p[1]):(p[4]!==1||r[4]!==p[5]))))throw Error('Additional entry does not match the reviewed player, chip amount or saved level. Reconnect to review.');
 return rows;
}
export function receiptRows(raw:unknown):TournamentReceipt[]{
 if(!Array.isArray(raw)||raw.length>1000||raw.some(r=>!Array.isArray(r)||r.length!==6||!id(r[0])||typeof r[1]!=='string'||!r[1]||r[1].length>120||typeof r[2]!=='string'||!r[2]||!r.slice(3).every(n))||new Set(raw.map(r=>r[0])).size!==raw.length)throw Error('Original tournament receipts need review.');
 return (raw as TournamentReceipt[]).slice().sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
}
export function receiptsBeforeLocalEntries(raw:unknown,prefix:unknown,players:Identity[]){
 const rows=receiptRows(raw),expected=readTournamentEntries(prefix);
 for(const e of expected){
  const player=players.find(p=>p.user_id===e[1]),receipt=rows.find(r=>r[0]===e[0]);
  if(!player||player.seat_number!==e[2]||!receipt||receipt[1]!==player.display_name||receipt[2]!==e[3]||receipt[3]!==e[4]||receipt[4]!==e[5])throw Error('A saved tournament entry receipt differs from the local observation.');
 }
 return rows.filter(r=>!expected.some(e=>e[0]===r[0]));
}
