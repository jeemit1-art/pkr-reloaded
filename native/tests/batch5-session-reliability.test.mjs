// GP01–GP12 are verification only. No shipped gameplay logic or remote calls.
// Use the actual native journal, accounting, cache and replication functions.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {prepareNextHand,startLocalHand,addObservation,recordLocalResult} from '../src/offline-hand.ts';
import {localAccounting,resultAccounting} from '../src/offline-hand-accounting.ts';
import {singleHandQueue,queueTail,readHandQueue,replaceQueueTail,appendLocalHand,removeConfirmedHand} from '../src/offline-hand-queue.ts';
import {shardedHandCache} from '../src/sharded-hand-cache.ts';
import {standbyQueue} from '../src/peer-hand-transfer.ts';
import {beginLivePrimary,advanceLivePrimary,primaryReady,liveFrame,readLiveCheckpoint,acknowledgeLivePrimary,emergencyPromote} from '../src/peer-live-replication.ts';
import {makeDraft,draftState,offlineSyncBody,localCashProjection} from '../src/cash-drafts.ts';
import {prepareClock,projectClock,readClock,changeLocalClock,clockReconcileBody,sameClockBaseline} from '../src/offline-clock.ts';

const hash='a'.repeat(64),rosterHash='b'.repeat(64);
// 23:00 Brisbane on 31 December; all times below are simulated.
const at=Date.UTC(2026,11,31,13);
const id=(kind,n)=>'native-'+kind+'-'+n.toString(16).padStart(8,'0')+'-1111-4111-8111-111111111111';
const players=[{game_id:'g',user_id:'a',seat_number:1,display_name:'A',buy_ins:1,buy_in_total:1001,cashout:null,net:null,revision:2},{game_id:'g',user_id:'b',seat_number:2,display_name:'B',buy_ins:1,buy_in_total:1001,cashout:null,net:null,revision:2}];
const game={id:'g',event_id:'r',status:'active',format:'cash',seats:9,players};
const initial=(scope,n=1,g=game,now=at)=>singleHandQueue(prepareNextHand(g,'host',scope,id('hand',n),hash,rosterHash,now));
const action=(n,seat,kind,chips)=>({id:id('observed',n),user:seat===1?'a':'b',seat,street:'pre',action:kind,chips});
const money=(r)=>resultAccounting(r,r.result.choices).audit;
const sha=v=>createHash('sha256').update(v).digest('hex');

function storage(prefix){
 const values=new Map();let drop=false;
 const store={get:async k=>values.get(k)??null,set:async(k,v)=>{assert(Buffer.byteLength(v)<=1600);if(!(drop&&k===prefix+'.v3.0.head'))values.set(k,v)},remove:async k=>{values.delete(k)}};
 const cache=()=>shardedHandCache(store,prefix);
 return {
  interrupt(v){drop=v},
  save:async(q,before)=>cache().save(q.session,q.id,q.at,JSON.stringify(q),before?JSON.stringify(before):undefined),
  read:async(scope,now)=>{const result=await cache().list(scope,now,true);assert.equal(result.damaged,0,'No damaged journal records');assert.equal(result.rows.length,1);return readHandQueue(result.rows[0].raw,scope,now,true)},
  values
 };
}
function complete(q,n,now){
 const t=queueTail(q);
 let r=startLocalHand(t,t.start.dealer_hint??1,[[1,100],[2,100]],now);
 const sb=r.stack.layout.sb_seat,bb=r.stack.layout.bb_seat;
 for(const a of [action(n*10+1,sb,'post',10),action(n*10+2,bb,'post',20),action(n*10+3,sb,'allin',90),action(n*10+4,bb,'allin',80)])r=addObservation(r,a,now+1);
 assert.equal(localAccounting(r).pots.grossChips,200);
 r=recordLocalResult(r,id('result',n),[[1,2]],now+2);
 const audit=money(r);
 assert.equal(audit.closing_total,200);assert.equal(audit.unsettled_pot_chips,0);
 assert.deepEqual(audit.stacks.map(x=>[x.seat_number,x.closing_chips]).sort((a,b)=>a[0]-b[0]),[[1,100],[2,100]]);
 return replaceQueueTail(q,t,r,now+2);
}

