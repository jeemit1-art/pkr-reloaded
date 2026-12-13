import games from './routes/games';
import {describe,it,expect} from 'vitest';
import {Hono} from 'hono';
import {financialBatch,financialWrite} from './financial-audit';
import {signJWT} from './jwt';
import type {Env} from './types';
import smart from './routes/smart-host';

const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
const root=new URL('../',(import.meta as ImportMeta & {url:string}).url);
const secret='fictional-audit-test-secret-no-live-credentials';
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 db.exec(readFileSync(new URL('staging.schema.sql',root),'utf8'));
 for(const id of ['host','cohost','member','other']){
  db.prepare('INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)').run(id,'fixture-'+id,id+'@fixture.invalid',id);
 }
 db.exec(`INSERT INTO events(id,name,host_id,buy_in) VALUES('room','Room','host',5000),('otherroom','Other room','other',5000);
 INSERT INTO event_members(event_id,user_id,role) VALUES('room','host','host'),('room','cohost','cohost'),('room','member','member'),('otherroom','other','host');
 INSERT INTO games(id,event_id,scheduled_at,status) VALUES('game','room',1700000000,'active'),('foreign','otherroom',1700000000,'active');
 INSERT INTO game_players(game_id,user_id,display_name,buy_ins,buy_in_total) VALUES('game','member','Member',1,5000);
 INSERT INTO tournament_state(game_id,status) VALUES('game','running');`);
 const migration=readFileSync(new URL('migrations/20261130_financial_actor_audit.sql',root),'utf8');
 db.exec(migration);db.exec(migration);
 const prep=(sql:string,args:any[]=[]):any=>({
  bind:(...values:any[])=>prep(sql,values),
  first:async(column?:string)=>{const row=db.prepare(sql).get(...args);return (column?row?.[column]:row)??null},
  all:async()=>({results:db.prepare(sql).all(...args)}),
  run:async()=>({success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),
  execute:()=>({success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}})
 });
 const env={JWT_SECRET:secret,PKR_FINANCIAL_ACTOR_AUDIT:'1',DB:{
  prepare:(sql:string)=>prep(sql),
  batch:async(statements:any[])=>{
   db.exec('BEGIN IMMEDIATE');
   try{const rows=statements.map(s=>s.execute());db.exec('COMMIT');return rows;}
   catch(e){db.exec('ROLLBACK');throw e;}
  }
 }} as unknown as Env;
 const context=(actor:string)=>({env,get:()=>actor});
 const rows=()=>db.prepare('SELECT * FROM pkr_financial_actor_events ORDER BY id').all() as any[];
 const empty=()=>expect(db.prepare('SELECT COUNT(*) AS n FROM pkr_financial_write_context').get()?.n).toBe(0);
 const current=()=>db.prepare("SELECT buy_in_total FROM game_players WHERE game_id='game' AND user_id='member'").get()?.buy_in_total;
 return {db,env,context,rows,empty,current};
}

