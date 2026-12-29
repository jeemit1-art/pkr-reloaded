import {describe,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import stage from '../src/staging.ts';
import production from '../src/index.ts';
import {signJWT} from '../src/jwt.ts';
function fixture(profile='staging'){
 const schema=readFileSync(new URL('./fixtures/hosting-parity-'+profile+'-schema.sql',import.meta.url),'utf8');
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
 const prod=profile==='production';
 if(prod){env.PKR_ENV='production';env.FRONTEND_URL='https://mypkr.app';env.PKR_STAGE_BRANDED_ORIGINS='0';env.JWT_SECRET=env.PKR_STAGE_JWT_SECRET;env.GOOGLE_CLIENT_SECRET='synthetic-only';}
 async function request(path,who='host',method='GET',body){
  const token=await signJWT({sub:who,email:who+'@example.invalid',name:'Synthetic '+who},env.PKR_STAGE_JWT_SECRET);
  const response=await (prod?production:stage).fetch(new Request((prod?'https://api.mypkr.app':'https://api-staging.mypkr.app')+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:env.FRONTEND_URL},...(body===undefined?{}:{body:JSON.stringify(body)})}),env,{waitUntil:p=>pending.push(Promise.resolve(p)),passThroughOnException:()=>{}});
  return {status:response.status,data:await response.json()};
 }
 return {db,request,close:async()=>{await Promise.allSettled(pending);db.close();}};
}
describe.each(['staging','production'])('actual application against observed %s schema, synthetic flag rehearsal only',profile=>{
 it('lifetime host can create, RSVP, read profiles and start a cash game; player cannot start it',async()=>{
  vi.stubGlobal('fetch',async()=>{throw Error('External network prohibited')});
  const f=fixture(profile);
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
   const p=active.data.players[0],uid=encodeURIComponent(p.user_id);
   const buy={count:1,total:2000,expected_count:p.buy_ins,expected_total:p.buy_in_total,expected_revision:p.revision};
   const purchase=await f.request('/games/'+id+'/buyin/'+uid,'host','PUT',buy);expect(purchase.status,JSON.stringify(purchase.data)).toBe(200);
   expect((await f.request('/games/'+id+'/buyin/'+uid,'host','PUT',buy)).status).toBe(409);
   const sync={seat_number:p.seat_number,expected_revision:purchase.data.revision,before:[1,2000,p.cashout],after:[2,4000,3500]};
   const saved=await f.request('/games/'+id+'/cash-seat-sync/'+uid,'host','PUT',sync);expect(saved.status,JSON.stringify(saved.data)).toBe(200);
   expect((await f.request('/games/'+id+'/cash-seat-sync/'+uid,'host','PUT',sync)).status).toBe(409);
   const after=await f.request('/games/'+id);expect(after.data.players[0]).toMatchObject({buy_ins:2,buy_in_total:4000,cashout:3500,revision:saved.data.revision});
   expect((await f.request('/games/'+id+'/hands')).status).toBe(200);
  }finally{await f.close();vi.unstubAllGlobals();}
 });
 it('creates a tournament and loads its game and blind schedule',async()=>{
  vi.stubGlobal('fetch',async()=>{throw Error('External network prohibited')});
  const f=fixture(profile);
  try{
   const create=await f.request('/events/room/games','host','POST',{format:'tournament',scheduled_at:Math.floor(Date.now()/1000)+3600,seats:9,starting_chips:10000});
   expect(create.status,JSON.stringify(create.data)).toBe(201);
   const detail=await f.request('/games/'+create.data.id);expect(detail.status,JSON.stringify(detail.data)).toBe(200);expect(detail.data.format).toBe('tournament');
   const id=create.data.id;
   expect(f.db.prepare('SELECT COUNT(*) AS n FROM tournament_levels WHERE game_id=?').get(id).n).toBeGreaterThan(0);
   const policy=await f.request('/games/'+id+'/tournament/registration-policy','host','POST',{cutoff:2});expect(policy.status,JSON.stringify(policy.data)).toBe(200);
   expect((await f.request('/games/'+id+'/tournament/registration-policy')).data.cutoff).toBe(2);
   for(const [name,seat] of [['Synthetic A',2],['Synthetic B',4]]){
    const reply=await f.request('/games/'+id+'/rsvp-board','player','POST',{display_name:name,arrival_option:'19:00',seat_number:seat});expect(reply.status,JSON.stringify(reply.data)).toBe(201);
   }
   const start=await f.request('/games/'+id+'/start','host','POST',{});expect(start.status,JSON.stringify(start.data)).toBe(200);
   const loaded=await f.request('/games/'+id);expect(loaded.data.players).toHaveLength(2);
   for(const p of loaded.data.players){
    const buy=await f.request('/games/'+id+'/buyin/'+encodeURIComponent(p.user_id),'host','PUT',{count:1,total:2000,expected_count:p.buy_ins,expected_total:p.buy_in_total,expected_revision:p.revision});expect(buy.status,JSON.stringify(buy.data)).toBe(200);
   }
   const clock=await f.request('/games/'+id+'/tournament/start','host','POST',{});expect(clock.status,JSON.stringify(clock.data)).toBe(200);expect(clock.data.total_chips_in_play).toBe(20000);
   const current=await f.request('/games/'+id+'/tournament');expect(current.status).toBe(200);expect(current.data.state.status).toBe('running');
   const expected={expected_status:'running',expected_level:current.data.state.current_level,expected_started_at:current.data.state.level_started_at};
   const paused=await f.request('/games/'+id+'/tournament/pause','host','POST',expected);expect(paused.status).toBe(200);expect(paused.data.status).toBe('paused');
   expect((await f.request('/games/'+id+'/tournament/pause','host','POST',expected)).status).toBe(409);
   const resumed=await f.request('/games/'+id+'/tournament/pause','host','POST',{expected_status:'paused',expected_level:current.data.state.current_level,expected_started_at:current.data.state.level_started_at});expect(resumed.status).toBe(200);
   const hand=await f.request('/games/'+id+'/hands','host','POST',{mode:'full',dealer_seat:2,sb_seat:2,bb_seat:4,expected_hand_no:0,nominal_small_blind:25,nominal_big_blind:50,nominal_ante:10,nominal_ante_mode:'individual'});expect(hand.status,JSON.stringify(hand.data)).toBe(201);
   const opening=loaded.data.players.map(p=>({user_id:p.user_id,display_name:p.display_name,seat_number:p.seat_number,opening_chips:10000}));
   const stacks=await f.request('/games/'+id+'/hands/'+hand.data.id+'/confirm-stacks','host','POST',{verified:true,opening_stacks:opening});expect(stacks.status,JSON.stringify(stacks.data)).toBe(200);
   expect(f.db.prepare('SELECT nominal_ante FROM hand_ante_terms WHERE hand_id=?').get(hand.data.id).nominal_ante).toBe(10);
   expect((await f.request('/games/'+id+'/hands/'+hand.data.id+'/confirm-stacks','host','POST',{verified:true,opening_stacks:opening})).status).toBe(409);
   expect((await f.request('/games/'+id+'/hands')).status).toBe(200);
  }finally{await f.close();vi.unstubAllGlobals();}
 });
});
