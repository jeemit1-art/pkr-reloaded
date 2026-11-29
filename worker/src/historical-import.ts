export type HistoricalInput={source_id:string;date:string;time:string;venue:string;rows:{source_name:string;member_id:string;buy_ins:number;buy_in_total:number;cashout:number}[]};
const plain=(v:unknown,max:number)=>typeof v==='string'&&v.trim()===v&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
export function parseHistoricalInput(raw:unknown,now=Date.now()):HistoricalInput & {scheduled_at:number;day_start:number;total:number}{
 const x=raw as HistoricalInput;
 if(!x||typeof x!=='object'||!plain(x.source_id,80)||!(/^[A-Za-z0-9_.-]+$/).test(x.source_id)||
  !plain(x.date,10)||!(/^\d{4}-\d{2}-\d{2}$/).test(x.date)||x.date<'2000-01-01'||
  !plain(x.time,5)||!(/^(?:[01]\d|2[0-3]):[0-5]\d$/).test(x.time)||!plain(x.venue,180)||
  !Array.isArray(x.rows)||x.rows.length<2||x.rows.length>15)throw Error('Supply an exact historical date, time, source ID and 2–15 players.');
 const midnight=Date.parse(x.date+'T00:00:00Z');
 const today=new Date(now+36000000).toISOString().slice(0,10);
 if(!Number.isFinite(midnight)||new Date(midnight).toISOString().slice(0,10)!==x.date||x.date>=today)
  throw Error('Only completed sessions before today in Brisbane are eligible.');
 const ids=new Set<string>(),names=new Set<string>();
 const rows=x.rows.map(r=>{
  if(!r||!plain(r.source_name,100)||!r.source_name||/^[=+\-@]/.test(r.source_name)||
   !plain(r.member_id,256)||!r.member_id||!integer(r.buy_ins,1,1000)||!integer(r.buy_in_total,1,999999999)||
   !integer(r.cashout,0,999999999)||ids.has(r.member_id)||names.has(r.source_name.toLowerCase()))
   throw Error('Each player needs a unique approved account, original buy-in count and exact non-negative cents. Buy-in totals must be positive.');
  ids.add(r.member_id);names.add(r.source_name.toLowerCase());
  return {source_name:r.source_name,member_id:r.member_id,buy_ins:r.buy_ins,buy_in_total:r.buy_in_total,cashout:r.cashout};
 }).sort((a,b)=>a.member_id<b.member_id?-1:a.member_id>b.member_id?1:0);
 const total=rows.reduce((n,r)=>n+r.buy_in_total,0);
 if(total!==rows.reduce((n,r)=>n+r.cashout,0))throw Error('Historical buy-ins and cash-outs must balance exactly.');
 return {source_id:x.source_id.toLowerCase(),date:x.date,time:x.time,venue:x.venue,rows,scheduled_at:Date.parse(x.date+'T'+x.time+':00+10:00')/1000,day_start:midnight/1000-36000,total};
}
export async function reviewHash(value:unknown){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
