
import {offlineCache,offlineCapacity,offlineLifetime} from './offline-cache.ts';
/** A complete queue is committed by one small manifest. Completed hands
 * keep their own encrypted shards; editing the current hand never rewrites
 * all preceding hands. Fixed slots bound orphaned data and allow erasure.
 * Legacy v1/v2 snapshots are retained until the identical migrated snapshot
 * is committed and read back. No credentials are exported. */
export const sessionHandLimit=96;
const slots=sessionHandLimit+1,chunk=1600,partLimit=256;
type Store={get:(key:string)=>Promise<string|null>;set:(key:string,value:string)=>Promise<void>;remove:(key:string)=>Promise<void>};
type Ref=[number,0|1,number];
type Header={v:3;scope:string;id:string;at:number;refs:Ref[]};
type Journal={session:string;id:string;at:number;owner:string;room:string;hand:string;[key:string]:unknown};
type Queue={v:2;session:string;id:string;at:number;owner:string;room:string;hands:Journal[]};
const ascii=(s:string)=>s.replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const whole=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const id=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256;
function queue(raw:string):Queue{
 const p=JSON.parse(raw),q=p?.v===1?{v:2,session:p.session,owner:p.owner,id:p.id,room:p.room,at:p.at,hands:[p]}:p;
 if(q?.v!==2||!id(q.session)||!id(q.id)||!id(q.owner)||!id(q.room)||!whole(q.at,0,Number.MAX_SAFE_INTEGER)||
  !Array.isArray(q.hands)||q.hands.length<1||q.hands.length>sessionHandLimit||
  q.hands.some((h:Journal)=>!h||h.session!==q.session||h.id!==q.id||h.at!==q.at||h.owner!==q.owner||h.room!==q.room||!id(h.hand))||
  new Set(q.hands.map((h:Journal)=>h.hand)).size!==q.hands.length)throw Error('Invalid hand storage identity.');
 return {v:2,session:q.session,owner:q.owner,id:q.id,room:q.room,at:q.at,hands:q.hands};
}
function header(raw:string|null):Header|null{
 if(raw===null)return null;
 const h=JSON.parse(raw);
 if(h?.v!==3||!id(h.scope)||!id(h.id)||!whole(h.at,0,Number.MAX_SAFE_INTEGER)||!Array.isArray(h.refs)||!h.refs.length||h.refs.length>sessionHandLimit||
  h.refs.some((r:unknown)=>!Array.isArray(r)||r.length!==3||!whole(r[0],0,slots-1)||![0,1].includes(r[1])||!whole(r[2],1,partLimit))||
  new Set(h.refs.map((r:Ref)=>r[0])).size!==h.refs.length)throw Error('Damaged hand journal manifest.');
 return h;
}
export function shardedHandCache(store:Store,prefix:string){
 const legacy=offlineCache(store,prefix,true,120),root=prefix+'.v3';
 let serialTail:Promise<unknown>=Promise.resolve();
 const serial=<T,>(fn:()=>Promise<T>)=>{const p=serialTail.then(fn,fn);serialTail=p.catch(()=>undefined);return p;};
 const head=(i:number)=>root+'.'+i+'.head',bank=(i:number,j:number,b:number)=>root+'.'+i+'.'+j+'.'+b;
 const memo=new Map<number,{pointer:string;q:Queue}>();
 async function pointers(){return Promise.all(Array.from({length:offlineCapacity},(_,i)=>store.get(head(i))));}
 async function clearBank(i:number,j:number,b:number){
  const key=bank(i,j,b),raw=await store.get(key+'.count');
  if(raw===null)return;
  const n=Number(raw),count=whole(n,1,partLimit)?n:partLimit;
  for(let k=0;k<count;k++)await store.remove(key+'.'+k);
  await store.remove(key+'.count');
 }
 async function clearSlot(i:number){
  await store.remove(head(i));memo.delete(i);
  if(await store.get(head(i))!==null)throw Error('Hand journal removal was not confirmed.');
  for(let j=0;j<slots;j++){await clearBank(i,j,0);await clearBank(i,j,1);}
 }
 async function load(i:number,pointer:string,h:Header):Promise<Queue>{
  const cached=memo.get(i);
  if(cached?.pointer===pointer)return cached.q;
  const hands:Journal[]=[];
  for(const [j,b,n] of h.refs){
   const key=bank(i,j,b);
   if(await store.get(key+'.count')!==String(n))throw Error('Incomplete encrypted hand shard.');
   const parts:string[]=[];
   for(let k=0;k<n;k++){const value=await store.get(key+'.'+k);if(value===null)throw Error('Missing encrypted hand shard.');parts.push(value);}
   hands.push(JSON.parse(parts.join('')));
  }
  const q=queue(JSON.stringify({v:2,session:h.scope,id:h.id,at:h.at,owner:hands[0]?.owner,room:hands[0]?.room,hands}));
  memo.set(i,{pointer,q});return q;
 }
 async function write(i:number,oldPointer:string|null,old:Header|null,q:Queue){
  const before=old&&oldPointer?await load(i,oldPointer,old):null;
  const refs:Ref[]=[],occupied=new Set(old?.refs.map(r=>r[0])??[]),used=new Set<number>();
  for(const hand of q.hands){
   const prev=before?.hands.findIndex(x=>x.hand===hand.hand)??-1,ref=prev>=0?old!.refs[prev]:null;
   const raw=ascii(JSON.stringify(hand));
   if(ref&&ascii(JSON.stringify(before!.hands[prev]))===raw){refs.push(ref);used.add(ref[0]);continue;}
   const j=ref?ref[0]:Array.from({length:slots},(_,v)=>v).find(v=>!occupied.has(v)&&!used.has(v));
   if(j===undefined)throw Error('Hand journal has no available shard slot.');
   const b:0|1=ref?.[1]===0?1:0,key=bank(i,j,b),parts=raw.match(/[\s\S]{1,1600}/g)??[];
   if(!parts.length||parts.length>partLimit)throw Error('A single recorded hand exceeds encrypted storage capacity.');
   await clearBank(i,j,b);
   await store.set(key+'.count',String(parts.length));
   for(let k=0;k<parts.length;k++)await store.set(key+'.'+k,parts[k]);
   if(await store.get(key+'.count')!==String(parts.length))throw Error('Hand shard write not confirmed.');
   for(let k=0;k<parts.length;k++)if(await store.get(key+'.'+k)!==parts[k])throw Error('Hand shard write not confirmed.');
   refs.push([j,b,parts.length]);used.add(j);
  }
  const next=ascii(JSON.stringify({v:3,scope:q.session,id:q.id,at:q.at,refs}));
  if(next.length>chunk)throw Error('Hand journal manifest exceeds encrypted storage capacity.');
  if(await store.get(head(i))!==oldPointer)throw Error('Hand journal changed before commit.');
  await store.set(head(i),next);
  if(await store.get(head(i))!==next)throw Error('Hand journal commit not confirmed.');
  memo.set(i,{pointer:next,q});
  // Old banks are no longer authoritative. Failed cleanup leaves only
  // bounded, unreferenced data, erased on next reuse or explicit clear.
  for(const r of old?.refs??[])if(!refs.some(x=>x[0]===r[0]&&x[1]===r[1]))await clearBank(i,r[0],r[1]).catch(()=>{});
 }
 async function listInternal(scope:string,now:number,includeExpired:boolean){
  const rows:{id:string;at:number;raw:string}[]=[],ps=await pointers();let damaged=0;
  for(let i=0;i<ps.length;i++)try{
   const h=header(ps[i]);if(!h||h.scope!==scope)continue;
   if(now<h.at)throw Error('Device clock precedes saved hand journal.');
   if(!includeExpired&&now-h.at>=offlineLifetime)continue;
   const q=await load(i,ps[i]!,h);rows.push({id:h.id,at:h.at,raw:JSON.stringify(q)});
  }catch{damaged++}
  const old=await legacy.list(scope,now,includeExpired);damaged+=old.damaged;
  for(const r of old.rows)try{
   const raw=JSON.stringify(queue(r.raw)),same=rows.find(x=>x.id===r.id);
   if(same){if(same.raw!==raw)throw Error('Conflicting migrated hand journals.');}
   else rows.push({...r,raw});
  }catch{damaged++}
  return {rows:rows.sort((a,b)=>b.at-a.at),damaged};
 }
 return {
  list:(scope:string,now=Date.now(),includeExpired=false)=>serial(()=>listInternal(scope,now,includeExpired)),
  save:(scope:string,id:string,at:number,raw:string,expected?:string)=>serial(async()=>{
   const q=queue(raw);
   if(q.session!==scope||q.id!==id||q.at!==at)throw Error('Hand journal identity changed.');
   const current=await listInternal(scope,Date.now(),true);
   if(current.damaged)throw Error('Review damaged or conflicting hand journals first.');
   const previous=current.rows.find(x=>x.id===id);
   if(expected!==undefined&&previous?.raw!==JSON.stringify(queue(expected)))throw Error('Hand journal changed. Reload before saving.');
   let ps=await pointers(),hs=ps.map(header),i=hs.findIndex(h=>h?.scope===scope&&h.id===id);
   if(i<0){i=hs.findIndex(h=>h===null);if(i<0)throw Error('Six hand journals are already retained. Review an unused table first.');}
   const old=await legacy.list(scope,Date.now(),true),legacyRow=old.rows.find(r=>r.id===id);
   if(legacyRow){
    if(!hs[i])await write(i,null,null,queue(legacyRow.raw));
    // Verify the exact legacy snapshot exists in the new format before
    // retiring its old pointer. Never migrate a changed snapshot in one step.
    ps=await pointers();hs=ps.map(header);
    if(!hs[i]||JSON.stringify(await load(i,ps[i]!,hs[i]!))!==JSON.stringify(queue(legacyRow.raw)))throw Error('Legacy hand migration not confirmed.');
    await legacy.forget(scope,id);
    const retired=await legacy.list(scope,Date.now(),true);
    if(retired.damaged||retired.rows.some(r=>r.id===id))throw Error('Legacy hand retirement not confirmed.');
   }
   await write(i,ps[i],hs[i],q);
  }),
  forget:(scope:string,id:string,expected?:string)=>serial(async()=>{
   const current=await listInternal(scope,Date.now(),true);
   if(current.damaged)throw Error('Review damaged hand journals first.');
   if(expected!==undefined&&current.rows.find(x=>x.id===id)?.raw!==JSON.stringify(queue(expected)))throw Error('Hand journal changed. Reload before removing.');
   // Remove legacy first: a crash cannot resurrect an older migrated queue.
   await legacy.forget(scope,id);
   const retired=await legacy.list(scope,Date.now(),true);
   if(retired.damaged||retired.rows.some(r=>r.id===id))throw Error('Legacy hand retirement not confirmed.');
   const ps=await pointers();
   for(let i=0;i<ps.length;i++){const h=header(ps[i]);if(h?.scope===scope&&h.id===id)await clearSlot(i);}
  }),
  clear:()=>serial(async()=>{
   let failed=false;
   try{await legacy.clear()}catch{failed=true}
   for(let i=0;i<offlineCapacity;i++)try{await clearSlot(i)}catch{failed=true}
   if(failed)throw Error('Some local hand records could not be removed.');
  })
 };
}