for(const format of ['cash','tournament'])test('GP01/03/12 '+format+': 36 recorded hands, three simulated hours across Brisbane midnight, exact restart and chip conservation',async()=>{
 const g=format==='cash'?game:{...game,format,tournament_entries_revision:rosterHash,eliminated_player_ids:[]};
 const mem=storage('long-'+format),started=performance.now(),heapBefore=process.memoryUsage().heapUsed;
 let q=initial('scope-'+format,1,g);await mem.save(q);
 for(let n=1;n<=36;n++){
  const now=at+n*300000,previous=q;
  if(n>1)q=appendLocalHand(q,id('hand',n),hash,now);
  q=complete(q,n,now+10);
  await mem.save(q,previous);
  // Each read instantiates a fresh cache, as after a process restart.
  if(n%6===0){
   const restored=await mem.read(q.session,now+20);assert.deepEqual(restored,q);q=restored;
   assert.equal(q.at,at);assert.equal(q.hands.length,n);
   for(const h of q.hands)assert.equal(money(h).closing_total,200);
  }
 }
 assert.equal(new Set(q.hands.flatMap(h=>h.actions.map(a=>a.id))).size,144);
 assert.equal(new Set(q.hands.map(h=>h.result.id)).size,36);
 assert(q.hands.every(h=>h.actions.length===4));
 // A duplicate durable action ID must not be accepted across two hands.
 const duplicate=structuredClone(q);duplicate.hands[1].actions[0].id=duplicate.hands[0].actions[0].id;
 assert.throws(()=>readHandQueue(JSON.stringify(duplicate),q.session,at+10801000,true));
 assert.throws(()=>removeConfirmedHand(q,q.hands[1].hand,at+10801000),/order/);
 const original=q;
 for(let i=0;i<36;i++)q=removeConfirmedHand(q,original.hands[i].hand,at+10801000);
 assert.equal(q,null); // exercise ordering only, not claim a server acknowledgement.
 console.log('BATCH5_SESSION_RELIABILITY '+JSON.stringify({format,simulatedHours:3,hands:36,uniqueActions:144,openingChips:200,closingChips:200,elapsedMs:Math.round(performance.now()-started),heapBeforeBytes:heapBefore,heapAfterBytes:process.memoryUsage().heapUsed,fixtureOnly:true}));
});

