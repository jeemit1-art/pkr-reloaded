// Full Hono route acceptance using real JWT authentication and fictional SQLite
// records. Network notification delivery is explicitly stubbed. No live DB.
import {describe,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
vi.mock('../src/push',()=>({sendPushToAccount:vi.fn(async()=>0)}));
import payments from '../src/routes/payments.ts';
import {signJWT} from '../src/jwt.ts';
import {PAYMENT_REVISION_SQL} from '../src/payment-history.ts';
import {paymentReview} from '../src/payment-review.ts';
const secret='fictional-payment-fixture-only-012345678901234567890';
const game={id:'game-a',event_id:'club-a',status:'settled',results_token:'fixture-token'};
const path='/games/game-a/transfers/transfer-a';
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE games(id TEXT PRIMARY KEY,event_id TEXT,status TEXT,results_token TEXT);
 CREATE TABLE event_members(event_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(event_id,user_id));
 CREATE TABLE settlement_transfers(id TEXT PRIMARY KEY,game_id TEXT,from_user TEXT,to_user TEXT,from_name TEXT,to_name TEXT,amount INTEGER,status TEXT,paid_at INTEGER,last_reminded_at INTEGER);
 CREATE TABLE settlement_notification_settings(game_id TEXT PRIMARY KEY,enabled INTEGER);
 CREATE TABLE settlement_confirmation_events(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,transfer_id TEXT REFERENCES settlement_transfers(id) ON DELETE SET NULL,actor_id TEXT NOT NULL,action TEXT NOT NULL,previous_status TEXT,new_status TEXT,created_at INTEGER NOT NULL DEFAULT(unixepoch()));
 INSERT INTO users VALUES('payer','Original Payer'),('recipient','Original Recipient'),('host','Original Host'),('cohost','Original Co-host'),('other','Other Member'),('foreign','Foreign Host');
 INSERT INTO games VALUES('game-a','club-a','settled','fixture-token'),('game-b','club-b','settled','foreign-token');
 INSERT INTO event_members VALUES('club-a','payer','member'),('club-a','recipient','member'),('club-a','host','host'),('club-a','cohost','cohost'),('club-a','other','member'),('club-b','foreign','host');
 INSERT INTO settlement_transfers VALUES('transfer-a','game-a','payer','recipient','Original Payer','Original Recipient',12500,'owed',NULL,NULL),('foreign-transfer','game-b','foreign','other','Foreign Host','Other Member',1,'owed',NULL,NULL);
 INSERT INTO settlement_notification_settings VALUES('game-a',1);
 INSERT INTO settlement_confirmation_events VALUES('old-unknown','game-a','transfer-a','deleted-user','legacy_review',NULL,'owed',1600000000);
 INSERT INTO settlement_confirmation_events VALUES('foreign-history','game-b','foreign-transfer','foreign','legacy_review',NULL,'owed',1600000000);`);
 db.exec(readFileSync(new URL('../migrations/20261231_payment_history.sql',import.meta.url),'utf8'));
 const statement=(sql,args=[])=>({bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)||null},async all(){return {success:true,results:db.prepare(sql).all(...args)}},async run(){return execute(sql,args)},execute:()=>execute(sql,args)});
 function execute(sql,args){return {success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}
 const env={DB:{prepare:statement,async batch(statements){db.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>s.execute());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}},JWT_SECRET:secret,PKR_SETTLEMENT_V2:'1',PKR_PAYMENT_HISTORY_V1:'1',PKR_FINANCIAL_ACTOR_AUDIT:'0'};
 const saved=()=>db.prepare('SELECT t.*,'+PAYMENT_REVISION_SQL+' AS payment_revision FROM settlement_transfers t WHERE t.id=?').get('transfer-a');
 const review=()=>paymentReview(game,saved());
 async function call(suffix,user,method='GET',body,expected=200){const token=user?await signJWT({sub:user,email:user+'@example.invalid',name:user},secret):null;const res=await payments.request('https://fixture.invalid'+path+suffix,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})},env);const data=await res.json();if(Array.isArray(expected))expect(expected,JSON.stringify(data)).toContain(res.status);else expect(res.status,JSON.stringify(data)).toBe(expected);return {status:res.status,data,cache:res.headers.get('Cache-Control')};}
 return {db,env,saved,review,call};
}
describe('PAY07 authenticated saved timeline',()=>{
 it('matches original source events across a claim, dispute, correction and reversal; never invents old actors',async()=>{const f=fixture();try{
  await f.call('/history',null,'GET',undefined,401);
  for(const user of ['other','foreign'])await f.call('/history',user,'GET',undefined,403);
  await f.call('/history?cursor=bad','host','GET',undefined,400);
  const before=(await f.call('/history','payer')).data;
  expect(before.events).toHaveLength(1);expect(before.events[0]).toMatchObject({id:'old-unknown',actor_id:null,actor_name:null,actor_role:null,reason:null});expect(before.missing_details).toBe(true);
  expect(before.history_revision).toMatch(/^[a-f0-9]{64}$/);
  await f.call('/respond','payer','POST',{action:'sent',review:f.review()});
  await f.call('/respond','recipient','POST',{action:'not_received',review:f.review()});
  await f.call('/status','cohost','PUT',{status:'paid',reason:'Verified fictional receipt',review:f.review()});
  await f.call('/status','host','PUT',{status:'owed',reason:'Reversed mistaken record',review:f.review()});
  const {data:h,cache}=await f.call('/history','host');expect(cache).toBe('private,no-store');expect(h.current_status).toBe('owed');expect(h.history_revision).not.toBe(before.history_revision);
  const source=f.db.prepare(`SELECT e.id,e.action,e.previous_status,e.new_status,e.created_at,d.actor_role,d.actor_capacity,d.reason FROM settlement_confirmation_events e LEFT JOIN pkr_payment_event_details d ON d.event_id=e.id WHERE e.game_id='game-a' AND e.transfer_id='transfer-a' ORDER BY e.created_at,e.rowid`).all();
  expect(h.events.map(({id,action,previous_status,new_status,created_at,actor_role,actor_capacity,reason})=>({id,action,previous_status,new_status,created_at,actor_role,actor_capacity,reason}))).toEqual(source);
  expect(h.events.slice(1).map(e=>[e.action,e.actor_role,e.actor_capacity,e.reason])).toEqual([['sent','member','payer',null],['not_received','member','recipient',null],['host_override','cohost','administrator','Verified fictional receipt'],['host_override','host','administrator','Reversed mistaken record']]);
  expect(h.events).toHaveLength(5);expect(h.events[0].actor_id).toBeNull();expect(h.missing_details).toBe(true);expect(f.saved()).toMatchObject({amount:12500,status:'owed',paid_at:null});
  expect((await f.call('/history','recipient')).data.history_revision).toBe(h.history_revision);
  f.db.exec("DELETE FROM event_members WHERE event_id='club-a' AND user_id='recipient'");await f.call('/history','recipient','GET',undefined,403);
 }finally{f.db.close()}});
 it('PAY18 two independently authenticated conflicting corrections and replay after lost acknowledgement',async()=>{const f=fixture();try{
  const before=structuredClone(f.review());const host={status:'paid',reason:'Host reviewed receipt',review:before},cohost={status:'not_received',reason:'Co-host disputed receipt',review:structuredClone(before)};
  const outcomes=await Promise.all([f.call('/status','host','PUT',host,[200,409]),f.call('/status','cohost','PUT',cohost,[200,409])]);
  expect(outcomes.map(x=>x.status).sort()).toEqual([200,409]);const winner=outcomes[0].status===200?{user:'host',body:host}:{user:'cohost',body:cohost};const saved=f.saved();expect(saved.status).toBe(winner.body.status);expect(saved.amount).toBe(12500);
  const [h,c]=await Promise.all([f.call('/history','host'),f.call('/history','cohost')]);expect(h.data.current_status).toBe(saved.status);expect(c.data.current_status).toBe(saved.status);expect(h.data.history_revision).toBe(c.data.history_revision);expect(h.data.events).toEqual(c.data.events);expect(h.data.events).toHaveLength(2);expect(h.data.events[1]).toMatchObject({actor_id:winner.user,new_status:saved.status,reason:winner.body.reason});
  // Deliberately discard the winning acknowledgement and replay its original reviewed request.
  await f.call('/status',winner.user,'PUT',winner.body,409);expect(f.saved()).toEqual(saved);
  const [afterHost,afterCoHost]=await Promise.all([f.call('/history','host'),f.call('/history','cohost')]);for(const a of [afterHost,afterCoHost]){expect(a.data.history_revision).toBe(h.data.history_revision);expect(a.data.events).toEqual(h.data.events);expect(a.data.current_status).toBe(saved.status)}
 }finally{f.db.close()}});
 it('detects a changed timeline between pages even when the saved status is unchanged',async()=>{const f=fixture();try{
  const insert=f.db.prepare('INSERT INTO settlement_confirmation_events VALUES(?,?,?,?,?,?,?,?)');
  for(let i=0;i<105;i++)insert.run('old-'+i,'game-a','transfer-a','payer','legacy_review','owed','owed',1600000001);
  const page=(await f.call('/history','host')).data;expect(page.events).toHaveLength(100);expect(page.next_cursor).toBeTruthy();
  await f.call('/status','host','PUT',{status:'paid',reason:'Temporary correction',review:f.review()});await f.call('/status','host','PUT',{status:'owed',reason:'Reversal',review:f.review()});
  const next=(await f.call('/history?cursor='+encodeURIComponent(page.next_cursor),'host')).data;
  expect(next.current_status).toBe(page.current_status);expect(next.history_revision).not.toBe(page.history_revision);
 }finally{f.db.close()}});
});
