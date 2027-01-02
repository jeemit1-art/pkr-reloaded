import {describe,it,expect} from 'vitest';
import {deviceInventory,issueRegistrySession,registryHash,renewRegistrySession,revokeOtherRenewal,revokeRegistryCredential} from './batch6-device-registry';
import {issueDeviceSession,renewDeviceSession,trackedDevicesEnabled} from './device-session';
const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
const now=1800000000;
function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES (\'a\'),(\'b\');');
 const sql=readFileSync(new URL('../migrations/20270102_approved_devices.sql',(import.meta as ImportMeta&{url:string}).url),'utf8');sqlite.exec(sql);sqlite.exec(sql);
 const db={prepare(q:string){const stmt=sqlite.prepare(q);return {bind(...args:any[]){return {first:async()=>stmt.get(...args)??null,all:async()=>({success:true,results:stmt.all(...args)}),run:async()=>({success:true,meta:{changes:Number(stmt.run(...args).changes)}})}}}}} as unknown as D1Database;
 return {db,sqlite};
}
describe('A06 tracked renewal registry with additive SQLite migration',()=>{
 it('lists exact owners and current credential, rotates one row, rejects stale reviewed revisions, and revokes only the selected renewal',async()=>{
  const {db,sqlite}=fixture();try{
   const a=await issueRegistrySession(db,'a',now),b=await issueRegistrySession(db,'a',now),c=await issueRegistrySession(db,'b',now);
   const v=await deviceInventory(db,'a',a.refresh_token,now);expect(v.complete).toBe(false);expect(v.devices).toHaveLength(2);expect(v.devices.filter(x=>x.current)).toHaveLength(1);expect(JSON.stringify(v)).not.toContain(await registryHash(a.refresh_token));expect(JSON.stringify(v)).not.toContain(a.refresh_token);
   expect((await deviceInventory(db,'a',c.refresh_token,now)).current_device_id).toBeNull();
   const target=v.devices.find(x=>!x.current)!;
   const next=await renewRegistrySession(db,b.refresh_token,now+1);expect(next.session?.user_id).toBe('a');
   expect((await deviceInventory(db,'a',a.refresh_token,now+1)).devices.find(x=>x.id===target.id)?.revision).toBe(2);
   expect(await revokeOtherRenewal(db,'a',a.refresh_token,target.id,target.revision,now+2)).toBe(false);
   expect(await revokeOtherRenewal(db,'a',c.refresh_token,target.id,2,now+2)).toBe(false);
   expect(await revokeOtherRenewal(db,'a',a.refresh_token,v.current_device_id,1,now+2)).toBe(false);
   expect(await revokeOtherRenewal(db,'a',a.refresh_token,target.id,2,now+2)).toBe(true);
   expect((await renewRegistrySession(db,next.session!.refresh_token,now+3)).session).toBeNull();
   expect((await deviceInventory(db,'a',a.refresh_token,now+3)).devices).toHaveLength(1);
   expect((await renewRegistrySession(db,c.refresh_token,now+3)).session?.user_id).toBe('b');
   expect((await renewRegistrySession(db,a.refresh_token,now+3)).session?.user_id).toBe('a');
   expect((await renewRegistrySession(db,b.refresh_token,now+3)).session).toBeNull();
  }finally{sqlite.close()}
 });
 it('does not renew a replayed or expired token; credential revocation is idempotent',async()=>{
  const {db,sqlite}=fixture();try{
   const a=await issueRegistrySession(db,'a',now);
   const results=await Promise.all([renewRegistrySession(db,a.refresh_token,now+1),renewRegistrySession(db,a.refresh_token,now+1)]);
   expect(results.filter(x=>x.session)).toHaveLength(1);
   const token=results.find(x=>x.session)!.session!.refresh_token;
   expect(await revokeRegistryCredential(db,token,now+2)).toBe(true);
   expect(await revokeRegistryCredential(db,token,now+3)).toBe(true);
   expect((await renewRegistrySession(db,token,now+3)).session).toBeNull();
   const old=await issueRegistrySession(db,'a',now);
   expect((await renewRegistrySession(db,old.refresh_token,now+45*86400)).session).toBeNull();
  }finally{sqlite.close()}
 });
 it('production and unapproved staging continue using only original KV credentials',async()=>{
  const map=new Map<string,string>(),env:any={PKR_ENV:'production',PKR_APPROVED_DEVICES_V1:'1',KV:{get:async(k:string)=>map.get(k)??null,put:async(k:string,v:string)=>{map.set(k,v)},delete:async(k:string)=>{map.delete(k)}}};
  expect(trackedDevicesEnabled(env)).toBe(false);
  const a=await issueDeviceSession(env,'a');expect(map.size).toBe(1);
  const b=await renewDeviceSession(env,a.refresh_token);expect(b?.user_id).toBe('a');expect(map.size).toBe(1);
  expect(trackedDevicesEnabled({...env,PKR_ENV:'staging',PKR_APPROVED_DEVICES_V1:undefined})).toBe(false);
 });
});
