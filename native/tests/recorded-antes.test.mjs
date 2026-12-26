
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateBettingAction} from '../src/poker/poker-betting-rules.ts';
import {calculateHandPots} from '../src/poker/poker-pot-accounting.ts';
import {auditHandStacks} from '../src/poker/poker-stack-audit.ts';
import {reviewRecordedCompletion} from '../src/poker/recorded-hand-completion.ts';
const roster=[{display_name:'A',seat_number:1,opening_chips:15},{display_name:'B',seat_number:3,opening_chips:100},{display_name:'C',seat_number:2,opening_chips:100}];
const hand={dealer_seat:1,sb_seat:3,bb_seat:2,nominal_small_blind:5,nominal_big_blind:10,nominal_ante:5};
const a=(display_name,action,chips=0,street='pre')=>({display_name,action,chips,street});
const antes=roster.map(p=>a(p.display_name,'ante',5)),posts=[a('B','post',5),a('C','post',10)];
const check=(actions,proposed,players=roster,h=hand)=>validateBettingAction({seats:3,players,hand:h,actions,proposed});
test('equal observed antes are dead contributions and required before blinds',()=>{
 assert.equal(check([],antes[0]).ok,true);
 assert.equal(check([antes[0]],antes[0]).ok,false);
 assert.equal(check([antes[0]],posts[0]).ok,false);
 assert.equal(check(antes,a('B','ante',5)).ok,false);
 assert.equal(check(antes,posts[0]).ok,true);
 assert.equal(check([...antes,posts[0]],posts[1]).ok,true);
 assert.equal(check([...antes,...posts],a('A','call',10)).ok,true);
 assert.equal(check([...antes,...posts],a('A','call',5)).ok,false);
 assert.equal(check([...antes,...posts],a('A','allin',10)).ok,true);
 assert.equal(check([],antes[0],roster.map(p=>({...p,opening_chips:5}))).ok,true);
 assert.equal(reviewRecordedCompletion(3,hand,roster,antes).ready,false);
});
test('main and side pots conserve all ante chips; uncalled live chips alone are returned',()=>{
 const moves=[...antes,...posts,a('A','allin',10),a('B','call',20),a('C','call',30)];
 const pots=calculateHandPots(moves,roster);
 assert.deepEqual(pots.pots.map(p=>[p.chips,p.eligible]),[[45,['A','B','C']],[30,['B','C']]]);
 assert.deepEqual(pots.uncalledReturns,[{display_name:'C',chips:15}]);
 assert.equal(pots.grossChips,90);
 const audit=auditHandStacks(roster,moves,null,1,3);
 assert.equal(audit.opening_total,215);assert.equal(audit.recorded_pot_chips,90);
 assert.equal(audit.closing_total,125);
 assert.equal(calculateHandPots(antes.slice(0,1),roster).contestableChips,5);
 assert.equal(calculateHandPots(antes.slice(0,1),roster).uncalledReturns.length,0);
 assert.throws(()=>calculateHandPots([...antes.slice(0,1),...posts],roster));
});

test('BB-first ante reserves the live blind and supports a short ante without affecting calls',()=>{
 const h={...hand,nominal_ante:10,nominal_ante_mode:'big_blind_first'},players=roster.map(p=>({...p,opening_chips:p.display_name==='C'?14:100}));
 const ante=a('C','bbante',4);
 assert.equal(check([],ante,players,h).ok,true);
 assert.equal(check([],a('C','bbante',10),players,h).ok,false);
 assert.equal(check([],a('A','bbante',4),players,h).ok,false);
 assert.equal(check([ante],a('B','post',5),players,h).ok,true);
 assert.equal(check([ante,a('B','post',5)],a('C','post',10),players,h).ok,true);
 const moves=[ante,a('B','post',5),a('C','post',10),a('A','call',10),a('B','call',5)];
 assert.equal(check(moves,a('C','check'),players,h).ok,false);
 assert.equal(check(moves,a('B','check',0,'flop'),players,h).ok,true);
 const pots=calculateHandPots(moves,players);
 assert.equal(pots.grossChips,34);assert.equal(pots.pots[0].chips,34);assert.equal(pots.uncalledReturns.length,0);
 const shorter=players.map(p=>({...p,opening_chips:p.display_name==='C'?7:100}));
 assert.equal(check([],a('C','post',7),shorter,h).ok,true);
 assert.equal(check([],a('C','bbante',1),shorter,h).ok,false);
});


test('individual ante-only stack: partial ante tiers, no voluntary action or invented blind',()=>{
 const players=roster.map(p=>({...p,opening_chips:p.display_name==='A'?3:100}));
 const actual=[a('A','ante',3),a('B','ante',5),a('C','ante',5)];
 assert.deepEqual(check([],a('A','ante',2),players).ok,false);
 assert.deepEqual(check([],actual[0],players).ok,true);
 assert.deepEqual(check(actual,posts[0],players).ok,true);
 const start=[...actual,...posts];
 assert.deepEqual(check(start,a('A','check'),players).ok,false);
 assert.deepEqual(check(start,a('B','call',5),players).ok,true);
 const moves=[...start,a('B','call',5),a('C','check')];
 const pots=calculateHandPots(moves,players);
 assert.deepEqual(pots.pots.map(p=>[p.chips,p.eligible]),[[9,['A','B','C']],[24,['B','C']]]);
 assert.deepEqual(pots.uncalledReturns,[]);
 assert.deepEqual(pots.grossChips,33);
 assert.deepEqual(reviewRecordedCompletion(3,hand,players,moves).ready,false);
});
test('ante-only big blind: no zero-chip post, verified nominal amount remains due',()=>{
 const players=roster.map(p=>({...p,opening_chips:p.display_name==='C'?5:100}));
 const start=[...antes,posts[0]];
 assert.deepEqual(check(start,a('C','post',0),players).ok,false);
 assert.deepEqual(check(start,a('A','call',5),players).ok,false);
 assert.deepEqual(check(start,a('A','call',10),players).ok,true);
 const moves=[...start,a('A','call',10),a('B','call',5)];
 assert.deepEqual(calculateHandPots(moves,players).pots.map(p=>[p.chips,p.eligible]),[[15,['A','B','C']],[20,['A','B']]]);
});
test('all opening stacks exhausted by exact individual antes can be reviewed without blind posts',()=>{
 const players=roster.map(p=>({...p,opening_chips:5}));
 assert.deepEqual(reviewRecordedCompletion(3,hand,players,antes.slice(0,2)).ready,false);
 assert.deepEqual(reviewRecordedCompletion(3,hand,players,antes).ready,true);
 assert.deepEqual(calculateHandPots(antes,players).pots.map(p=>[p.chips,p.eligible]),[[15,['A','B','C']]]);
});
