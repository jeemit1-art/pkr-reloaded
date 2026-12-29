
/** Fixed, bounded encrypted-storage slots. A two-bank commit pointer protects
 * the last complete snapshot when the app stops during a write. No server data
 * or authentication credentials are written by this module. */
export const offlineCapacity=6;
export const offlineLifetime=12*3600000;
const chunkSize=1600,maxParts=20;
type Store={get:(key:string)=>Promise<string|null>;set:(key:string,value:string)=>Promise<void>;remove:(key:string)=>Promise<void>};
type Header={v:1;scope:string;id:string;at:number;bank:0|1;parts:number};
const ascii=(s:string)=>s.replace(/[^\x00-\x7F]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const validParts=(v:unknown,limit=maxParts):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=1&&v<=limit;
function header(raw:string|null,limit=maxParts):Header|null{
 if(raw===null)return null;
 const h=JSON.parse(raw);
 if(h?.v!==1||typeof h.scope!=='string'||!h.scope||typeof h.id!=='string'||!h.id||
    !Number.isSafeInteger(h.at)||h.at<0||(h.bank!==0&&h.bank!==1)||!validParts(h.parts,limit))
  throw Error('An offline recovery slot is damaged.');
 return h;
}
export function offlineCache(store:Store,prefix:string,preserveExpired=false,partLimit=maxParts){
 if(!Number.isSafeInteger(partLimit)||partLimit<maxParts||partLimit>120)throw Error('Invalid bounded recovery capacity.');
 let queue:Promise<unknown>=Promise.resolve();
 function serial<T>(work:()=>Promise<T>){const p=queue.then(work,work);queue=p.catch(()=>undefined);return p;}
 const head=(i:number)=>prefix+'.'+i+'.head';
 const bank=(i:number,b:number)=>prefix+'.'+i+'.'+b;
 async function headers(){return Promise.all(Array.from({length:offlineCapacity},(_,i)=>store.get(head(i)).then(raw=>header(raw,partLimit))));}
 async function clearBank(i:number,b:number){
  const key=bank(i,b),raw=await store.get(key+'.count');
  if(raw===null)return;
  const n=Number(raw),count=validParts(n,partLimit)?n:partLimit;
  for(let j=0;j<count;j++)await store.remove(key+'.'+j);
  await store.remove(key+'.count');
 }
 async function clearSlot(i:number){
  // Hide the snapshot before deleting its parts.
  await store.remove(head(i));
  await clearBank(i,0);await clearBank(i,1);
 }
 return {
  list:(scope:string,now=Date.now(),includeExpired=false)=>serial(async()=>{
   const rows:{id:string;at:number;raw:string}[]=[];let damaged=0;
   for(let i=0;i<offlineCapacity;i++){
    try{
     const h=header(await store.get(head(i)),partLimit);
     if(!h||h.scope!==scope)continue;
     // A clock rollback cannot make a preserved journal silently disappear.
     if(now<h.at){if(preserveExpired)throw Error('Device clock is earlier than the saved recovery record.');continue;}
     if(!includeExpired&&now-h.at>=offlineLifetime)continue;
     const key=bank(i,h.bank);
     if(Number(await store.get(key+'.count'))!==h.parts)throw Error('Incomplete offline recovery.');
     const parts=await Promise.all(Array.from({length:h.parts},(_,j)=>store.get(key+'.'+j)));
     if(parts.some(p=>p===null))throw Error('Incomplete offline recovery.');
     const raw=parts.join(''),check=JSON.parse(raw);
     if(check?.session!==scope||check.id!==h.id||check.at!==h.at)throw Error('Offline recovery mismatch.');
     rows.push({id:h.id,at:h.at,raw});
    }catch{damaged++;}
   }
   return {rows:rows.sort((a,b)=>b.at-a.at),damaged};
  }),
  save:(scope:string,id:string,at:number,raw:string)=>serial(async()=>{
   const check=JSON.parse(raw);
   if(!scope||!id||!Number.isSafeInteger(at)||at<0||check?.session!==scope||check.id!==id||check.at!==at)
    throw Error('Offline recovery does not match this sign-in and table.');
   // JSON escapes all non-ASCII code units before chunking, so no storage
   // value exceeds 1600 UTF-8 bytes or contains a split surrogate pair.
   const text=ascii(raw),parts=text.match(/[\s\S]{1,1600}/g)||[];
   if(!parts.length||parts.length>partLimit)throw Error('Offline table exceeds secure storage capacity.');
   const hs=await headers();
   let i=hs.findIndex(h=>h?.scope===scope&&h.id===id);
   if(i<0)i=hs.findIndex(h=>!h||h.scope!==scope||(!preserveExpired&&at>=h.at&&at-h.at>=offlineLifetime));
   if(i<0)throw Error('Six tables are already prepared. Forget an unused table before adding another.');
   const old=hs[i],b:0|1=old?.bank===0?1:0,key=bank(i,b);
   const next=ascii(JSON.stringify({v:1,scope,id,at,bank:b,parts:parts.length}));
   if(next.length>chunkSize)throw Error('Offline table identifier exceeds secure storage capacity.');
   await clearBank(i,b);
   await store.set(key+'.count',String(parts.length));
   for(let j=0;j<parts.length;j++)await store.set(key+'.'+j,parts[j]);
   // Do not publish the new bank pointer until its entire contents can be
   // read back. Retain the last committed snapshot on a partial or silently
   // failed secure-storage write.
   if(await store.get(key+'.count')!==String(parts.length))throw Error('Offline recovery write was not confirmed.');
   for(let j=0;j<parts.length;j++)if(await store.get(key+'.'+j)!==parts[j])throw Error('Offline recovery write was not confirmed.');
   await store.set(head(i),next);
   if(await store.get(head(i))!==next)throw Error('Offline recovery commit was not confirmed.');
   if(old)await clearBank(i,old.bank).catch(()=>{});
  }),
  forget:(scope:string,id:string)=>serial(async()=>{
   const hs=await headers();
   for(let i=0;i<hs.length;i++)if(hs[i]?.scope===scope&&hs[i]?.id===id)await clearSlot(i);
  }),
  clear:()=>serial(async()=>{
   let failed=false;
   for(let i=0;i<offlineCapacity;i++){try{await clearSlot(i)}catch{failed=true}}
   if(failed)throw Error('Some local recovery data could not be removed.');
  })
 };
}
