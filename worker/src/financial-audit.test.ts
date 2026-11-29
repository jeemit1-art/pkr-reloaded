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
  first:async()=>db.prepare(sql).get(...args)||null,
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
