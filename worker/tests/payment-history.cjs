'use strict';
// Isolated SQL fixtures. No network, real accounts, or production data.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const cache=new Map();
function load(name){
 if(cache.has(name))return cache.get(name).exports;
 const module={exports:{}};cache.set(name,module);
 const file=path.join(__dirname,'../src',name+'.ts');
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.equal(js.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
 new Function('require','module','exports',js.outputText)(p=>load(p.replace(/^\.\//,'')),module,module.exports);
 return module.exports;
}
const {recordPaymentTransitions,readPaymentHistory,reviewedPaymentIntent,correctionReason,parseHistoryCursor,PAYMENT_REVISION_SQL}=load('payment-history');
const game={id:'game-a',event_id:'club-a',status:'settled',results_token:'saved-a'};
const transferId='transfer-125';
function fixture(audit=true){
 const db=new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT);
 CREATE TABLE games(id TEXT PRIMARY KEY,event_id TEXT,status TEXT,results_token TEXT);
 CREATE TABLE event_members(event_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(event_id,user_id));
 CREATE TABLE settlement_transfers(id TEXT PRIMARY KEY,game_id TEXT,from_user TEXT,to_user TEXT,amount INTEGER,status TEXT,paid_at INTEGER,last_reminded_at INTEGER);
 CREATE TABLE settlement_notification_settings(game_id TEXT PRIMARY KEY,enabled INTEGER);
 CREATE TABLE settlement_confirmation_events(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,transfer_id TEXT REFERENCES settlement_transfers(id) ON DELETE SET NULL,actor_id TEXT NOT NULL,action TEXT NOT NULL,previous_status TEXT,new_status TEXT,created_at INTEGER NOT NULL DEFAULT (unixepoch()));
 CREATE TABLE pkr_financial_write_context(game_id TEXT PRIMARY KEY NOT NULL,actor_id TEXT NOT NULL,action TEXT NOT NULL,request_id TEXT NOT NULL);
 CREATE TABLE actor_fixture(game_id TEXT,actor_id TEXT,old_status TEXT,new_status TEXT);
 CREATE TRIGGER actor_fixture_update AFTER UPDATE ON settlement_transfers WHEN OLD.status IS NOT NEW.status BEGIN
 INSERT INTO actor_fixture VALUES(NEW.game_id,(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),OLD.status,NEW.status);END;
 INSERT INTO users VALUES('payer','Payer'),('recipient','Recipient'),('other','Other'),('cohost','Co-host'),('host','Host'),('foreign','Foreign host');
 INSERT INTO games VALUES('game-a','club-a','settled','saved-a'),('game-b','club-b','settled','saved-b');
 INSERT INTO event_members VALUES('club-a','payer','member'),('club-a','recipient','member'),('club-a','other','member'),('club-a','cohost','cohost'),('club-a','host','host'),('club-b','foreign','host');
 INSERT INTO settlement_transfers VALUES('transfer-125','game-a','payer','recipient',12500,'owed',NULL,NULL),('foreign-transfer','game-b','foreign','other',123,'owed',NULL,NULL),('second','game-a','other','recipient',300,'owed',NULL,NULL);
 INSERT INTO settlement_notification_settings VALUES('game-a',1),('game-b',1);`);
 const migration=fs.readFileSync(path.join(__dirname,'../migrations/20261231_payment_history.sql'),'utf8');db.exec(migration);db.exec(migration);
 const prep=(sql,args=[])=>({bind:(...a)=>prep(sql,a),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>execute(sql,args),execute:()=>execute(sql,args)});
 function execute(sql,args){return {success:true,results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}
 const env={PKR_SETTLEMENT_V2:'1',PKR_PAYMENT_HISTORY_V1:'1',PKR_FINANCIAL_ACTOR_AUDIT:audit?'1':'0',DB:{prepare:prep,batch:async statements=>{db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>s.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}}};
 const ctx=actor=>({env,get:()=>actor});
 const saved=(id=transferId)=>db.prepare('SELECT t.*, '+PAYMENT_REVISION_SQL+' AS payment_revision FROM settlement_transfers t WHERE t.id=?').get(id);
 const events=()=>db.prepare('SELECT * FROM settlement_confirmation_events ORDER BY rowid').all();
 const details=()=>db.prepare('SELECT * FROM pkr_payment_event_details ORDER BY rowid').all();
 const update=(actor,action,next,reason,record=saved(),at=1700000000)=>recordPaymentTransitions(ctx(actor),game,[record],{action,next,reason},at);
 const history=(actor,id=transferId,cursor)=>readPaymentHistory(env,actor,game.id,id,parseHistoryCursor(cursor));
 return {db,env,ctx,saved,events,details,update,history,close:()=>db.close()};
}
function use(fn,audit=true){return async()=>{const f=fixture(audit);try{await fn(f)}finally{f.close()}};}
test('PAY07/PAY08: exact $125 claim, dispute, administrative correction and reversal; earlier events survive reload',use(async f=>{
 assert.equal(await f.update('payer','sent','payer_claimed'),1);
 assert.equal(await f.update('recipient','not_received','not_received'),1);
 assert.equal(await f.update('cohost','host_override','paid','Bank receipt reviewed'),1);
 assert.equal(await f.update('host','host_override','owed','Correct mistaken paid record'),1);
 const h=await f.history('payer');assert.equal(h.current_status,'owed');assert.equal(h.events.length,4);
 assert.deepEqual(h.events.map(e=>[e.action,e.previous_status,e.new_status,e.actor_role,e.actor_capacity,e.reason]),[
 ['sent','owed','payer_claimed','member','payer',null],['not_received','payer_claimed','not_received','member','recipient',null],['host_override','not_received','paid','cohost','administrator','Bank receipt reviewed'],['host_override','paid','owed','host','administrator','Correct mistaken paid record']]);
 assert.equal(h.events[0].actor_name,'Payer');assert.equal(h.events[3].created_at,1700000000);
 assert.equal(h.missing_details,false);assert.equal(h.next_cursor,null);assert.equal(f.saved().amount,12500);assert.equal(f.saved().paid_at,null);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM actor_fixture WHERE actor_id IS NOT NULL').get().n,4);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM pkr_financial_write_context').get().n,0);
}));
test('PAY09: unrelated member, foreign host and unauthorised correction cannot write',use(async f=>{
 for(const actor of ['recipient','other','host','foreign'])await assert.rejects(f.update(actor,'sent','payer_claimed'));
 for(const actor of ['payer','recipient','other','foreign'])await assert.rejects(f.update(actor,'host_override','paid','Correction reason'));
 assert.equal(f.events().length,0);assert.equal(f.saved().status,'owed');
 assert.equal(await f.update('payer','sent','payer_claimed'),1);
 for(const actor of ['payer','other','cohost','foreign'])await assert.rejects(f.update(actor,'received','paid'));
 assert.equal(await f.update('recipient','received','paid'),1);
 assert.equal(f.saved().status,'paid');assert.equal(f.events().length,2);
}));
test('PAY09: exact-transfer read access, cross-club denial and revoked membership',use(async f=>{
 await f.update('payer','sent','payer_claimed');
 for(const actor of ['payer','recipient','cohost','host'])assert.equal((await f.history(actor)).events.length,1);
 for(const actor of ['other','foreign','missing'])assert.equal(await f.history(actor),null);
 assert.equal(await f.history('payer','foreign-transfer'),null);
 f.db.exec("DELETE FROM event_members WHERE event_id='club-a' AND user_id='recipient'");assert.equal(await f.history('recipient'),null);
 await assert.rejects(f.update('recipient','received','paid'));assert.equal(f.events().length,1);
}));
test('PAY07: old events keep unknown actor, role and reason; no guessed details',use(async f=>{
 f.db.exec("INSERT INTO settlement_confirmation_events VALUES('old','game-a','transfer-125','unknown-historical-actor','legacy_review','legacy','owed',1600000000)");
 await f.update('payer','sent','payer_claimed');const h=await f.history('host');
 assert.deepEqual(h.events.map(e=>e.id)[0],'old');assert.equal(h.events[0].actor_id,null);assert.equal(h.events[0].actor_role,null);assert.equal(h.events[0].reason,null);assert.equal(h.missing_details,true);assert.equal(h.history_may_be_incomplete,true);
 f.env.PKR_PAYMENT_HISTORY_V1='0';const fallback=await f.history('host');assert.equal(fallback.metadata_enabled,false);assert.equal(fallback.events.length,2);assert.equal(fallback.events[1].actor_role,null);
}));
test('PAY08: invalid or cancelled review does not write; legacy record remains untouched',use(async f=>{
 const before=f.saved();for(const reason of [undefined,null,'  ','x'.repeat(501),123])await assert.rejects(f.update('host','host_override','paid',reason));
 assert.deepEqual(f.saved(),before);assert.equal(f.events().length,0);
 f.db.exec("UPDATE settlement_transfers SET status='legacy' WHERE id='transfer-125'");await assert.rejects(f.update('host','host_override','paid','Reviewed'));assert.equal(f.saved().status,'legacy');assert.equal(f.events().length,0);
}));
test('PAY07: failed metadata insert rolls back payment and both audit records',use(async f=>{
 f.db.exec("CREATE TRIGGER reject_metadata BEFORE INSERT ON pkr_payment_event_details BEGIN SELECT RAISE(ABORT,'simulated failure'); END;");
 await assert.rejects(f.update('payer','sent','payer_claimed'));
 assert.equal(f.saved().status,'owed');assert.equal(f.events().length,0);assert.equal(f.details().length,0);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM actor_fixture').get().n,0);
}));
test('PAY07: stale status or changed amount produces no misleading history',use(async f=>{
 const snapshot=f.saved();await f.update('payer','sent','payer_claimed');
 assert.equal(await f.update('host','host_override','paid','Stale review',snapshot),0);assert.equal(f.events().length,1);
 const snapshot2=f.saved();f.db.exec("UPDATE settlement_transfers SET amount=12501 WHERE id='transfer-125'");
 assert.equal(await f.update('recipient','received','paid',undefined,snapshot2),0);assert.equal(f.events().length,1);
}));
test('PAY09: SQL still enforces role with older financial actor flag off',use(async f=>{
 assert.equal(await f.update('other','host_override','paid','No permission'),0);assert.equal(f.events().length,0);
 assert.equal(await f.update('host','host_override','paid','Verified receipt'),1);assert.equal(f.details()[0].actor_role,'host');
},false));
test('PAY09: player cannot respond after collection is disabled or game reopened',use(async f=>{
 f.db.exec("UPDATE settlement_notification_settings SET enabled=0 WHERE game_id='game-a'");assert.equal(await f.update('payer','sent','payer_claimed'),0);
 f.db.exec("UPDATE settlement_notification_settings SET enabled=1 WHERE game_id='game-a'; UPDATE games SET status='active' WHERE id='game-a'");assert.equal(await f.update('payer','sent','payer_claimed'),0);assert.equal(f.events().length,0);
}));
test('PAY07: pagination preserves all rows and same-second insertion order',use(async f=>{
 const insert=f.db.prepare('INSERT INTO settlement_confirmation_events(id,game_id,transfer_id,actor_id,action,previous_status,new_status,created_at) VALUES(?,?,?,?,?,?,?,?)');
 for(let i=0;i<203;i++)insert.run('event-'+i,'game-a',transferId,'payer','legacy_review','owed','payer_claimed',1700000000);
 let h=await f.history('host'),all=h.events.map(e=>e.id);assert.equal(h.events.length,100);while(h.next_cursor){h=await f.history('host',transferId,h.next_cursor);all.push(...h.events.map(e=>e.id));}assert.deepEqual(all,Array.from({length:203},(_,i)=>'event-'+i));
}));
test('PAY07: new schema flag off cannot perform a new metadata transition',use(async f=>{
 f.env.PKR_PAYMENT_HISTORY_V1='0';await assert.rejects(f.update('payer','sent','payer_claimed'));assert.equal(f.saved().status,'owed');
}));
test('PAY07: reject malformed cursors and correction reasons',()=>{
 for(const value of ['-1:0','x','1:','0:NaN','9999999999999999:0','1:2:3'])assert.equal(parseHistoryCursor(value),null);
 assert.deepEqual(parseHistoryCursor(undefined),{at:0,row:0});assert.deepEqual(parseHistoryCursor('1700000000:123'),{at:1700000000,row:123});
 assert.equal(correctionReason('  verified receipt  '),'verified receipt');assert.equal(correctionReason('x'.repeat(501)),null);
});

const {paymentReview,matchesPaymentReview}=load('payment-review');
test('PAY18 two independently reviewed conflicting transitions: one committed; both refresh the same result',use(async f=>{
 const first=f.saved(),second=f.saved();
 const outcomes=await Promise.allSettled([f.update('host','host_override','paid','Receipt reviewed',first),f.update('cohost','host_override','not_received','Conflicting evidence',second)]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled'&&x.value===1).length,1);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled'&&x.value===0).length,1);
 assert.equal(f.events().length,1);assert.equal((await f.history('payer')).current_status,f.saved().status);assert.equal((await f.history('recipient')).current_status,f.saved().status);
}));
test('PAY18 lost acknowledgement and repeated tap cannot create duplicate event',use(async f=>{
 const before=f.saved();const review=paymentReview(game,before);assert(review);assert(matchesPaymentReview(review,game,before));
 // Simulate transport discarding an acknowledged service result.
 await f.update('payer','sent','payer_claimed',undefined,before);
 assert.equal(matchesPaymentReview(review,game,f.saved()),false);
 assert.equal(await f.update('payer','sent','payer_claimed',undefined,before),0);
 assert.equal(f.events().length,1);assert.equal((await f.history('payer')).current_status,'payer_claimed');
}));
test('PAY18 same-second ABA reversal retains unique reviewed version',use(async f=>{
 const old=f.saved(),review=paymentReview(game,old);await f.update('host','host_override','paid','Receipt');await f.update('host','host_override','owed','Wrong payment');
 const fresh=f.saved();assert.equal(fresh.status,old.status);assert.equal(fresh.paid_at,old.paid_at);assert.notEqual(fresh.payment_revision,old.payment_revision);
 assert.equal(matchesPaymentReview(review,game,fresh),false);assert.equal(await f.update('cohost','host_override','paid','Stale prior review',old),0);assert.equal(f.events().length,2);
 assert.equal(await f.update('cohost','host_override','paid','New review',fresh),1);assert.equal(f.events().length,3);
}));
test('PAY18 missing review, altered cents, game token, actor scope or revision rejected',use(async f=>{
 const row=f.saved(),review=paymentReview(game,row);assert(review);
 for(const bad of [null,undefined,{},...['game_id','event_id','results_token','transfer_id','from','to','status','paid_at','revision'].map(k=>({...review,[k]:'wrong'})),{...review,amount:1}])assert.equal(matchesPaymentReview(bad,game,row),false);
 await assert.rejects(f.update('host','host_override','paid','Stale',{...row,payment_revision:undefined}));assert.equal(f.events().length,0);
}));
test('PAY18 shared reviewed version contract identical on Worker web and native',()=>{
 const root=path.resolve(__dirname,'../..'),src=fs.readFileSync(path.join(root,'worker/src/payment-review.ts'),'utf8');
 assert.equal(src,fs.readFileSync(path.join(root,'frontend/src/lib/payment-review.ts'),'utf8'));assert.equal(src,fs.readFileSync(path.join(root,'native/src/payment-review.ts'),'utf8'));
});

// PAY07: history pagination must not silently splice pages from different
// saved versions, even when a correction reverses to the original status.
test('PAY07: timeline revision changes after a same-status correction and reversal',use(async f=>{
 const before=await f.history('host');assert.match(before.history_revision,/^[a-f0-9]{64}$/);
 await f.update('host','host_override','paid','Reviewed receipt');
 await f.update('host','host_override','owed','Reverse mistaken receipt');
 const after=await f.history('host');
 assert.equal(before.current_status,after.current_status);assert.notEqual(before.history_revision,after.history_revision);
 assert.equal((await f.history('payer')).history_revision,after.history_revision);
 assert.equal(after.events.length,2);
}));
test('PAY07: concurrent correction and reversal during a history read must fail closed',use(async f=>{
 const original=f.env.DB.prepare;
 let injected=false;
 f.env.DB.prepare=(sql)=>{
  const statement=original(sql);
  if(!sql.includes('SELECT e.rowid AS sequence'))return statement;
  return {...statement,bind:(...args)=>{const bound=statement.bind(...args);return {...bound,all:async()=>{
   const result=await bound.all();
   if(!injected){injected=true;await f.update('host','host_override','paid','Correction during read');await f.update('host','host_override','owed','Reversal during read');}
   return result;
  }}}};
 };
 await assert.rejects(f.history('payer'),/history changed/i);assert.equal(injected,true);
 assert.equal(f.events().length,2);assert.equal(f.saved().status,'owed');
}));
test('PAY07: a failed D1 history read is not presented as an empty verified timeline',use(async f=>{
 const original=f.env.DB.prepare;
 f.env.DB.prepare=(sql)=>{const statement=original(sql);if(!sql.includes('SELECT e.rowid AS sequence'))return statement;return {...statement,bind:(...args)=>({...statement.bind(...args),all:async()=>({success:false,results:[]})})};};
 await assert.rejects(f.history('host'),/history.*(unavailable|verified)/i);
}));