test('GP02/03/04/06/07/08: three durable device journals, interrupted checkpoint write, lost acknowledgement, mid-hand recovery and explicit authority boundary',async()=>{
 const pair={pair:'a'.repeat(32),secret:'b'.repeat(64)},observerPair={pair:'c'.repeat(32),secret:'d'.repeat(64)},ip1='192.168.1.10',ip2='192.168.1.11',ip3='192.168.1.12';
 const sourceStore=storage('source'),backupStore=storage('backup'),observerStore=storage('observer');
 let primary=beginLivePrimary(initial('primary'),pair,ip1,ip2,at,[{...observerPair,target:ip3}]);
 let backup=standbyQueue(initial('backup',2),pair,at),observer=standbyQueue(initial('observer',3),observerPair,at);
 await Promise.all([sourceStore.save(primary),backupStore.save(backup),observerStore.save(observer)]);
 function ack(q,raw,now,pairId){
  const packet=JSON.parse(raw);return acknowledgeLivePrimary(q,JSON.stringify({v:2,kind:'ack',pair:packet.pair,sequence:packet.sequence,hash:sha(raw)}),sha(raw),now,pairId);
 }
 async function replicate(q,b,o,now){
  const main=liveFrame(q,now),view=liveFrame(q,now,observerPair.pair);
  const nextBackup=readLiveCheckpoint(b,main,ip2,now).next,nextObserver=readLiveCheckpoint(o,view,ip3,now).next;
  await backupStore.save(nextBackup,b);await observerStore.save(nextObserver,o);
  const a=ack(q,main,now);
  assert.equal(primaryReady(a),false,'Observer acknowledgement is independent');
  const complete=ack(a,view,now,observerPair.pair);assert(primaryReady(complete));
  await sourceStore.save(complete,q);
  return [complete,nextBackup,nextObserver];
 }
 [primary,backup,observer]=await replicate(primary,backup,observer,at+1);
 // Start a hand and record only its first action; do not invent missing input.
 let t=queueTail(primary),r=startLocalHand(t,1,[[1,100],[2,100]],at+2);
 const sb=r.stack.layout.sb_seat,bb=r.stack.layout.bb_seat;
 r=addObservation(r,action(1,sb,'post',10),at+3);
 const pending=advanceLivePrimary(primary,replaceQueueTail(primary,t,r,at+3),at+3);
 await sourceStore.save(pending,primary);primary=pending;
 const checkpoint=liveFrame(primary,at+3),next=readLiveCheckpoint(backup,checkpoint,ip2,at+3).next;
 backupStore.interrupt(true);await assert.rejects(backupStore.save(next,backup),/commit not confirmed/);
 backup=await backupStore.read('backup',at+4);
 assert.equal(queueTail(backup).actions.length,0);
 assert.equal(queueTail(await sourceStore.read('primary',at+4)).actions.length,1);
 assert.equal(primaryReady(primary),false);assert.throws(()=>advanceLivePrimary(primary,primary,at+4),/acknowledged/);
 backupStore.interrupt(false);await backupStore.save(next,backup);
 backup=await backupStore.read('backup',at+5);
 assert.equal(queueTail(backup).actions.length,1);
 // Simulate acknowledgement lost after durable write: replay identical frame.
 const retry=liveFrame(await sourceStore.read('primary',at+5),at+5);
 assert.equal(retry,checkpoint);assert.deepEqual(readLiveCheckpoint(backup,retry,ip2,at+5).next,backup);
 const displayFrame=liveFrame(primary,at+5,observerPair.pair),display=readLiveCheckpoint(observer,displayFrame,ip3,at+5).next;
 await observerStore.save(display,observer);observer=await observerStore.read('observer',at+6);
 let confirmed=ack(primary,retry,at+6);assert.equal(primaryReady(confirmed),false);
 confirmed=ack(confirmed,displayFrame,at+6,observerPair.pair);assert(primaryReady(confirmed));
 await sourceStore.save(confirmed,primary);primary=await sourceStore.read('primary',at+6);
 for(const q of [primary,backup,observer]){
  const hand=queueTail(q);assert.equal(hand.actions.length,1);assert.deepEqual(hand.actions,queueTail(primary).actions);
  assert.deepEqual(hand.stack,queueTail(primary).stack);assert.deepEqual(hand.board,queueTail(primary).board);
  assert.equal(localAccounting(hand).pots.grossChips,10);
 }
 // Second locally durable action is NOT transmitted: the backup must expose
 // the gap rather than recover it as if it had reached another device.
 t=queueTail(primary);r=addObservation(t,action(2,bb,'post',20),at+7);
 const unsent=advanceLivePrimary(primary,replaceQueueTail(primary,t,r,at+7),at+7);
 await sourceStore.save(unsent,primary);
 const oldPrimary=await sourceStore.read('primary',at+8);
 assert.equal(queueTail(oldPrimary).actions.length,2);assert.equal(primaryReady(oldPrimary),false);
 backup=await backupStore.read('backup',at+8);
 assert.equal(queueTail(backup).actions.length,1);
 assert.throws(()=>emergencyPromote(backup,false,at+8));assert.throws(()=>emergencyPromote(observer,true,at+8));
 // The boolean models an operator confirmation, NOT actual physical fencing.
 const replacement=emergencyPromote(backup,true,at+8);await backupStore.save(replacement,backup);
 assert.equal(queueTail(await backupStore.read('backup',at+9)).actions.length,1);
 assert.equal(queueTail(replacement).peer,undefined);assert.equal(queueTail(oldPrimary).actions.length,2);
 assert.throws(()=>readLiveCheckpoint(replacement,liveFrame(oldPrimary,at+9),ip2,at+9));
 assert.throws(()=>readLiveCheckpoint(oldPrimary,retry,ip1,at+9));
 console.log('BATCH5_DEVICE_RECOVERY '+JSON.stringify({fixtureOnly:true,devices:3,lastSharedActions:1,sourceOnlyPendingActions:1,observerPromotable:false,physicalSourceDisabled:false}));
});

