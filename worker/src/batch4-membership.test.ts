import {describe,it,expect} from 'vitest';
import {readMembership,writeMembership} from './batch4-membership';
import {memberChange} from './batch4-membership-contract';
const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
const sql=readFileSync(new URL('../migrations/20270101_member_lifecycle_audit.sql',(import.meta as ImportMeta & {url:string}).url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 db.exec(readFileSync(new URL('../staging.schema.sql',(import.meta as ImportMeta & {url:string}).url),'utf8'));
 for(const id of ['host','p','other','x'])db.prepare('INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)').run(id,'google-'+id,id+'@fixture.invalid',id);
 db.prepare('INSERT INTO events(id,name,host_id) VALUES(?,?,?)').run('club','Club','host');
 db.prepare('INSERT INTO events(id,name,host_id) VALUES(?,?,?)').run('other-club','Other','other');
 db.exec("INSERT INTO event_members(event_id,user_id,role,joined_at) VALUES('club','host','host',1),('club','p','member',2),('other-club','other','host',1),('other-club','x','member',2);");
 db.exec("INSERT INTO games(id,event_id,scheduled_at) VALUES('g','club',100); INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total,net) VALUES('g','p','p',1,2000,1000);");
 const original=JSON.stringify(db.prepare('SELECT * FROM game_players').all());
 const stmt=(q:string,args:unknown[]=[]):any=>({bind:(...v:unknown[])=>stmt(q,v),first:async()=>db.prepare(q).get(...args)||null,execute:()=>{const a=db.prepare(q);if(/^\s*(SELECT|WITH)\b/i.test(q))return {success:true,results:a.all(...args),meta:{changes:0}};return {success:true,results:[],meta:{changes:Number(a.run(...args).changes)}}}});
 const d1={prepare:(q:string)=>stmt(q),batch:async(stmts:any[])=>{db.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}} as unknown as D1Database;
 return {db,d1,original};
}
describe('Batch 4 membership audit isolated SQLite',()=>{
 for(const profile of ['staging','production'])it('rehearses additive objects twice against the retained '+profile+' schema fixture',()=>{
  const db=new DatabaseSync(':memory:');try{
   db.exec('PRAGMA foreign_keys=ON');
   db.exec(readFileSync(new URL('../tests/fixtures/hosting-parity-'+profile+'-schema.sql',(import.meta as ImportMeta & {url:string}).url),'utf8'));
   db.exec("INSERT INTO users(id,google_sub,email,name) VALUES('owner','owner-fixture','owner@fixture.invalid','Owner'); INSERT INTO events(id,name,host_id) VALUES('club','Fixture club','owner'); INSERT INTO event_members(event_id,user_id,role) VALUES('club','owner','host');");
   const original=JSON.stringify(db.prepare('SELECT * FROM event_members').all());
   db.exec(sql);db.exec(sql);
   expect(JSON.stringify(db.prepare('SELECT * FROM event_members').all())).toBe(original);
   expect(db.prepare('SELECT enabled FROM pkr_member_audit_policy').get().enabled).toBe(0);
   expect(db.prepare('SELECT COUNT(*) n FROM pkr_member_audit_events').get().n).toBe(0);
   expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  }finally{db.close()}
 });

 it('is additive and disabled; role, archive and restore retain identity and saved records',async()=>{const f=fixture();try{
  expect(await readMembership(f.d1,'club','host')).toMatchObject({available:false});
  f.db.exec(sql);f.db.exec(sql);expect(f.db.prepare('SELECT COUNT(*) n FROM pkr_member_audit_events').get().n).toBe(0);
  expect(await readMembership(f.d1,'club','host')).toMatchObject({available:false});
  f.db.exec('UPDATE pkr_member_audit_policy SET enabled=1 WHERE id=1');
  const read=async()=>{const r=await readMembership(f.d1,'club','host');if(!r?.available)throw Error('Missing audit');return r};
  const entry=()=>read().then(r=>r.entries.find(x=>x.user_id==='p')!);
  const initial=await entry();expect(initial).toMatchObject({role:'member',joined_at:2,last_event:null});
  expect(await readMembership(f.d1,'club','p')).toBeNull();
  expect(await readMembership(f.d1,'other-club','host')).toBeNull();
  const promote=memberChange(initial,'host','role','cohost');
  await writeMembership({DB:f.d1},'club','host','p',promote);
  expect(await entry()).toMatchObject({role:'cohost'});
  await expect(writeMembership({DB:f.d1},'club','host','p',promote)).rejects.toThrow();
  await writeMembership({DB:f.d1},'club','host','p',memberChange(await entry(),'host','archive',null));
  expect(await entry()).toMatchObject({role:null,joined_at:null});
  await writeMembership({DB:f.d1},'club','host','p',memberChange(await entry(),'host','restore','member'));
  expect(await entry()).toMatchObject({role:'member'});
  const events=(await read()).events;expect(events.map(x=>x.action)).toEqual(['restored','archived','role_changed']);expect(events.every(x=>x.actor_id==='host'&&x.source==='host_review')).toBe(true);
  expect(f.db.prepare('SELECT COUNT(*) n FROM pkr_member_audit_context').get().n).toBe(0);
  expect(JSON.stringify(f.db.prepare('SELECT * FROM game_players').all())).toBe(f.original);
  expect(f.db.prepare("SELECT COUNT(*) n FROM users WHERE id='p'").get().n).toBe(1);
  f.db.exec("UPDATE event_members SET role='cohost' WHERE event_id='club' AND user_id='p'");
  expect((await read()).events[0]).toMatchObject({actor_id:null,source:'existing_membership_flow'});
  f.db.exec(sql);expect(f.db.prepare('SELECT enabled FROM pkr_member_audit_policy').get().enabled).toBe(1);
  expect(f.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
 }finally{f.db.close()}});
 it('rejects invalid actor, other club and closed club without changing membership',async()=>{const f=fixture();try{f.db.exec(sql);f.db.exec('UPDATE pkr_member_audit_policy SET enabled=1');const r=await readMembership(f.d1,'club','host');if(!r?.available)throw Error('Missing audit');const e=r.entries.find(x=>x.user_id==='p')!,change=memberChange(e,'host','archive',null);await expect(writeMembership({DB:f.d1},'club','p','p',change)).rejects.toThrow();await expect(writeMembership({DB:f.d1},'club','host','x',change)).rejects.toThrow();f.db.exec("UPDATE events SET status='ended' WHERE id='club'");await expect(writeMembership({DB:f.d1},'club','host','p',change)).rejects.toThrow();expect(f.db.prepare("SELECT role FROM event_members WHERE event_id='club' AND user_id='p'").get().role).toBe('member');expect(f.db.prepare('SELECT COUNT(*) n FROM pkr_member_audit_events').get().n).toBe(0);expect(f.db.prepare('SELECT COUNT(*) n FROM pkr_member_audit_context').get().n).toBe(0);}finally{f.db.close()}});
});
