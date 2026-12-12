import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewedCashClose,parseBoard,allocatePots} from '../src/game-tools-logic.ts';
const p=(id,seat,cashout)=>({game_id:'g',user_id:id,display_name:id,seat_number:seat,buy_ins:1,buy_in_total:5000,cashout,net:null});
const game=(players=[p('A',1,6000),p('B',2,4000)])=>({id:'g',event_id:'room',format:'cash',status:'active',seats:9,players});
test('cash close preserves exactly reviewed cents; rejects missing, unbalanced or duplicate rows',()=>{
 assert.equal(reviewedCashClose(game()).length,2);
 assert.throws(()=>reviewedCashClose(game([p('A',1,null),p('B',2,4000)])));
 assert.throws(()=>reviewedCashClose(game([p('A',1,6000),p('B',2,4001)])));
 assert.throws(()=>reviewedCashClose(game([p('A',1,6000),p('B',1,4000)])));
 assert.throws(()=>reviewedCashClose({...game(),format:'tournament'}));
});
test('recorded board rejects duplicate and invalid cards',()=>{
 assert.deepEqual(parseBoard('A♠ K♥ T♦'),['A♠','K♥','T♦']);
 assert.throws(()=>parseBoard('A♠ A♠'));
 assert.throws(()=>parseBoard('AK'));
});
test('side-pot allocation preserves exact chips and restricts winners',()=>{
 const review={game_id:'g',hand_id:'h',pot_chips:9,last_action_id:'a',dealer_seat:1,seats:9,roster:[{display_name:'A',seat_number:2},{display_name:'B',seat_number:3}],pots:[{chips:5,eligible:['A','B'],label:'Main'},{chips:4,eligible:['B'],label:'Side 1'}],uncalledReturns:[]};
 const rows=allocatePots(review,{0:['A','B'],1:['B']});
 assert.equal(rows[0].split_winners.reduce((a,b)=>a+b.chips,0),5);
 assert.equal(rows[1].winnerName,'B');
 assert.throws(()=>allocatePots(review,{0:['A','B'],1:['A']}));
 assert.throws(()=>allocatePots(review,{0:['A']}));
});
