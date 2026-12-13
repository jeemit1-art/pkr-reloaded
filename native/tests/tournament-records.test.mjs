import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSetup,setupForm,verifyTournamentReview} from '../src/tournament-records.ts';
const form={chips:'1000',fee:'10.01',rebuy:true,rebuyLevels:'1',addon:false,addonChips:'0',levels:'25,50,0,900\nbreak,600',payouts:'60,40'};
test('configuration form preserves exact saved values and rejects invalid stages and allocations',()=>{
 const c=parseSetup(form,9);assert.equal(c.buy_in_amount,1001);assert.equal(c.levels[1].is_break,true);assert.deepEqual(parseSetup(setupForm(c),9),c);
 assert.throws(()=>parseSetup({...form,payouts:'60,39.99'},9));assert.throws(()=>parseSetup({...form,levels:'50,25,0,900'},9));assert.throws(()=>parseSetup({...form,fee:'1.001'},9));assert.throws(()=>parseSetup({...form,rebuyLevels:'3'},9));
});
test('native final review is bound to saved game, identities and balanced cents',()=>{
 const config=parseSetup(form,9),players=[{user_id:'a',display_name:'A',seat_number:1,buy_ins:1,buy_in_total:1001,cashout:null},{user_id:'b',display_name:'B',seat_number:2,buy_ins:1,buy_in_total:1001,cashout:null}];
 const review={game_id:'g',event_id:'r',game_status:'active',state_status:'paused',seats:9,review_id:'a'.repeat(64),config,players,setup_allowed:false,entry_allowed:false,close:{positions:[{...players[0],place:1,cashout:1201,net:200},{...players[1],place:2,cashout:801,net:-200}],total_buyins:2002,total_cashouts:2002,variance:0}};
 assert.throws(()=>verifyTournamentReview({...review,state_status:"running"},"r","g"));
 assert.throws(()=>verifyTournamentReview({...review,players:[players[0],{...players[1],seat_number:1}]},"r","g"));
 assert.throws(()=>verifyTournamentReview({...review,players:[players[0],{...players[1],buy_in_total:2}]},"r","g"));
 assert.equal(verifyTournamentReview(review,'r','g'),review);
 assert.throws(()=>verifyTournamentReview(review,'wrong','g'));
 assert.throws(()=>verifyTournamentReview({...review,close:{...review.close,total_cashouts:2001}},'r','g'));
 assert.throws(()=>verifyTournamentReview({...review,close:{...review.close,positions:[review.close.positions[0],{...review.close.positions[1],user_id:'other'}]}},'r','g'));
});

import {editStages,stageSummary} from '../src/tournament-records.ts';
test('insert breaks and rounds and keep the saved order up to 100 stages',()=>{
 let levels=editStages(form.levels,1,'round');
 assert.deepEqual(stageSummary(levels),{rounds:2,breaks:1,total:2400});
 assert.equal(editStages(levels,2,'remove'),form.levels);
 assert.equal(editStages(form.levels,0,'remove'),form.levels);
 for(let i=3;i<100;i++)levels=editStages(levels,i-1,'round');
 assert.equal(editStages(levels,0,'break'),levels);
 assert.equal(parseSetup({...form,levels},9).levels[99].level_num,100);
 assert.equal(stageSummary('25,50,0,').total,null);
});
