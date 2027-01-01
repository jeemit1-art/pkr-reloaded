import {describe,it,expect} from 'vitest';
import {reportPage} from './batch4-report-page';
import {computeRoomLeaderboard} from './player-leaderboard';
import {reportingUnusedSeats} from './reporting-unused-seats';
const sqliteName='node:sqlite',fsName='node:fs';
const {DatabaseSync}=await import(/* @vite-ignore */ sqliteName);
const {readFileSync}=await import(/* @vite-ignore */ fsName);
const profileUrl=(profile:string)=>new URL('../tests/fixtures/hosting-parity-'+profile+'-schema.sql',(import.meta as ImportMeta & {url:string}).url);
type Player={game_id:string;user_id:string;display_name:string;net:number|null;buy_in_total:number;cashout:number|null;buy_ins:number;settled_at:number|null};
type Detail={id:string;event_id:string;scheduled_at:number;status:string;historical_import:boolean;reporting_unused_player_ids?:string[];players:Player[]};
function fixture(n:number,profile='staging'){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 db.exec(readFileSync(profileUrl(profile),'utf8'));
 for(const id of ['host','a','b','outsider'])db.prepare('INSERT INTO users(id,google_sub,email,name) VALUES(?,?,?,?)').run(id,'google-'+id,id+'@fixture.invalid','Player '+id);
 db.exec("INSERT INTO events(id,name,host_id) VALUES('club','Fixture club','host'),('other','Other club','outsider'); INSERT INTO event_members(event_id,user_id,role) VALUES('club','host','host'),('club','a','member'),('club','b','member'),('other','outsider','host');");
 const game=db.prepare("INSERT INTO games(id,event_id,scheduled_at,status,results_token,variance) VALUES(?,?,?,'settled',?,0)");
 const player=db.prepare('INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout,net,settled_at) VALUES(?,?,?,?,?,?,?,?,?)');
 const transfer=db.prepare('INSERT INTO settlement_transfers(id,game_id,from_user,to_user,amount,status) VALUES(?,?,?,?,?,?)');
 const settlement=db.prepare('INSERT INTO settlements(id,game_id,idempotency_key,payload_json) VALUES(?,?,?,?)');
 db.exec('BEGIN');
 for(let i=0;i<n;i++){
  const id='g-'+String(i).padStart(4,'0'),date=1700000000+Math.floor(i/2)*60,stamp=date+3600,net=[3000,-1000,0][i%3],token='token-'+id,sid='settled-'+id;
  game.run(id,'club',date,token);
  const rows=[{user_id:'a',display_name:'Player a',net},{user_id:'b',display_name:'Player b',net:-net}].map(p=>({...p,buy_ins:1,buy_in_total:10000,cashout:10000+p.net,settled_at:stamp}));
  rows.forEach((p,j)=>player.run(id,p.user_id,p.display_name,j+1,p.buy_ins,p.buy_in_total,p.cashout,p.net,p.settled_at));
  const transfers=net===0?[]:[{from:net>0?'b':'a',to:net>0?'a':'b',amount:Math.abs(net)}];
  for(const t of transfers)transfer.run('transfer-'+id,id,t.from,t.to,t.amount,'owed');
  settlement.run(sid,id,'request-'+id,JSON.stringify({settlement_id:sid,game_id:id,results_token:token,settled_at:stamp,variance:0,results:rows,transfers}));
  if(i===0){
   // Simulate a historical seat that predates installation of the revision
   // audit. ONLY the disposable in-memory fixture is altered. Restore the
   // exact retained trigger immediately, never delete any audit record.
   const trigger=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='trg_pkr_player_revision_insert'").get();
   if(!trigger?.sql)throw Error('Expected original revision trigger');
   db.exec('DROP TRIGGER trg_pkr_player_revision_insert');
   try{player.run(id,'unused','Unused seat',3,0,0,null,null,null)}finally{db.exec(trigger.sql)}
   expect(db.prepare("SELECT COUNT(*) n FROM game_financial_audit WHERE game_id=? AND user_id='unused'").get(id).n).toBe(0);
  }
 }
 game.run('foreign-game','other',1700000000,'foreign-token');
 player.run('foreign-game','outsider','Player outsider',1,1,10000,99999,89999,1700003600);
 db.exec("INSERT INTO games(id,event_id,scheduled_at,status) VALUES('cancelled','club',1700000001,'cancelled');COMMIT;");
 const calls:string[]=[];
 const stmt=(q:string,args:unknown[]=[]):any=>({bind:(...v:unknown[])=>stmt(q,v),all:async()=>{calls.push(q);if(!/^\s*(SELECT|WITH)\b/i.test(q))throw Error('Only fixture reads allowed');return {results:db.prepare(q).all(...args)}}});
 const d1={prepare:(q:string)=>stmt(q)} as unknown as D1Database;
 const saved=()=>JSON.stringify(['games','game_players','settlements','settlement_transfers','event_members'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY rowid').all()));
 return {db,d1,calls,saved};
}
async function pages(db:D1Database,room='club'){
 let offset=0,version:string|null=null,requests=0;const details:Detail[]=[];
 do{const page=await reportPage(db,room,offset,version,true);if(!page||'legacy' in page)throw Error('Expected complete fixture page');requests++;version=page.version;expect(page.offset).toBe(offset);details.push(...page.games as Detail[]);if(page.next_offset===null){expect(details.length).toBe(page.total_games);break}offset=page.next_offset}while(requests<25);
 return {details,requests};
}
function totals(rows:Detail[]){return rows.flatMap(g=>g.players).reduce((a,p)=>({net:a.net+(p.net??0),buyin:a.buyin+(p.net===null?0:p.buy_in_total),cashout:a.cashout+(p.net===null?0:p.cashout!),count:a.count+Number(p.net!==null)}),{net:0,buyin:0,cashout:0,count:0})}
describe('Batch 4 reporting on actual disposable SQLite schema',()=>{
 for(const profile of ['staging','production'])for(const n of [10,50,200])it(profile+' '+n+' games: exact original totals, read counts, stable pages and timing evidence',async()=>{
  const f=fixture(n,profile);try{
   const original=f.saved(),ids=f.db.prepare("SELECT id,event_id,scheduled_at,status FROM games WHERE event_id='club' AND status='settled' ORDER BY scheduled_at,id").all() as Detail[];
   const oldTimes:number[]=[],newTimes:number[]=[];let result:Awaited<ReturnType<typeof pages>>|null=null,oldReads=0,newReads=0,originalDetails:Detail[]=[];
   for(let repeat=0;repeat<3;repeat++){
    f.calls.length=0;let at=Date.now();originalDetails=[];
    for(const g of ids){const players=(await f.d1.prepare('SELECT game_id,user_id,display_name,seat_number,buy_ins,buy_in_total,cashout,net,settled_at FROM game_players WHERE game_id=? ORDER BY user_id').bind(g.id).all<Player>()).results;const unused=await reportingUnusedSeats(f.d1,'club',g.id);originalDetails.push({...g,historical_import:false,players,...(unused.has(g.id)?{reporting_unused_player_ids:unused.get(g.id)}:{})})}
    oldTimes.push(Date.now()-at);oldReads=f.calls.length;
    f.calls.length=0;at=Date.now();result=await pages(f.d1);newTimes.push(Date.now()-at);newReads=f.calls.length;
    expect(result.details).toEqual(originalDetails);
   }
   const actual=result!;expect(actual.requests).toBe(Math.ceil(n/50));expect(oldReads).toBe(n*2);expect(newReads).toBe(actual.requests*2);
   expect(actual.details[0].reporting_unused_player_ids).toEqual(['unused']);
   expect(new Set(actual.details.map(g=>g.id)).size).toBe(n);expect(actual.details.every(g=>g.event_id==='club')).toBe(true);
   expect(totals(actual.details)).toEqual({net:0,buyin:n*20000,cashout:n*20000,count:n*2});
   const leaders=await computeRoomLeaderboard(f.d1,'club');
   expect(leaders.audit.source_rows).toBe(n*2);
   for(const l of leaders.leaders){const rows=actual.details.flatMap(g=>g.players).filter(p=>p.user_id===l.user_id&&p.net!==null);expect(l.total_net).toBe(rows.reduce((a,p)=>a+p.net!,0));expect(l.games_played).toBe(n);expect(l.games_won).toBe(rows.filter(p=>p.net!>0).length);expect(l.source_game_players.length).toBe(n)}
   expect(f.saved()).toBe(original);
   const median=(xs:number[])=>xs.slice().sort((a,b)=>a-b)[1];
   console.log('BATCH4_REPORT_BENCHMARK '+JSON.stringify({profile,games:n,baselineDetailRequests:n,pagedDetailRequests:actual.requests,baselineSqlReads:oldReads,pagedSqlReads:newReads,baselineMedianMs:median(oldTimes),pagedMedianMs:median(newTimes),pagedSlowestMs:Math.max(...newTimes),baselineSlowestMs:Math.max(...oldTimes),responseBytes:new TextEncoder().encode(JSON.stringify(actual.details)).byteLength,errors:0,fixtureOnly:true,netCents:0}));
  }finally{f.db.close()}
 });
 it('rejects stale page after original record changes and preserves missing/foreign evidence',async()=>{
  const f=fixture(200);try{
   const page=await reportPage(f.d1,'club',0,null,true);if(!page||'legacy' in page)throw Error('Missing first page');
   expect(await reportPage(f.d1,'club',200,page.version,true)).toBeNull();
   f.db.exec("UPDATE game_players SET net=NULL WHERE game_id='g-0050' AND user_id='a'");
   expect(await reportPage(f.d1,'club',50,page.version,true)).toBeNull();
   f.db.exec("INSERT INTO game_players(game_id,user_id,display_name,seat_number,buy_ins,buy_in_total) VALUES('g-0002','audited-blank','Audited blank',3,0,0)");
   expect(f.db.prepare("SELECT COUNT(*) n FROM game_financial_audit WHERE game_id='g-0002' AND user_id='audited-blank'").get().n).toBe(1);
   const fresh=await pages(f.d1);expect(fresh.details.find(g=>g.id==='g-0050')?.players.find(p=>p.user_id==='a')?.net).toBeNull();const audited=fresh.details.find(g=>g.id==='g-0002');expect(audited?.players.find(p=>p.user_id==='audited-blank')?.net).toBeNull();expect(audited?.reporting_unused_player_ids).toBeUndefined();
   const foreign=await pages(f.d1,'other');expect(foreign.details.map(g=>g.id)).toEqual(['foreign-game']);
  }finally{f.db.close()}
 });
});
