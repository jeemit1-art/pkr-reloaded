
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {deriveHandPositions,suggestNextDealer} from '../src/poker/hand-start-layout.ts';
import {prepareNextHand} from '../src/offline-hand.ts';
const p=seat_number=>({user_id:'u'+seat_number,display_name:'P'+seat_number,seat_number});
test('first dealer is chosen physically; subsequent dealers skip vacant seats in physical order',()=>{
 assert.equal(suggestNextDealer(9,[1,2,6,7],0),null);
 assert.equal(suggestNextDealer(9,[1,2,6,7],1),7);
 assert.equal(suggestNextDealer(9,[1,2,6],7),6);
 assert.equal(suggestNextDealer(9,[1,2,6],6),2);
 assert.equal(suggestNextDealer(9,[1,1],6),null);
 assert.deepEqual(deriveHandPositions(9,[1,2,6,7].map(p),1),{dealer_seat:1,sb_seat:7,bb_seat:6,straddle:false});
 assert.deepEqual(deriveHandPositions(9,[1,6].map(p),1),{dealer_seat:1,sb_seat:1,bb_seat:6,straddle:false});
 assert.throws(()=>deriveHandPositions(9,[1,6].map(p),1,true));
 const g={id:'g',event_id:'r',status:'active',seats:9,current_hand_no:1,current_dealer_seat:7,players:[1,2,6].map(seat=>({...p(seat),buy_ins:1}))};
 const prepared=prepareNextHand(g,'host','scope','native-hand-11111111-1111-4111-8111-111111111111','a'.repeat(64),'b'.repeat(64),10000);
 assert.equal(prepared.start.dealer_hint,6);assert.equal(prepared.number,2);
});
test('browser and native dealer suggestion agree for sparse tables and departed dealers',()=>{
 const source=readFileSync(new URL('../../frontend/public/hand-tracker.js',import.meta.url),'utf8');
 const from=source.indexOf('function buildClockwiseOrder('),to=source.indexOf('window.htPickDealer =',from);
 assert.ok(from>=0&&to>from);
 const context={};runInNewContext(source.slice(from,to),context);
 for(let capacity=2;capacity<=15;capacity++){
  const occupied=Array.from({length:capacity},(_,i)=>i+1).filter((_,i)=>i===0||i===capacity-1||i%3===0);
  for(let prior=0;prior<=capacity;prior++)assert.equal(context.suggestRecordedDealer(capacity,occupied,prior),suggestNextDealer(capacity,occupied,prior));
 }
});
