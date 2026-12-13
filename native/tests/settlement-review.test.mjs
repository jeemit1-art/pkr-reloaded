import {test} from 'node:test';
import assert from 'node:assert/strict';
import {finaliseReviewed,UnconfirmedWrite} from '../src/settlement-review.ts';
const rows=[
 {user_id:'a',display_name:'Alex',buy_ins:1,buy_in_total:101,cashout:0},
 {user_id:'b',display_name:'Bea',buy_ins:2,buy_in_total:202,cashout:303}
];
const results=rows.map(r=>({...r,net:r.cashout-r.buy_in_total}));
const transfer={from_name:'Alex',to_name:'Bea',amount:101};
const receipt={game_id:'g',settlement_id:'s',results_token:'token',settled_at:10,variance:0,results,transfers:[{...transfer,from:'a',to:'b'}]};
const game={id:'g',status:'settled',results_token:'token',players:results.map(r=>({...r,settled_at:10})).reverse(),
 transfers:[{...transfer,id:'t',game_id:'g',from_user:'a',to_user:'b',status:'owed'}]};
const check=(g=game,r=receipt)=>finaliseReviewed(rows,async()=>r,async()=>g);
test('reconciles by account across reordered records including a zero cash-out',async()=>{
 await check();
 await check({...game,transfers:[{...game.transfers[0],status:'paid'}]});
});
test('never trusts a settled flag, mismatched receipts or changed individual results',async()=>{
 for(const edit of [
  g=>g.players[0].cashout--,g=>g.players[1].cashout=null,g=>g.players[0].net++,
  g=>g.players[0].buy_ins++,g=>g.players[0].settled_at++,g=>g.players.pop(),
  g=>g.results_token='new',g=>g.status='active',g=>g.historical_import=true,
  g=>g.transfers.push(g.transfers[0]),g=>g.transfers[0].amount--,
  g=>g.transfers[0].from_user='b',g=>g.transfers[0].game_id='other',
  g=>g.transfers[0].to_name='Other',g=>g.transfers=[]
 ]){const copy=structuredClone(game);edit(copy);await assert.rejects(check(copy))}
 for(const patch of [{game_id:'other'},{variance:1},{results:[]},{transfers:[]},{results_token:'old'},{settlement_id:''},{review_id:'other'}])
  await assert.rejects(check(game,{...receipt,...patch}));
});
test('verifies tournament places and exact review',async()=>{
 const positions=results.map((r,i)=>({...r,place:2-i}));
 const close=(id,results)=>finaliseReviewed(positions,async()=>({...receipt,review_id:id,results}),async()=>game,'review');
 await close('review',positions);
 await assert.rejects(close('different',positions));
 await assert.rejects(close('review',results));
});
test('after a lost response only read back once, never resubmit or mask refusal',async()=>{
 let writes=0,reads=0;
 const submit=async()=>{writes++;throw new UnconfirmedWrite()};
 await finaliseReviewed(rows,submit,async()=>{reads++;return game});
 assert.deepEqual([writes,reads],[1,1]);
 await assert.rejects(finaliseReviewed(rows,submit,async()=>({...game,status:'active'})));
 await assert.rejects(finaliseReviewed(rows,submit,async()=>{throw Error('Offline')}),/completed games/);
 await assert.rejects(finaliseReviewed(rows,async()=>{throw Error('Forbidden')},async()=>{reads++;return game}),/Forbidden/);
 assert.deepEqual([writes,reads],[3,1]);
});