test('GP09/12: separate tournament clock survives pause, break and simulated background time without altering cash records',()=>{
 const now=at,g={...game,format:'tournament'},t={state:{game_id:g.id,status:'running',current_level:1,level_started_at:Math.floor(now/1000)-20,paused_elapsed:0},levels:[{level_num:1,small_blind:25,big_blind:50,ante:0,duration_secs:60,is_break:0},{level_num:2,small_blind:0,big_blind:0,ante:0,duration_secs:60,is_break:1},{level_num:3,small_blind:50,big_blind:100,ante:0,duration_secs:120,is_break:0}],rebuys:[],eliminations:[]};
 const original=JSON.stringify(game),clock=prepareClock(g,t,'host','clock-scope',now);
 const paused=changeLocalClock(clock,'pause',now+45000);
 const restored=readClock(JSON.stringify(paused),'clock-scope',now+90000);
 assert.deepEqual(clockReconcileBody(restored,now+90000).desired,[2,5]);
 const resumed=changeLocalClock(restored,'resume',now+90000);
 assert.equal(projectClock(resumed,now+150000).level,3);
 assert.equal(projectClock(resumed,now+400000).finished,true);
 const draft=makeDraft('host',game,game.players[0],[2,2003,null]);
 assert.equal(localCashProjection(game,[draft]).recordedIn,3004);
 assert.equal(JSON.stringify(game),original);assert.equal(sameClockBaseline(clock,g,t),true);
 assert.equal(sameClockBaseline(clock,g,{...t,state:{...t.state,current_level:2}}),false);
 assert.throws(()=>readClock(JSON.stringify(restored),'another-account',now+90000));
});

test('GP06/10/11: independent cash totals preserve exact cents and refuse stale or competing absolute changes',()=>{
 const a=makeDraft('host',game,game.players[0],[2,2003,1501]),b=makeDraft('host',game,game.players[1],[1,1001,1503]);
 const projected=localCashProjection(game,[a,b]);
 assert.deepEqual(projected,{recordedIn:3004,recordedOut:3004,missingOut:0,pending:2,conflicts:0,difference:0});
 const expected=offlineSyncBody(a,game);assert.deepEqual(expected,{seat_number:1,expected_revision:2,before:[1,1001,null],after:[2,2003,1501]});
 const different=makeDraft('host',game,game.players[0],[2,2004,1501]);
 // Both reconnect orders: exact saved matching amounts may be reviewed but
 // never blindly replayed. A different amount at the same seat conflicts.
 for(const [first,second] of [[a,different],[different,a]]){
  const p=game.players[0],saved={...game,players:[{...p,buy_ins:first.after[0],buy_in_total:first.after[1],cashout:first.after[2],revision:3},game.players[1]]};
  assert.equal(draftState(first,saved),'matched');assert.throws(()=>offlineSyncBody(first,saved));assert.throws(()=>offlineSyncBody(second,saved));
  assert.notEqual(draftState(second,saved),'ready');
  assert.equal(localCashProjection(saved,[second]).conflicts,1);
 }
 assert.throws(()=>localCashProjection(game,[a,different]));
 assert.throws(()=>offlineSyncBody(a,{...game,status:'settled'}));
});
