import {describe,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
vi.mock('../src/push',()=>({sendPushToAccount:vi.fn()}));
import {sendPushToAccount} from '../src/push.ts';
import {sendPaymentReminders} from '../src/reminders.ts';
import payments from '../src/routes/payments.ts';
import {signJWT} from '../src/jwt.ts';
import {readPaymentReminderHistory} from '../src/payment-reminder-history.ts';
const secret='fictional-reminder-test-only-012345678901234567890';
const now=1800000000;
const migration=(name)=>readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE events(id TEXT PRIMARY KEY,name TEXT,status TEXT);
 CREATE TABLE games(id TEXT PRIMARY KEY,event_id TEXT,status TEXT,results_token TEXT);
 CREATE TABLE event_members(event_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(event_id,user_id));
 CREATE TABLE settlement_transfers(id TEXT PRIMARY KEY,game_id TEXT,from_user TEXT,to_user TEXT,from_name TEXT,to_name TEXT,amount INTEGER,status TEXT,created_at INTEGER,last_reminded_at INTEGER,reminder_count INTEGER,paid_at INTEGER);
 CREATE TABLE settlement_notification_settings(game_id TEXT PRIMARY KEY,enabled INTEGER,reminders_enabled INTEGER,last_broadcast_at INTEGER);
 INSERT INTO events VALUES('club-a','Fictional club','active'),('club-b','Another club','active');
 INSERT INTO games VALUES('game-a','club-a','settled','fixture-result');
 INSERT INTO event_members VALUES('club-a','payer','member'),('club-a','recipient','member'),('club-a','host','host'),('club-a','cohost','cohost'),('club-a','other','member'),('club-b','foreign','host');
 INSERT INTO settlement_transfers VALUES('transfer-a','game-a','payer','recipient','Payer','Recipient',9000,'owed',1799700000,NULL,0,NULL);
 INSERT INTO settlement_notification_settings VALUES('game-a',1,1,1799700000);`);
 db.exec(migration('20261230_notification_delivery.sql'));db.exec(migration('20261231_payment_reminder_history.sql'));db.exec(migration('20261231_payment_reminder_history.sql'));
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),async first(){return db.prepare(sql).get(...args)||null},async all(){return {success:true,results:db.prepare(sql).all(...args)}},async run(){return {success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}});
 const env={DB:{prepare:stmt},KV:{get:async()=>null,put:async()=>{}},JWT_SECRET:secret,PKR_ENV:'production',PKR_SETTLEMENT_V2:'1',PKR_NOTIFICATION_DELIVERY_V2:'1',PKR_PAYMENT_REMINDER_HISTORY_V1:'1',PKR_PHONE_MEMBERS_V1:'1'};
 const read=(at=now)=>readPaymentReminderHistory(env,'payer','game-a','transfer-a',at);
 const saved=()=>db.prepare("SELECT amount,status,paid_at,last_reminded_at,reminder_count FROM settlement_transfers WHERE id='transfer-a'").get();
 async function call(user,expected){const token=user?await signJWT({sub:user,email:user+'@example.invalid',name:user},secret):null;const response=await payments.request('https://fixture.invalid/games/game-a/transfers/transfer-a/reminder-history',{headers:token?{Authorization:'Bearer '+token}:{}},env);expect(response.status).toBe(expected);return response;}
 return {db,env,read,saved,call};
}
describe('PAY13 actual reserved payment reminder history',()=>{
 it('distinguishes unconfirmed, suppressed, and accepted outcomes without increasing success count for failed sends',async()=>{
  const f=fixture();try{
   const original=f.saved();
   const send=vi.mocked(sendPushToAccount);
   send.mockReset();send.mockImplementationOnce(async(_env,_club,_user,_payload,observe)=>{observe?.({attempted:1,accepted:0,failed:1,suppressed:0});return 0});
   await sendPaymentReminders(f.env,now);
   expect(f.saved()).toEqual(original);
   let report=await f.read();expect(report.latest).toMatchObject({outcome:'not_confirmed',accepted:0});expect(report.reminder_count).toBe(0);expect(report.schedule).toBe('scheduled');expect(report.next_eligible_at).toBeGreaterThan(now);
   await sendPaymentReminders(f.env,now);expect(send).toHaveBeenCalledTimes(1);
   const second=report.next_eligible_at;
   send.mockImplementationOnce(async(_env,_club,_user,_payload,observe)=>{observe?.({attempted:0,accepted:0,failed:0,suppressed:2});return 0});
   await sendPaymentReminders(f.env,second);
   expect(f.saved()).toEqual(original);report=await f.read(second);expect(report.latest).toMatchObject({outcome:'suppressed',accepted:0});expect(report.reminder_count).toBe(0);
   const third=report.next_eligible_at;
   send.mockImplementationOnce(async(_env,_club,_user,_payload,observe)=>{observe?.({attempted:2,accepted:1,failed:1,suppressed:1});return 1});
   await sendPaymentReminders(f.env,third);
   report=await f.read(third);expect(report.latest).toMatchObject({outcome:'accepted',accepted:1});expect(report.reminder_count).toBe(1);expect(report.next_eligible_at).toBe(third+86400);
   expect(f.saved()).toMatchObject({amount:9000,status:'owed',paid_at:null,reminder_count:1,last_reminded_at:third});
   expect(f.db.prepare('SELECT COUNT(*) AS n FROM pkr_payment_reminder_observations').get().n).toBe(3);
  }finally{f.db.close()}
 });
 it('unknown outcome and disabled/paid state never assert a successful reminder',async()=>{
  const f=fixture();try{const send=vi.mocked(sendPushToAccount);send.mockReset();send.mockRejectedValueOnce(Error('fictional transport error'));await sendPaymentReminders(f.env,now);const r=await f.read();expect(r.latest).toMatchObject({outcome:'uncertain',accepted:null});expect(r.reminder_count).toBe(0);f.db.exec("UPDATE settlement_notification_settings SET reminders_enabled=0");expect(await f.read()).toMatchObject({schedule:'disabled',next_eligible_at:null});f.db.exec("UPDATE settlement_transfers SET status='paid'");expect(await f.read()).toMatchObject({schedule:'not_required',next_eligible_at:null});}finally{f.db.close()}
 });
 it('returns only authorised original transfer; denies outsiders and removed membership; private no-store',async()=>{
  const f=fixture();try{await f.call(null,401);for(const user of ['other','foreign'])await f.call(user,403);for(const user of ['host','cohost','payer','recipient']){const r=await f.call(user,200);expect(r.headers.get('Cache-Control')).toBe('private,no-store');const body=await r.json();expect(body).toMatchObject({event_id:'club-a',game_id:'game-a',transfer_id:'transfer-a',viewer_id:user,reminder_count:0});expect(JSON.stringify(body)).not.toMatch(/token|endpoint|from_user|to_user/i);}f.db.exec("DELETE FROM event_members WHERE user_id='recipient'");await f.call('recipient',403);f.env.PKR_PAYMENT_REMINDER_HISTORY_V1='0';await f.call('host',503);}finally{f.db.close()}
 });
});
