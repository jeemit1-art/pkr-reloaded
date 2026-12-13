
import {test,expect} from 'vitest';
import {validateBettingAction} from './poker-betting-rules';
import {calculateHandPots} from './poker-pot-accounting';
import {auditHandStacks} from './poker-stack-audit';
import {reviewRecordedCompletion} from './recorded-hand-completion';
const roster=[{display_name:'A',seat_number:1,opening_chips:15},{display_name:'B',seat_number:3,opening_chips:100},{display_name:'C',seat_number:2,opening_chips:100}];
const hand={dealer_seat:1,sb_seat:3,bb_seat:2,nominal_small_blind:5,nominal_big_blind:10,nominal_ante:5};
const a=(display_name:string,action:string,chips=0,street='pre')=>({display_name,action,chips,street});
const antes=roster.map(p=>a(p.display_name,'ante',5)),posts=[a('B','post',5),a('C','post',10)];
const check=(actions:ReturnType<typeof a>[],proposed:ReturnType<typeof a>,players=roster,h=hand)=>validateBettingAction({seats:3,players,hand:h,actions,proposed});
test('equal observed antes are dead contributions and required before blinds',()=>{
 expect(check([],antes[0]).ok).toBe(true);
 expect(check([antes[0]],antes[0]).ok).toBe(false);
 expect(check([antes[0]],posts[0]).ok).toBe(false);
 expect(check(antes,a('B','ante',5)).ok).toBe(false);
 expect(check(antes,posts[0]).ok).toBe(true);
 expect(check([...antes,posts[0]],posts[1]).ok).toBe(true);
 expect(check([...antes,...posts],a('A','call',10)).ok).toBe(true);
 expect(check([...antes,...posts],a('A','call',5)).ok).toBe(false);
 expect(check([...antes,...posts],a('A','allin',10)).ok).toBe(true);
 expect(check([],antes[0],roster.map(p=>({...p,opening_chips:5}))).ok).toBe(true);
 expect(reviewRecordedCompletion(3,hand,roster,antes).ready).toBe(false);
});
test('main and side pots conserve all ante chips; uncalled live chips alone are returned',()=>{
 const moves=[...antes,...posts,a('A','allin',10),a('B','call',20),a('C','call',30)];
 const pots=calculateHandPots(moves,roster);
 expect(pots.pots.map(p=>[p.chips,p.eligible])).toEqual([[45,['A','B','C']],[30,['B','C']]]);
 expect(pots.uncalledReturns).toEqual([{display_name:'C',chips:15}]);
 expect(pots.grossChips).toBe(90);
 const audit=auditHandStacks(roster,moves,null,1,3);
 expect(audit.opening_total).toBe(215);expect(audit.recorded_pot_chips).toBe(90);
 expect(audit.closing_total).toBe(125);
 expect(calculateHandPots(antes.slice(0,1),roster).contestableChips).toBe(5);
 expect(calculateHandPots(antes.slice(0,1),roster).uncalledReturns.length).toBe(0);
 expect(()=>calculateHandPots([...antes.slice(0,1),...posts],roster)).toThrow();
});

test('BB-first ante reserves the live blind and supports a short ante without affecting calls',()=>{
 const h={...hand,nominal_ante:10,nominal_ante_mode:'big_blind_first' as const},players=roster.map(p=>({...p,opening_chips:p.display_name==='C'?14:100}));
 const ante=a('C','bbante',4);
 expect(check([],ante,players,h).ok).toBe(true);
 expect(check([],a('C','bbante',10),players,h).ok).toBe(false);
 expect(check([],a('A','bbante',4),players,h).ok).toBe(false);
 expect(check([ante],a('B','post',5),players,h).ok).toBe(true);
 expect(check([ante,a('B','post',5)],a('C','post',10),players,h).ok).toBe(true);
 const moves=[ante,a('B','post',5),a('C','post',10),a('A','call',10),a('B','call',5)];
 expect(check(moves,a('C','check'),players,h).ok).toBe(false);
 expect(check(moves,a('B','check',0,'flop'),players,h).ok).toBe(true);
 const pots=calculateHandPots(moves,players);
 expect(pots.grossChips).toBe(34);expect(pots.pots[0].chips).toBe(34);expect(pots.uncalledReturns.length).toBe(0);
 const shorter=players.map(p=>({...p,opening_chips:p.display_name==='C'?7:100}));
 expect(check([],a('C','post',7),shorter,h).ok).toBe(true);
 expect(check([],a('C','bbante',1),shorter,h).ok).toBe(false);
});


test('individual ante-only stack: partial ante tiers, no voluntary action or invented blind',()=>{
 const players=roster.map(p=>({...p,opening_chips:p.display_name==='A'?3:100}));
 const actual=[a('A','ante',3),a('B','ante',5),a('C','ante',5)];
 expect(check([],a('A','ante',2),players).ok).toEqual(false);
 expect(check([],actual[0],players).ok).toEqual(true);
 expect(check(actual,posts[0],players).ok).toEqual(true);
 const start=[...actual,...posts];
 expect(check(start,a('A','check'),players).ok).toEqual(false);
 expect(check(start,a('B','call',5),players).ok).toEqual(true);
 const moves=[...start,a('B','call',5),a('C','check')];
 const pots=calculateHandPots(moves,players);
 expect(pots.pots.map(p=>[p.chips,p.eligible])).toEqual([[9,['A','B','C']],[24,['B','C']]]);
 expect(pots.uncalledReturns).toEqual([]);
 expect(pots.grossChips).toEqual(33);
 expect(reviewRecordedCompletion(3,hand,players,moves).ready).toEqual(false);
});
test('ante-only big blind: no zero-chip post, verified nominal amount remains due',()=>{
 const players=roster.map(p=>({...p,opening_chips:p.display_name==='C'?5:100}));
 const start=[...antes,posts[0]];
 expect(check(start,a('C','post',0),players).ok).toEqual(false);
 expect(check(start,a('A','call',5),players).ok).toEqual(false);
 expect(check(start,a('A','call',10),players).ok).toEqual(true);
 const moves=[...start,a('A','call',10),a('B','call',5)];
 expect(calculateHandPots(moves,players).pots.map(p=>[p.chips,p.eligible])).toEqual([[15,['A','B','C']],[20,['A','B']]]);
});
test('all opening stacks exhausted by exact individual antes can be reviewed without blind posts',()=>{
 const players=roster.map(p=>({...p,opening_chips:5}));
 expect(reviewRecordedCompletion(3,hand,players,antes.slice(0,2)).ready).toEqual(false);
 expect(reviewRecordedCompletion(3,hand,players,antes).ready).toEqual(true);
 expect(calculateHandPots(antes,players).pots.map(p=>[p.chips,p.eligible])).toEqual([[15,['A','B','C']]]);
});