describe('Atomic financial actor history',()=>{
 it('attributes a successful exact write, ignores no-op and stale edits, and keeps existing history unchanged',async()=>{
  const f=fixture();try{
   expect(f.rows()).toHaveLength(0);
   const update=(amount:number,expected:number)=>f.env.DB.prepare("UPDATE game_players SET buy_in_total=? WHERE game_id='game' AND user_id='member' AND buy_in_total=?").bind(amount,expected);
   expect((await financialWrite(f.context('cohost'),'game','buy_in',update(7500,5000))).meta.changes).toBe(1);
   expect(f.current()).toBe(7500);
   const [r]=f.rows();
   expect(r).toMatchObject({actor_id:'cohost',game_id:'game',entity_type:'game_players',entity_id:'member',operation:'update',action:'buy_in'});
   expect(JSON.parse(r.old_json).buy_in_total).toBe(5000);
   expect(JSON.parse(r.new_json).buy_in_total).toBe(7500);
   expect(JSON.parse(r.new_json)).not.toHaveProperty('whatsapp');
   expect(r.request_id).toBeTruthy();
   await financialWrite(f.context('host'),'game','buy_in',update(7500,7500));
   expect((await financialWrite(f.context('host'),'game','buy_in',update(9999,5000))).meta.changes).toBe(0);
   expect(f.rows()).toHaveLength(1);f.empty();
  }finally{f.db.close()}
 });
 it('rolls back a failed batch and rejects members, foreign hosts and revoked roles',async()=>{
  const f=fixture();try{
   const write=f.env.DB.prepare("UPDATE game_players SET buy_in_total=9000 WHERE game_id='game'");
   for(const actor of ['member','other','absent'])await expect(financialWrite(f.context(actor),'game','buy_in',write)).rejects.toThrow();
   await expect(financialBatch(f.context('host'),'game','settle_game',[
    write,f.env.DB.prepare("INSERT INTO games(id,event_id,scheduled_at) VALUES('game','room',1700000000)")
   ])).rejects.toThrow();
   expect(f.current()).toBe(5000);expect(f.rows()).toHaveLength(0);f.empty();
   f.db.exec("DELETE FROM event_members WHERE event_id='room' AND user_id='host'");
   await expect(financialWrite(f.context('host'),'game','buy_in',write)).rejects.toThrow();
   f.empty();
  }finally{f.db.close()}
 });
 it('preserves the original D1 batch outcomes and changes() guards; labels unwrapped writes unattributed',async()=>{
  const f=fixture();try{
   const result=await financialBatch(f.context('host'),'game','tournament_rebuy',[
    f.env.DB.prepare("UPDATE tournament_state SET total_chips_in_play=total_chips_in_play+100 WHERE game_id='game'"),
    f.env.DB.prepare("INSERT INTO tournament_rebuys(id,game_id,player_name,type,chips,amount_paid) SELECT 'rebuy','game','Member','rebuy',100,5000 WHERE changes()=1")
   ]);
   expect(result.map(r=>r.meta.changes)).toEqual([1,1]);
   expect(f.rows()[0]).toMatchObject({actor_id:'host',entity_type:'tournament_rebuys'});
   const second=await financialBatch(f.context('host'),'game','settle_game',[
    f.env.DB.prepare("UPDATE games SET status='settled',variance=0 WHERE id='game'"),
    f.env.DB.prepare("UPDATE game_players SET cashout=5000,net=0 WHERE game_id='game'")
   ]);
   expect(second.map(r=>r.meta.changes)).toEqual([1,1]);
   const settled=f.rows().slice(1);expect(settled).toHaveLength(2);
   expect(settled[0].request_id).toBe(settled[1].request_id);
   f.db.exec("UPDATE game_players SET cashout=5100 WHERE game_id='game'");
   expect(f.rows().at(-1)).toMatchObject({actor_id:null,request_id:null,action:'unattributed'});
   f.empty();
  }finally{f.db.close()}
 });
 it('permits the verified member payment actor at rank one and restricts the audit endpoint to hosts of the same room',async()=>{
  const f=fixture();try{
   f.db.exec("INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount) VALUES('t','game','member','host',5000)");
   await financialWrite(f.context('member'),'game','member_payment_confirmation',f.env.DB.prepare("UPDATE settlement_transfers SET status='payer_claimed' WHERE id='t'"),1);
   expect(f.rows().at(-1)).toMatchObject({actor_id:'member',entity_type:'settlement_transfers'});
   const app=new Hono();app.route('/',smart);
   const call=async(actor:string,path:string)=>{
    const token=actor?await signJWT({sub:actor,name:actor,email:actor+'@fixture.invalid'},secret):'';
    return app.request('https://fixture.invalid'+path,{headers:actor?{Authorization:'Bearer '+token}:{}},f.env);
   };
   const path='/games/game/change-history?kind=actions';
   expect((await call('',path)).status).toBe(401);
   expect((await call('member',path)).status).toBe(403);
   expect((await call('other',path)).status).toBe(403);
   const res=await call('cohost',path);expect(res.status).toBe(200);
   const payload=await res.json() as any;
   expect(payload.rows[0]).toMatchObject({actor_name:'member',action:'member_payment_confirmation'});
   expect(JSON.parse(payload.rows[0].old_json).status).toBe('owed');
   expect(JSON.parse(payload.rows[0].new_json).status).toBe('payer_claimed');
   expect((await call('host','/games/foreign/change-history?kind=actions')).status).toBe(403);
   f.empty();
  }finally{f.db.close()}
 });
});

