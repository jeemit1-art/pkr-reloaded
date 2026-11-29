import {describe,it,expect} from 'vitest';
import {Hono} from 'hono';
import {signJWT} from './jwt';
import type {Env} from './types';
import historical from './routes/historical-import';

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
 const historyMigration=readFileSync(new URL('migrations/20261130_reviewed_history.sql',root),'utf8');
 db.exec(historyMigration);db.exec(historyMigration);
 const prep=(sql:string,args:any[]=[]):any=>({
  bind:(...values:any[])=>prep(sql,values),
  first:async()=>db.prepare(sql).get(...args)||null,
  all:async()=>({results:db.prepare(sql).all(...args)}),
  run:async()=>({success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),
  execute:()=>({success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}})
 });
 const env={JWT_SECRET:secret,PKR_FINANCIAL_ACTOR_AUDIT:'1',PKR_HISTORICAL_IMPORT_V1:'1',DB:{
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


const source=()=>({source_id:'hist-one',date:'2025-03-01',time:'19:00',venue:'Test venue',rows:[
 {source_name:'Example A',member_id:'host',buy_ins:1,buy_in_total:5000,cashout:10000},
 {source_name:'Example B',member_id:'member',buy_ins:1,buy_in_total:5000,cashout:0}
]});
const app=new Hono();app.route('/',historical);
async function call(f:ReturnType<typeof fixture>,actor:string,path:string,body:unknown){
 const token=actor?await signJWT({sub:actor,name:actor,email:actor+'@fixture.invalid'},secret):'';
 return app.request('https://fixture.invalid/events/room/historical-imports'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)},f.env);
}
async function preview(f:ReturnType<typeof fixture>,s=source()){
 const res=await call(f,'host','/preview',s);expect(res.status).toBe(200);return await res.json() as any;
}
function count(f:ReturnType<typeof fixture>,table:string){return f.db.prepare('SELECT COUNT(*) AS n FROM '+table).get()?.n;}
describe('Reviewed official historical cash game import',()=>{
 it('previews without changing records; rejects unauthorised, invalid and duplicate identities',async()=>{
  const f=fixture();try{
   for(const actor of ['cohost','member','other'])expect((await call(f,actor,'/preview',source())).status).toBe(403);
   expect((await call(f,'','/preview',source())).status).toBe(401);
   const result=await preview(f);expect(result.can_import).toBe(true);expect(result.review.total).toBe(10000);expect(result.review.payment_history).toBe('unverified');
   expect(count(f,'games')).toBe(2);expect(count(f,'pkr_historical_imports')).toBe(0);expect(f.rows()).toHaveLength(0);
   const unbalanced=source();unbalanced.rows[1].cashout=100;
   expect((await call(f,'host','/preview',unbalanced)).status).toBe(400);
   const duplicate=source();duplicate.rows[1].member_id='host';
   expect((await call(f,'host','/preview',duplicate)).status).toBe(400);
   const foreign=source();foreign.rows[1].member_id='other';
   expect((await call(f,'host','/preview',foreign)).status).toBe(400);
   expect((await call(f,'host','',{session:source(),preview_hash:result.preview_hash})).status).toBe(428);
   expect((await call(f,'host','',{session:source(),preview_hash:'0'.repeat(64),confirm:'IMPORT_REVIEWED_HISTORY'})).status).toBe(409);
   expect(count(f,'games')).toBe(2);f.empty();
  }finally{f.db.close()}
 });
 it('atomically posts exact historical results, never fabricates payment evidence, locks provenance and is idempotent',async()=>{
  const f=fixture();try{
   const s=source(),p=await preview(f,s),body={session:s,preview_hash:p.preview_hash,confirm:'IMPORT_REVIEWED_HISTORY'};
   const posted=await call(f,'host','',body);expect(posted.status).toBe(201);
   const result=await posted.json() as any,id=result.game_id;
   expect(f.db.prepare('SELECT status,variance,scheduled_at FROM games WHERE id=?').get(id)).toMatchObject({status:'settled',variance:0,scheduled_at:Date.parse('2025-03-01T19:00:00+10:00')/1000});
   const rows=f.db.prepare('SELECT user_id,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=? ORDER BY user_id').all(id);
   expect(rows).toEqual([{user_id:'host',buy_in_total:5000,cashout:10000,net:5000,settled_at:null},{user_id:'member',buy_in_total:5000,cashout:0,net:-5000,settled_at:null}]);
   expect(count(f,'settlement_transfers')).toBe(0);expect(count(f,'pkr_historical_imports')).toBe(1);
   expect(f.db.prepare('SELECT imported_by FROM pkr_historical_imports WHERE game_id=?').get(id)?.imported_by).toBe('host');
   expect(f.rows()).toHaveLength(3);expect(f.rows().every(r=>r.actor_id==='host'&&r.action==='reviewed_history_import')).toBe(true);
   const replay=await call(f,'host','',body);expect(replay.status).toBe(200);expect(await replay.json()).toMatchObject({game_id:id,already_imported:true});
   const other=source();other.source_id='another';const conflict=await preview(f,other);expect(conflict.can_import).toBe(false);
   expect((await call(f,'host','',{session:other,preview_hash:conflict.preview_hash,confirm:'IMPORT_REVIEWED_HISTORY'})).status).toBe(409);
   const changed=source();changed.rows[0].cashout=9000;changed.rows[1].cashout=1000;
   expect((await call(f,'host','/preview',changed)).status).toBe(409);
   expect(()=>f.db.prepare("UPDATE game_players SET net=0 WHERE game_id=?").run(id)).toThrow();
   expect(()=>f.db.prepare("UPDATE games SET status='active' WHERE id=?").run(id)).toThrow();
   expect(()=>f.db.prepare("DELETE FROM pkr_historical_imports WHERE game_id=?").run(id)).toThrow();
   expect(()=>f.db.prepare("INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount) VALUES('bad',?,'member','host',5000)").run(id)).toThrow();
   expect(count(f,'games')).toBe(3);expect(count(f,'settlement_transfers')).toBe(0);f.empty();
  }finally{f.db.close()}
 });
 it('rejects changed membership after preview and leaves no partial official history',async()=>{
  const f=fixture();try{
   const s=source(),p=await preview(f,s);
   f.db.exec("DELETE FROM event_members WHERE event_id='room' AND user_id='member'");
   const res=await call(f,'host','',{session:s,preview_hash:p.preview_hash,confirm:'IMPORT_REVIEWED_HISTORY'});
   expect(res.status).toBe(400);
   expect(count(f,'games')).toBe(2);expect(count(f,'pkr_historical_imports')).toBe(0);expect(f.rows()).toHaveLength(0);f.empty();
  }finally{f.db.close()}
 });
});
