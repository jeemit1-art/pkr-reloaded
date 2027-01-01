const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const source=readFileSync(path.join(__dirname,'../src/waitlist-position.ts'),'utf8');
const sql=source.split('`')[1];
test('own queue position is scoped, stable, excludes revoked guests and expired offers',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec("CREATE TABLE game_waitlist(game_id TEXT,user_id TEXT,status TEXT,created_at INTEGER,expires_at INTEGER);CREATE TABLE games(id TEXT,event_id TEXT);CREATE TABLE event_members(event_id TEXT,user_id TEXT);CREATE TABLE pkr_game_invite_access(game_id TEXT,user_id TEXT,revoked_at INTEGER);INSERT INTO games VALUES('g','c'),('other','d');INSERT INTO event_members VALUES('c','a'),('c','b'),('c','offer');INSERT INTO pkr_game_invite_access VALUES('g','guest',NULL),('g','revoked',1);INSERT INTO game_waitlist VALUES('g','a','waiting',10,NULL),('g','b','waiting',10,NULL),('g','guest','waiting',20,NULL),('g','revoked','waiting',1,NULL),('g','offer','offered',1,unixepoch()+1000),('other','other','waiting',1,NULL);");
 const own=db.prepare(sql);
 assert.equal(own.get('g','offer').position,1);assert.equal(own.get('g','a').position,2);assert.equal(own.get('g','b').position,3);assert.equal(own.get('g','guest').position,4);assert.equal(own.get('other','b'),undefined);
 db.exec("UPDATE game_waitlist SET expires_at=unixepoch()-1 WHERE user_id='offer'");
 assert.equal(own.get('g','offer').position,null);assert.equal(own.get('g','a').position,1);assert.equal(own.get('g','b').position,2);
 db.exec("UPDATE game_waitlist SET status='withdrawn' WHERE user_id='a'");
 assert.equal(own.get('g','b').position,1);
 }finally{db.close()}
});
