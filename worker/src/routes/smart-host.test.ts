import {describe,it,expect} from 'vitest';
import {Hono} from 'hono';
import smart from './smart-host';
import {signJWT} from '../jwt';
import {planningPayload} from '../smart-host-utils';
const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
const root=new URL('../../',(import.meta as ImportMeta & {url:string}).url);
const secret='synthetic-host-planning-test-only-0123456789';
const flags={shared:true,attendance:false,physical:true};
async function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT);
  CREATE TABLE events(id TEXT PRIMARY KEY);
  CREATE TABLE event_members(event_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(event_id,user_id));
  CREATE TABLE games(id TEXT PRIMARY KEY,event_id TEXT);
  CREATE TABLE game_players(game_id TEXT,user_id TEXT,display_name TEXT,PRIMARY KEY(game_id,user_id));
  CREATE TABLE game_financial_audit(id INTEGER PRIMARY KEY,game_id TEXT,user_id TEXT,revision INTEGER,old_buy_ins INTEGER,new_buy_ins INTEGER,old_buy_in_total INTEGER,new_buy_in_total INTEGER,old_cashout INTEGER,new_cashout INTEGER,old_seat_number INTEGER,new_seat_number INTEGER,changed_at INTEGER);
  CREATE TABLE settlement_confirmation_events(id TEXT PRIMARY KEY,game_id TEXT,transfer_id TEXT,actor_id TEXT,action TEXT,previous_status TEXT,new_status TEXT,created_at INTEGER);
  INSERT INTO users VALUES('host','Host'),('cohost','Co-host'),('member','Member'),('other','Other');
  INSERT INTO events VALUES('room'),('otherroom');
  INSERT INTO event_members VALUES('room','host','host'),('room','cohost','cohost'),('room','member','member'),('otherroom','other','host');
  INSERT INTO games VALUES('game','room'),('foreign','otherroom');
  INSERT INTO game_players VALUES('game','member','Member');
  INSERT INTO game_financial_audit VALUES(1,'game','member',1,0,1,0,5000,NULL,NULL,NULL,1,1800000000);
  INSERT INTO settlement_confirmation_events VALUES('e','game','t','host','confirm','payer_claimed','paid',1800000001);`);
 const migration=readFileSync(new URL('migrations/20261129_host_planning_sync.sql',root),'utf8');db.exec(migration);db.exec(migration);
 const statement=(sql:string,args:any[]=[]):any=>({
  bind:(...values:any[])=>statement(sql,values),
  first:async()=>db.prepare(sql).get(...args)||null,
  all:async()=>({results:db.prepare(sql).all(...args)}),
  run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})
 });
 const env:any={JWT_SECRET:secret,DB:{prepare:(sql:string)=>statement(sql)}};
 const app=new Hono();app.route('/',smart);
 const tokens=new Map<string,string>();
 for(const id of ['host','cohost','member','other'])tokens.set(id,await signJWT({sub:id,name:id,email:id+'@fixture.invalid'},secret));
 const call=async(user:string,path:string,method='GET',data?:unknown)=>{
  const headers:Record<string,string>={'content-type':'application/json'};
  if(user)headers.Authorization='Bearer '+tokens.get(user);
  return app.request('https://fixture.invalid'+path,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})},env);
 };
 const audit=()=>JSON.stringify(db.prepare('SELECT * FROM game_financial_audit').all())+JSON.stringify(db.prepare('SELECT * FROM settlement_confirmation_events').all());
 return {db,call,audit};
}
const path='/events/room/host-planning/readiness:game';
describe('PKR host planning sync and audit',()=>{
 it('keeps planning data private to each approved host and club and rejects unauthorised reads and writes',async()=>{
  const f=await fixture();try{
   expect((await f.call('',path)).status).toBe(401);
   expect((await f.call('member',path)).status).toBe(403);
   expect((await f.call('other',path,'PUT',{expected_revision:0,data:flags})).status).toBe(403);
   expect((await f.call('host','/events/room/host-planning/readiness:foreign')).status).toBe(400);
   const start=await f.call('host',path);expect(await start.json()).toMatchObject({revision:0,data:null});
   expect((await f.call('host',path,'PUT',{expected_revision:0,data:flags})).status).toBe(200);
   expect(await (await f.call('cohost',path)).json()).toMatchObject({revision:0,data:null});
   expect(await (await f.call('host',path)).json()).toMatchObject({revision:1,data:flags});
   f.db.prepare("DELETE FROM event_members WHERE event_id='room' AND user_id='host'").run();
   expect((await f.call('host',path)).status).toBe(403);
  }finally{f.db.close()}
 });
 it('rejects stale overwrites, invalid payloads and unrelated kinds; never changes financial records',async()=>{
  const f=await fixture();try{
   const before=f.audit();
   expect((await f.call('host',path,'PUT',{expected_revision:0,data:flags})).status).toBe(200);
   expect((await f.call('host',path,'PUT',{expected_revision:0,data:{...flags,attendance:true}})).status).toBe(409);
   expect((await f.call('host',path,'PUT',{expected_revision:1,data:{...flags,physical:'yes'}})).status).toBe(400);
   expect((await f.call('host','/events/room/host-planning/historical-reference','PUT',{expected_revision:0,data:[]})).status).toBe(400);
   expect((await f.call('host',path,'PUT',{expected_revision:1,data:{...flags,attendance:true}})).status).toBe(200);
   expect(await (await f.call('host',path)).json()).toMatchObject({revision:2,data:{...flags,attendance:true}});
   expect(f.audit()).toBe(before);
  }finally{f.db.close()}
 });
 it('returns actual host-only audit rows with recorded payment actor and no inferred player actor',async()=>{
  const f=await fixture();try{
   const before=f.audit(),p='/games/game/change-history?kind=players';
   expect((await f.call('member',p)).status).toBe(403);
   expect((await f.call('other',p)).status).toBe(403);
   const result=await (await f.call('host',p)).json() as any;
   expect(result.rows[0]).toMatchObject({revision:1,display_name:'Member',new_buy_in_total:5000});
   expect(result.rows[0]).not.toHaveProperty('actor_id');
   expect((await (await f.call('cohost','/games/game/change-history?kind=payments')).json() as any).rows[0]).toMatchObject({actor_name:'Host',previous_status:'payer_claimed',new_status:'paid'});
   expect((await f.call('host',p+'&offset=-1')).status).toBe(400);
   expect(f.audit()).toBe(before);
  }finally{f.db.close()}
 });
 it('strips passwords and unrelated template fields and validates quantities',()=>{
  const item={id:'t',name:'Friday',setup:{location:'Club',notes:'',seats:'9',format:'cash',small_blind:'',big_blind:'',starting_chips:'',password:'secret'},arrivalTimes:['19:00'],scheduled_at:1800000000};
  const result=planningPayload('templates',[item]) as any[];
  expect(result[0].setup).not.toHaveProperty('password');
  expect(result[0]).not.toHaveProperty('scheduled_at');
  expect(()=>planningPayload('templates',[item,item])).toThrow();
  expect(()=>planningPayload('chips',{players:2,rows:[{value:25,available:-1,perPlayer:1}]})).toThrow();
 });
});
