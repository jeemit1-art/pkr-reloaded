import {describe,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import stage from '../src/staging.ts';
import {signJWT} from '../src/jwt.ts';
const schema=readFileSync(new URL('./fixtures/hosting-parity-staging-schema.sql',import.meta.url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;');db.exec(schema);
 db.prepare('INSERT INTO users(id,google_sub,email,name,plan) VALUES(?,?,?,?,?)').run('host','synthetic-host','host@example.invalid','Synthetic host','lifetime');
 db.prepare('INSERT INTO users(id,google_sub,email,name,plan) VALUES(?,?,?,?,?)').run('player','synthetic-player','player@example.invalid','Synthetic player','trial');
 db.prepare('INSERT INTO events(id,name,host_id,buy_in) VALUES(?,?,?,?)').run('room','Synthetic club','host',2000);
 db.prepare('INSERT INTO event_members(event_id,user_id,role) VALUES(?,?,?)').run('room','host','host');
 db.prepare('INSERT INTO event_members(event_id,user_id,role) VALUES(?,?,?)').run('room','player','member');
 function statement(sql,values=[]){
   function execute(){const results=db.prepare(sql).all(...values);const changes=/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql)?Number(db.prepare('SELECT changes() AS n').get().n):0;return {results,success:true,meta:{changes}};}
   return {bind:(...args)=>statement(sql,args),first:async(col)=>{const v=db.prepare(sql).get(...values);return v?col?v[col]:v:null;},all:async()=>execute(),run:async()=>execute(),raw:async()=>db.prepare(sql).all(...values).map(Object.values),execute};
 }
 const kv=new Map(),pending=[];
 const env={DB:{prepare:sql=>statement(sql),batch:async(stmts)=>{db.exec('BEGIN');try{const result=stmts.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}},
 KV:{get:async(k,t)=>{const v=kv.get(k);return v===undefined?null:t==='json'?JSON.parse(v):v;},put:async(k,v)=>{kv.set(k,v);},delete:async(k)=>{kv.delete(k);},list:async()=>({keys:[],list_complete:true})},
 PKR_ENV:'staging',FRONTEND_URL:'https://staging.mypkr.app',PKR_STAGE_BRANDED_ORIGINS:'1',PKR_STAGE_GOOGLE_CLIENT_SECRET:'synthetic-only',PKR_STAGE_JWT_SECRET:'synthetic-local-only',PKR_STAGE_CONTACT_KEY:'synthetic-contact-only',GOOGLE_CLIENT_ID:'synthetic-client',PKR_STRIPE_NEW_CHECKOUT_V1:'0'};
 for(const key of ['PKR_RSVP_V2','PKR_PHONE_MEMBERS_V1','PKR_PUSH_ROOMS_V2','PKR_SETTLEMENT_V2','PKR_INTEGRITY_REVISIONS','PKR_INTEGRITY_STACKS','PKR_FINANCIAL_ACTOR_AUDIT','PKR_HISTORICAL_IMPORT_V1','PKR_FREE_FIRST_GAME_V1','PKR_CLUB_PLANNING_V1','PKR_CLUB_EXTRAS_V1','PKR_HAND_TERMS_V1','PKR_HAND_ANTE_V1','PKR_HAND_STAGE_V1','PKR_OFFLINE_GUESTS_V1','PKR_TOURNAMENT_LATE_POLICY_V1','PKR_NOTIFICATION_CENTRE_V1'])env[key]='1';
 async function request(path,who='host',method='GET',body){
  const token=await signJWT({sub:who,email:who+'@example.invalid',name:'Synthetic '+who},env.PKR_STAGE_JWT_SECRET);
  const response=await stage.fetch(new Request('https://api-staging.mypkr.app'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:'https://staging.mypkr.app'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env,{waitUntil:p=>pending.push(Promise.resolve(p)),passThroughOnException:()=>{}});
  return {status:response.status,data:await response.json()};
 }
 return {db,request,close:async()=>{await Promise.allSettled(pending);db.close();}};
}
describe('actual application against observed staging schema, no remote access',()=>{
 it('lifetime host can create, RSVP, read profiles and start a cash game; player cannot start it',async()=>{
  vi.stubGlobal('fetch',async()=>{throw Error('External network prohibited')});
  const f=fixture();
  try{
   const me=await f.request('/auth/me');expect(me.status).toBe(200);expect(me.data.plan).toBe('lifetime');
   expect((await f.request('/events')).status).toBe(200);
   const create=await f.request('/events/room/games','host','POST',{format:'cash',scheduled_at:Math.floor(Date.now()/1000)+3600,seats:9,rsvp_arrival_times:['19:00','20:00']});
   expect(create.status,JSON.stringify(create.data)).toBe(201);const id=create.data.id;expect(typeof id).toBe('string');
   expect((await f.request('/games/'+id)).status).toBe(200);
   expect((await f.request('/games/'+id+'/rsvp-board')).status).toBe(200);
   expect((await f.request('/events/room/profiles')).status).toBe(200);
   const reply=await f.request('/games/'+id+'/rsvp-board','player','POST',{display_name:'Synthetic player',arrival_option:'19:00',seat_number:2});
   expect(reply.status,JSON.stringify(reply.data)).toBe(201);
   const board=await f.request('/games/'+id+'/rsvp-board');expect(board.status).toBe(200);expect(board.data.guests).toHaveLength(1);
   expect((await f.request('/games/'+id+'/start','player','POST',{})).status).toBe(403);
   const start=await f.request('/games/'+id+'/start','host','POST',{});expect(start.status,JSON.stringify(start.data)).toBe(200);
   const active=await f.request('/games/'+id);expect(active.status,JSON.stringify(active.data)).toBe(200);expect(active.data.status).toBe('active');
   expect(active.data.players.some(p=>p.display_name==='Synthetic player'&&p.seat_number===2)).toBe(true);
   expect(f.db.prepare('SELECT COUNT(*) AS n FROM pkr_financial_write_context').get().n).toBe(0);
   expect((await f.request('/games/'+id+'/start','host','POST',{})).status).toBe(409);
  }finally{await f.close();vi.unstubAllGlobals();}
 });
 it('creates a tournament and loads its game and blind schedule',async()=>{
  vi.stubGlobal('fetch',async()=>{throw Error('External network prohibited')});
  const f=fixture();
  try{
   const create=await f.request('/events/room/games','host','POST',{format:'tournament',scheduled_at:Math.floor(Date.now()/1000)+3600,seats:9,starting_chips:10000});
   expect(create.status,JSON.stringify(create.data)).toBe(201);
   const detail=await f.request('/games/'+create.data.id);expect(detail.status,JSON.stringify(detail.data)).toBe(200);expect(detail.data.format).toBe('tournament');
   expect(f.db.prepare('SELECT COUNT(*) AS n FROM tournament_levels WHERE game_id=?').get(create.data.id).n).toBeGreaterThan(0);
  }finally{await f.close();vi.unstubAllGlobals();}
 });
});