describe('Native cash corrections with real SQLite transactions',()=>{
 function setup(){
  const f=fixture();
  f.env.PKR_SETTLEMENT_V2='1';f.env.PKR_HISTORICAL_IMPORT_V1='1';
  f.db.exec(`CREATE TABLE IF NOT EXISTS pkr_historical_imports(game_id TEXT PRIMARY KEY);
   DELETE FROM tournament_state;
   UPDATE game_players SET cashout=4000,seat_number=1;
   INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout)
    VALUES('game','host','Host',2,1,5000,6000);`);
  const app=new Hono();app.route('/',games);
  const request=async(path:string,body:unknown,actor='host')=>{
   const token=await signJWT({sub:actor,name:actor,email:actor+'@fixture.invalid'},secret);
   return app.request('https://fixture.invalid/games/game/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)},f.env);
  };
  const close=()=>request('settle-saved',{idempotency_key:'native-close-1234567890abcdef',expected:f.db.prepare('SELECT * FROM game_players').all()});
  const reopen=(actor='host',token?:string)=>request('reopen-reviewed',{results_token:token??f.db.prepare('SELECT results_token FROM games WHERE id=?').get('game').results_token},actor);
  return {...f,close,reopen};
 }
 it('reopens once for the host, preserves amounts and re-closes without duplicating players',async()=>{
  const f=setup();try{
   expect((await f.close()).status).toBe(201);
   expect((await f.reopen('cohost')).status).toBe(403);
   expect((await f.reopen('host','old-token')).status).toBe(409);
   expect((await f.reopen()).status).toBe(200);
   expect(f.db.prepare('SELECT cashout,net FROM game_players WHERE user_id=?').get('member')).toMatchObject({cashout:4000,net:null});
   expect(f.rows().some(r=>r.actor_id==='host'&&r.action==='reopen_game')).toBe(true);
   expect((await f.close()).status).toBe(201);
   expect(f.db.prepare('SELECT SUM(games_played) AS n FROM event_players').get().n).toBe(2);f.empty();
  }finally{f.db.close()}
 });
 it('leaves reported, paid, historical and collecting games untouched',async()=>{
  for(const change of ["UPDATE settlement_transfers SET status='payer_claimed'","UPDATE settlement_transfers SET status='paid',paid_at=42","INSERT INTO pkr_historical_imports VALUES('game')","INSERT INTO settlement_notification_settings(game_id,enabled) VALUES('game',1)"]){
   const f=setup();try{
    expect((await f.close()).status).toBe(201);f.db.exec(change);
    const rows=f.rows();expect((await f.reopen()).status).toBe(409);
    expect(f.rows()).toEqual(rows);expect(f.db.prepare('SELECT COUNT(*) n FROM settlements').get().n).toBe(1);f.empty();
   }finally{f.db.close()}
  }
 });
 it('keeps original payment evidence only for exact matching obligations',async()=>{
  for(const amount of [1000,999]){
   const f=setup();try{
    f.db.prepare("INSERT INTO paid_carryover VALUES('game','member','host',?,123)").run(amount);
    expect((await f.close()).status).toBe(amount===1000?201:409);
    if(amount===1000)expect(f.db.prepare('SELECT status,paid_at FROM settlement_transfers').get()).toMatchObject({status:'paid',paid_at:123});
    expect(f.db.prepare('SELECT COUNT(*) n FROM paid_carryover').get().n).toBe(amount===1000?0:1);
   }finally{f.db.close()}
  }
 });
});
