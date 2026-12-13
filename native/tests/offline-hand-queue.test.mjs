
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareNextHand,startLocalHand,addObservation,recordLocalResult,recordTournamentFinish,terminalReadback,clearLocalResult,confirmExpiredBoundary} from '../src/offline-hand.ts';
import {singleHandQueue,readHandQueue,queueTail,appendLocalHand,replaceQueueTail,removeConfirmedHand,pendingQueue} from '../src/offline-hand-queue.ts';
import {offlineCache} from '../src/offline-cache.ts';
const now=10000,hash='a'.repeat(64),rh='b'.repeat(64),g={id:'g',event_id:'r',status:'active',seats:9,players:[{user_id:'a',seat_number:1,display_name:'A',buy_ins:1},{user_id:'b',seat_number:2,display_name:'B',buy_ins:1}]};
const hid=i=>'native-hand-'+String(i).repeat(8)+'-1111-4111-8111-111111111111';
const rid=i=>'native-result-'+String(i).repeat(8)+'-1111-4111-8111-111111111111';
const move=(i,user,seat,action,chips)=>({id:'native-observed-'+String(i).repeat(8)+'-1111-4111-8111-111111111111',user,seat,street:'pre',action,chips});
function completed(){
 let r=prepareNextHand(g,'host','scope',hid(1),hash,rh,now);r=startLocalHand(r,1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 return recordLocalResult(r,rid(1),[[1,2]],now+3);
}
test('legacy journal migrates without loss, following hand inherits original lease and exact closing counts',()=>{
 const first=completed(),q=readHandQueue(JSON.stringify(first),'scope',now+4),next=appendLocalHand(q,hid(2),hash,now+5),tail=queueTail(next);
 assert.equal(next.hands.length,2);assert.equal(tail.at,now);assert.equal(tail.number,2);
 assert.deepEqual(tail.start.continuation,{hand:first.hand,result:first.result.id,opening:[[1,100],[2,100]]});
 assert.throws(()=>startLocalHand(tail,2,[[1,101],[2,99]],now+6),/previous closing/);
 const started=startLocalHand(tail,2,[[1,100],[2,100]],now+6),updated=replaceQueueTail(next,tail,started,now+6);
 assert.equal(pendingQueue(updated),true);
 assert.throws(()=>removeConfirmedHand(updated,started.hand,now+7),/order/);
 const remaining=removeConfirmedHand(updated,first.hand,now+7);
 assert.deepEqual(remaining.hands,[started]);assert.equal(pendingQueue(remaining),true);
 assert.throws(()=>readHandQueue(JSON.stringify(updated),'other',now+7));
 const broken=structuredClone(updated);broken.hands[1].start.continuation.result=rid(9);
 assert.throws(()=>readHandQueue(JSON.stringify(broken),'scope',now+7));
});
test('large hand queue capacity stays bounded and prior committed queue survives failed bank write',async()=>{
 const map=new Map(),store={get:async k=>map.get(k)??null,set:async(k,v)=>{if(k===fail)throw Error('interrupted');assert.ok(Buffer.byteLength(v)<=1600);map.set(k,v)},remove:async k=>{map.delete(k)}};
 let fail='';const cache=offlineCache(store,'queue',true,120);
 const q=singleHandQueue(completed());
 await cache.save('scope','g',now,JSON.stringify(q));
 const next=appendLocalHand(q,hid(2),hash,now+5);
 fail='queue.0.head';await assert.rejects(()=>cache.save('scope','g',now,JSON.stringify(next)));
 assert.deepEqual(readHandQueue((await cache.list('scope',now+6,true)).rows[0].raw,'scope',now+6),q);
 fail='';await cache.save('scope','g',now,JSON.stringify(next));
 assert.deepEqual(readHandQueue((await cache.list('scope',now+6,true)).rows[0].raw,'scope',now+6),next);
 const large=JSON.stringify({...q,padding:'x'.repeat(40000)});await cache.save('scope','g',now,large);
 assert.equal((await cache.list('scope',now+6,true)).rows[0].raw,large);
 await assert.rejects(()=>cache.save('scope','g',now,JSON.stringify({...q,padding:'x'.repeat(193000)})),/capacity/);
 assert.throws(()=>appendLocalHand(q,hid(3),hash,now+43200000));
});

test('offline tournament continues with explicitly ordered zero-stack eliminations and retains prior evidence',()=>{
 const tournament={...g,format:'tournament',eliminated_player_ids:[],tournament_entries_revision:rh,players:[...g.players,{user_id:'c',seat_number:3,display_name:'C',buy_ins:1}]};
 let r=prepareNextHand(tournament,'host','scope',hid(1),hash,rh,now);
 r=startLocalHand(r,1,[[1,100],[2,100],[3,100]],now+1);
 for(const a of [move(1,'c',3,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',100),move(4,'c',3,'allin',90),move(5,'b',2,'fold',0)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid(1),[[1]],now+3);
 const queue=singleHandQueue(r),e=[['c',3,'native-elimination-11111111-1111-4111-8111-111111111111']];
 assert.throws(()=>appendLocalHand(queue,hid(2),hash,now+4),/exhausted/);
 assert.throws(()=>appendLocalHand(queue,hid(2),hash,now+4,[],[],[['a',1,e[0][2]]]),/zero closing/);
 const next=appendLocalHand(queue,hid(2),hash,now+4,[],[],e),tail=queueTail(next);
 assert.deepEqual(tail.roster,[['a',1,1],['b',2,1]]);
 assert.deepEqual(tail.start.continuation.opening,[[1,220],[2,80]]);
 assert.deepEqual(tail.start.continuation.eliminations,e);
 assert.equal(tail.tournamentEntriesRevision,rh);assert.equal(next.hands[0].roster.length,3);
 const changed=structuredClone(next);changed.hands[1].start.continuation.eliminations[0][0]='a';
 assert.throws(()=>readHandQueue(JSON.stringify(changed),'scope',now+5));
 const started=startLocalHand(tail,1,[[1,220],[2,80]],now+5),updated=replaceQueueTail(next,tail,started,now+5);
 assert.deepEqual(removeConfirmedHand(updated,r.hand,now+6).hands[0].start.continuation.eliminations,e);
});

test('record the final elimination without a fictitious next hand, with exact receipt readback',()=>{
 const tournament={...g,format:'tournament',eliminated_player_ids:[],tournament_entries_revision:rh,current_hand_no:1};
 let r=prepareNextHand({...tournament,current_hand_no:0},'host','scope',hid(1),hash,rh,now);
 r=startLocalHand(r,1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid(1),[[1]],now+3);
 const e=['b',2,'native-elimination-22222222-1111-4111-8111-111111111111'];
 assert.throws(()=>recordTournamentFinish(r,[],now+4));
 assert.throws(()=>recordTournamentFinish(r,[['a',1,e[2]]],now+4));
 const done=recordTournamentFinish(r,[e],now+4),queue=singleHandQueue(done);
 assert.equal(done.terminal.survivor,'a');assert.equal(readHandQueue(JSON.stringify(queue),'scope',now+5).hands.length,1);
 assert.throws(()=>appendLocalHand(queue,hid(2),hash,now+5));
 assert.throws(()=>clearLocalResult(done,now+5));
 assert.equal(terminalReadback(done,tournament,[]),null);
 const server={...tournament,eliminated_player_ids:['b']},rows=[{id:e[2],player_name:'B',finishing_position:2}];
 assert.deepEqual(terminalReadback(done,server,rows).eliminated_player_ids,[]);
 assert.throws(()=>terminalReadback(done,server,[{...rows[0],id:'different'}]));
 assert.throws(()=>terminalReadback(done,{...server,current_hand_no:2},rows));
 assert.throws(()=>terminalReadback(done,{...server,tournament_entries_revision:hash},rows));
});

test('additional entry receipts carry physical chips forward and survive partial queue reconciliation',()=>{
 const tour={...g,format:'tournament',eliminated_player_ids:[],tournament_entries_revision:rh};
 const base=prepareNextHand(tour,'host','scope',hid(1),hash,rh,now);
 let r=startLocalHand({...base,tournamentEntryPolicy:[1,100,1,4,1,50]},1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid(1),[[1]],now+3);
 const entry=['native-entry-11111111-1111-4111-8111-111111111111','b',2,'rebuy',100,2000,1],queue=singleHandQueue(r);
 const next=appendLocalHand(queue,hid(2),hash,now+4,[],[],[],[entry]),tail=queueTail(next);
 assert.deepEqual(tail.start.continuation.opening,[[1,200],[2,100]]);
 assert.deepEqual(tail.tournamentEntryPrefix,[entry]);
 const remaining=removeConfirmedHand(next,r.hand,now+5);
 assert.equal(pendingQueue(remaining),true);
 assert.deepEqual(remaining.hands[0].start.continuation.entries,[entry]);
 assert.throws(()=>appendLocalHand(queue,hid(2),hash,now+4,[],[],[],[[...entry.slice(0,4),101,...entry.slice(5)]]));
 const changed=structuredClone(next);changed.hands[1].tournamentEntryPrefix=[];
 assert.throws(()=>readHandQueue(JSON.stringify(changed),'scope',now+5));
 const begun=startLocalHand(tail,2,[[1,200],[2,100]],now+6);
 assert.equal(begun.stack.opening[1][1],100);
});

test('expired pending entry boundary remains reviewable without renewing offline recording',()=>{
 const tour={...g,format:'tournament',eliminated_player_ids:[],tournament_entries_revision:rh};
 let r=startLocalHand({...prepareNextHand(tour,'host','scope',hid(1),hash,rh,now),tournamentEntryPolicy:[1,100,1,4,1,50]},1,[[1,100],[2,100]],now+1);
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid(1),[[1]],now+3);
 const entry=['native-entry-11111111-1111-4111-8111-111111111111','b',2,'rebuy',100,2000,1],queue=appendLocalHand(singleHandQueue(r),hid(2),hash,now+4,[],[],[],[entry]);
 const expired=now+43200001,remaining=removeConfirmedHand(queue,r.hand,expired),tail=queueTail(remaining);
 assert.ok(pendingQueue(remaining));
 assert.throws(()=>startLocalHand(tail,2,[[1,200],[2,100]],expired));
 assert.throws(()=>confirmExpiredBoundary(tail,2,[[1,201],[2,100]],expired),/previous closing/);
 assert.throws(()=>confirmExpiredBoundary(tail,2,[[1,200],[2,100]],now+10),/expired/);
 const ready=confirmExpiredBoundary(tail,2,[[1,200],[2,100]],expired);
 const saved=replaceQueueTail(remaining,tail,ready,expired,true);
 assert.equal(saved.at,now);assert.equal(queueTail(saved).at,now);
 assert.deepEqual(queueTail(saved).start.continuation.entries,[entry]);
 assert.throws(()=>readHandQueue(JSON.stringify(saved),'scope',expired));
 assert.throws(()=>addObservation(ready,move(5,'b',2,'post',10),expired));
 assert.equal(readHandQueue(JSON.stringify(saved),'scope',expired,true).hands.length,1);
});

test('explicit equal ante terms persist through offline start and hand journal recovery',()=>{
 const game={...g,hand_terms_enabled:true,hand_ante_enabled:true};
 const prepared=prepareNextHand(game,'host','scope',hid(1),hash,rh,now);
 const terms={nominal_small_blind:5,nominal_big_blind:10,nominal_ante:2};
 assert.equal(startLocalHand(prepared,1,[[1,2],[2,100]],now+1,0,terms).stack.layout.nominal_ante,2);
 assert.throws(()=>startLocalHand({...prepared,anteCapable:undefined},1,[[1,100],[2,100]],now+1,0,terms),/enabled/);
 let r=startLocalHand(prepared,1,[[1,100],[2,100]],now+1,0,terms);
 assert.throws(()=>addObservation(r,move(1,'a',1,'post',5),now+2));
 r=addObservation(r,move(1,'a',1,'ante',2),now+2);
 r=addObservation(r,move(2,'b',2,'ante',2),now+2);
 r=addObservation(r,move(3,'a',1,'post',5),now+2);
 r=addObservation(r,move(4,'b',2,'post',10),now+2);
 r=addObservation(r,move(5,'a',1,'fold',0),now+2);
 r=recordLocalResult(r,rid(1),[[2]],now+3);
 const restored=queueTail(readHandQueue(JSON.stringify(singleHandQueue(r)),'scope',now+4));
 assert.equal(restored.stack.layout.nominal_ante,2);
 assert.equal(restored.actions.filter(a=>a.action==='ante').length,2);
 const next=queueTail(appendLocalHand(singleHandQueue(restored),hid(2),hash,now+5));
 assert.deepEqual(next.start.continuation.opening,[[1,93],[2,107]]);
 assert.equal(next.anteCapable,true);
});


test('observed stage and entry receipt remain continuous when earlier hand is removed',()=>{
 const tour={...g,format:'tournament',eliminated_player_ids:[],tournament_entries_revision:rh,hand_terms_enabled:true};
 const stage={levels:[[1,10,20,0,600,0],[2,0,0,0,300,1],[3,20,40,0,600,0]],before:['running',1,1,0],after:['running',1,1,0]};
 let r=startLocalHand({...prepareNextHand(tour,'host','scope',hid(1),hash,rh,now),stage,tournamentEntryPolicy:[1,100,1,4,1,50]},1,[[1,100],[2,100]],now+1,0,{nominal_small_blind:10,nominal_big_blind:20});
 for(const a of [move(1,'a',1,'post',10),move(2,'b',2,'post',20),move(3,'a',1,'allin',90),move(4,'b',2,'allin',80)])r=addObservation(r,a,now+2);
 r=recordLocalResult(r,rid(1),[[1]],now+3);
 const entry=['native-entry-11111111-1111-4111-8111-111111111111','b',2,'rebuy',100,2000,3],nextStage={levels:stage.levels,before:stage.after,after:['paused',3,10,0]};
 const next=appendLocalHand(singleHandQueue(r),hid(2),hash,now+4,[],[],[],[entry],nextStage),tail=queueTail(next);
 assert.equal(tail.stage.after[1],3);assert.equal(tail.tournamentEntryPolicy[0],3);
 assert.deepEqual(tail.start.continuation.opening,[[1,200],[2,100]]);
 assert.throws(()=>startLocalHand(tail,2,[[1,200],[2,100]],now+5,0,{nominal_small_blind:10,nominal_big_blind:20}));
 const started=startLocalHand(tail,2,[[1,200],[2,100]],now+5,0,{nominal_small_blind:20,nominal_big_blind:40});
 const recovered=removeConfirmedHand(replaceQueueTail(next,tail,started,now+5),r.hand,now+6);
 assert.equal(queueTail(recovered).stage.after[1],3);assert.deepEqual(queueTail(recovered).tournamentEntryPrefix,[entry]);
});
