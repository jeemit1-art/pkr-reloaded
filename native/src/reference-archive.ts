// A separate private reference archive. Reuses the proven bounded two-bank
// storage primitive, never the live/offline game journal's keys or records.
import {offlineCache} from './offline-cache.ts';
import {parseImported,brisbaneDate,type ImportedSession} from './native-history.ts';
export type ArchiveScope={environment:'staging'|'production';accountId:string;roomId:string};
export type Archive={version:string;sessions:ImportedSession[]};
type Storage={get:(key:string)=>Promise<string|null>;set:(key:string,value:string)=>Promise<void>;remove:(key:string)=>Promise<void>};
type Hash=(s:string)=>Promise<string>;
type Document={schema:1;session:string;id:'historical-reference';at:number;revision:number;sessions:ImportedSession[];digest:string};
const identifier=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const ascii=(s:string)=>s.replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const hex=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const maxBytes=30000;
export const archiveMaxSessions=50,archiveMaxRows=300;
export function referenceScope(scope:ArchiveScope){
 if(!['staging','production'].includes(scope.environment)||!identifier(scope.accountId)||!identifier(scope.roomId))throw Error('Original signed-in account and club are required.');
 return JSON.stringify([scope.environment,scope.accountId,scope.roomId]);
}
export function canonicalReference(sessions:unknown,today=brisbaneDate()):ImportedSession[]{
 const rows=parseImported(sessions);
 if(rows.length>archiveMaxSessions||rows.reduce((n,r)=>n+r.players.length,0)>archiveMaxRows)throw Error('Keep at most 50 sessions and 300 player rows in this device archive.');
 if(new Set(rows.map(r=>r.id.toLowerCase())).size!==rows.length||rows.some(r=>! /^[A-Za-z0-9_.-]{1,80}$/.test(r.id)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||r.date>today||r.venue.trim()!==r.venue||r.players.some(p=>p.player.trim()!==p.player||/^[=+\-@]/.test(p.player))))throw Error('Saved reference contains invalid or duplicate source records.');
 return rows.map(r=>({id:r.id,date:r.date,venue:r.venue,players:r.players.map(p=>({player:p.player,buyIn:p.buyIn,cashOut:p.cashOut})).sort((a,b)=>a.player.localeCompare(b.player))})).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
export function mergeReference(before:ImportedSession[],incoming:ImportedSession[],today=brisbaneDate()){
 const old=canonicalReference(before,today),next=canonicalReference(incoming,today),map=new Map(old.map(r=>[r.id.toLowerCase(),r]));
 for(const r of next){const existing=map.get(r.id.toLowerCase());if(existing&&JSON.stringify(existing)!==JSON.stringify(r))throw Error('Source ID '+r.id+' already exists with different original records. Review the source; do not overwrite it.');map.set(r.id.toLowerCase(),r)}
 return canonicalReference([...map.values()],today);
}
export function createReferenceArchive(store:Storage,hash:Hash){
 // Serialise all archive operations in this app process, including scopes.
 let queue:Promise<unknown>=Promise.resolve();
 const serial=<T>(work:()=>Promise<T>)=>{const next=queue.then(work,work);queue=next.catch(()=>undefined);return next};
 async function context(scope:ArchiveScope){
  const scoped=await hash(referenceScope(scope));if(!hex(scoped))throw Error('Archive scope could not be verified.');
  // Independent keyspace per environment/account/club; no eviction between clubs.
  return {scoped,cache:offlineCache(store,'pkr_native_reference_v1.'+scoped,true)};
 }
 const body=(d:Omit<Document,'digest'>)=>JSON.stringify(d);
 async function read(c:Awaited<ReturnType<typeof context>>,now:number){
  const result=await c.cache.list(c.scoped,now,true);
  if(result.damaged||result.rows.length>1)throw Error('Private reference archive is incomplete or damaged. It has not been overwritten.');
  if(!result.rows.length)return {version:'empty',sessions:[]} as Archive;
  const row=result.rows[0],d=JSON.parse(row.raw) as Document;
  if(d?.schema!==1||d.id!=='historical-reference'||row.id!==d.id||d.session!==c.scoped||d.at!==row.at||!Number.isSafeInteger(d.at)||d.at<0||d.at>now||!Number.isSafeInteger(d.revision)||d.revision<1||!hex(d.digest))throw Error('Private reference archive identity could not be verified.');
  const sessions=canonicalReference(d.sessions,brisbaneDate(now));
  const canonical={schema:1 as const,session:d.session,id:d.id,at:d.at,revision:d.revision,sessions};
  if(JSON.stringify(sessions)!==JSON.stringify(d.sessions)||await hash(body(canonical))!==d.digest)throw Error('Saved reference checksum or original records differ.');
  return {version:d.revision+':'+d.digest,sessions};
 }
 return {
  read:(scope:ArchiveScope,now=Date.now())=>serial(async()=>read(await context(scope),now)),
  save:(scope:ArchiveScope,expected:string,sessions:ImportedSession[],now=Date.now())=>serial(async()=>{
   const c=await context(scope),old=await read(c,now),validated=canonicalReference(sessions,brisbaneDate(now));
   if(old.version!==expected)throw Error('Private archive changed. Reload before saving.');
   if(JSON.stringify(old.sessions)===JSON.stringify(validated))return old;
   const previous=old.version==='empty'?0:Number(old.version.split(':')[0]),revision=previous+1;
   if(!Number.isSafeInteger(revision)||revision<1)throw Error('Archive version could not be verified.');
   const doc={schema:1 as const,session:c.scoped,id:'historical-reference' as const,at:now,revision,sessions:validated};
   const digest=await hash(body(doc));if(!hex(digest))throw Error('Archive checksum unavailable.');
   const raw=JSON.stringify({...doc,digest});
   if(ascii(raw).length>maxBytes)throw Error('Private archive exceeds 30 KB of encoded reference data. Remove older references or retain the original CSV elsewhere.');
   // Storage verifies the entire new bank before publishing its pointer.
   await c.cache.save(c.scoped,doc.id,now,raw);
   const after=await read(c,now);
   if(after.version!==revision+':'+digest||JSON.stringify(after.sessions)!==JSON.stringify(validated))throw Error('Archive save could not be verified. Reload before retrying.');
   return after;
  }),
  erase:(scope:ArchiveScope,now=Date.now())=>serial(async()=>{
   const c=await context(scope);
   // Explicit erase is also the recovery path for damaged storage. Only the
   // exact hashed scope's independent namespace is cleared, never game data.
   await c.cache.clear();
   const after=await read(c,now);
   if(after.version!=='empty'||after.sessions.length)throw Error('Private archive erasure could not be confirmed.');
   return after;
  })
 };
}
