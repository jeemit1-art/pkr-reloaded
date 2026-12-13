import {reviewedOfflineTournamentFinish,verifyTournamentFinish,offlineTournamentFinishGuardSQL,tournamentFinishGuardBindings} from './offline-hand-lifecycle';
import {offlineTournamentEliminationSQL,offlineTournamentEliminationBindings} from './offline-hand-lifecycle';
import {tournamentContinuation} from './tournament-hand-transition';

import {describe,it,expect} from 'vitest';
import {reviewedOfflineStart,offlineStartSQL,offlineStartBindings,reviewedOfflineResult,calculateOfflineResult,offlineResultSQL,offlineResultBindings,verifyPriorOpening,offlinePriorGuardSQL,offlinePriorBindings,offlineCashBoundarySQL,offlineCashBoundaryBindings,offlineRebuySQL,offlineRebuyBindings,offlineSeatVacateSQL,offlineSeatRestoreSQL,offlineSeatMovementBindings,type PriorHand} from './offline-hand-lifecycle';
const roster=[['a',1,1,'A'],['b',2,1,'B']];
const start={client_hand_id:'native-hand-11111111-1111-4111-8111-111111111111',expected_hand_no:0,expected_capacity:9,expected_roster:roster,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,opening_stacks:[['a',1,100],['b',2,100]]};
const history=[{id:'p1',user_id:'a',display_name:'A',street:'pre',action:'post',chips:10},{id:'p2',user_id:'b',display_name:'B',street:'pre',action:'post',chips:20},{id:'x',user_id:'a',display_name:'A',street:'pre',action:'allin',chips:90},{id:'y',user_id:'b',display_name:'B',street:'pre',action:'allin',chips:80}];
const body={client_result_id:'native-result-11111111-1111-4111-8111-111111111111',expected_mode:'full',expected_board:[],expected_pot_chips:200,expected_action_count:4,expected_last_action_id:'y',expected_roster:roster,expected_capacity:9,expected_dealer:1,expected_sb:1,expected_bb:2,expected_straddle:0,opening_stacks:start.opening_stacks,winner_choices:[['a','b']]};
describe('reviewed offline full hand lifecycle',()=>{
 it('requires the exact roster, durable hand ID and all physical chip counts',()=>{
  const b=reviewedOfflineStart(start);
  expect(offlineStartSQL.match(/\?/g)?.length).toBe(offlineStartBindings('g',b).length);
  for(const bad of [{opening_stacks:[['a',1,100]]},{expected_hand_no:-1},{bb_seat:1},{client_hand_id:'h'}])expect(()=>reviewedOfflineStart({...start,...bad})).toThrow();
 });
 it('uses the same pot and odd-chip calculation for the observed result',()=>{
  const b=reviewedOfflineResult(body),r=calculateOfflineResult(b,history);
  expect(r.audit.closing_total).toBe(200);expect(r.awards[0].split_winners?.map(x=>x.chips)).toEqual([100,100]);
  expect(offlineResultSQL.match(/\?/g)?.length).toBe(offlineResultBindings('g','h',b,history,r).length);
  expect(()=>calculateOfflineResult(b,[{...history[0],chips:101},history[1]])).toThrow();
  expect(()=>reviewedOfflineResult({...body,winner_choices:[['x']]})).toThrow();
  expect(()=>calculateOfflineResult({...b,choices:[['a']]},[{...history[0],action:'fold',chips:0},history[1]])).toThrow();
 });
});

it('a following hand uses exact previous saved closing stacks and durable result identity',()=>{
 const b=reviewedOfflineResult(body),result=calculateOfflineResult(b,history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}];
 const moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const following=reviewedOfflineStart({...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,dealer_seat:2,sb_seat:2,bb_seat:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id});
 const evidence=verifyPriorOpening('g',following,prior,stacks,moves);
 expect(offlinePriorGuardSQL.match(/\?/g)?.length).toBe(offlinePriorBindings('g',following,evidence).length);
 expect(()=>verifyPriorOpening('g',following,{...prior,voided:1},stacks,moves)).toThrow();
 expect(()=>verifyPriorOpening('g',{...following,opening:[['a',1,101],['b',2,99]]},prior,stacks,moves)).toThrow();
 expect(()=>verifyPriorOpening('g',following,{...prior,result_id:'different'},stacks,moves)).toThrow();
});

it('reconciles cash rebuys and their physical chips only against a completed prior hand',()=>{
 const b=reviewedOfflineResult({...body,winner_choices:[['a']]}),result=calculateOfflineResult(b,history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}];
 const moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const before=[['a',1,1,1000,2],['b',2,1,1000,2]];
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,dealer_seat:2,sb_seat:2,bb_seat:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id,
  expected_roster:[['a',1,1,'A'],['b',2,2,'B']],opening_stacks:[['a',1,200],['b',2,100]],cash_before:before,cash_rebuys:[[2,100,500]]};
 const following=reviewedOfflineStart(raw);
 expect(following.cash?.after).toEqual([['a',1,1,1000,2],['b',2,2,1500,3]]);
 expect(verifyPriorOpening('g',following,prior,stacks,moves)).toBeTruthy();
 expect(offlineCashBoundarySQL.match(/\?/g)?.length).toBe(offlineCashBoundaryBindings('g',following).length);
 expect(offlineRebuySQL.match(/\?/g)?.length).toBe(offlineRebuyBindings('g',following)[0].args.length);
 expect(()=>reviewedOfflineStart({...raw,previous_hand_id:undefined,previous_result_id:undefined})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,cash_rebuys:[[2,100,500],[2,100,500]]})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,expected_roster:roster})).toThrow();
 expect(()=>verifyPriorOpening('g',{...following,opening:[['a',1,200],['b',2,99]]},prior,stacks,moves)).toThrow();
});

it('atomically plans cash seat swaps and binds a rebuy to the original user',()=>{
 const result=calculateOfflineResult(reviewedOfflineResult({...body,winner_choices:[['a']]}),history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}];
 const historyRows=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id,
  expected_roster:[['b',1,2,'B'],['a',2,1,'A']],opening_stacks:[['b',1,100],['a',2,200]],cash_before:[['a',1,1,1000,2],['b',2,1,1000,2]],cash_rebuys:[[2,100,500]],cash_seat_moves:[[1,2],[2,1]]};
 const following=reviewedOfflineStart(raw),rows=offlineSeatMovementBindings('g',following);
 expect(following.cash?.after).toEqual([['b',1,2,1500,4],['a',2,1,1000,4]]);
 expect(verifyPriorOpening('g',following,prior,stacks,historyRows)).toBeTruthy();
 expect(rows.length).toBe(2);expect(offlineRebuyBindings('g',following)).toEqual([]);
 expect(offlineSeatVacateSQL.match(/\?/g)?.length).toBe(rows[0].vacate.length);
 expect(offlineSeatRestoreSQL.match(/\?/g)?.length).toBe(rows[0].restore.length);
 expect(rows.find(r=>r.id==='b')?.rebuy).toEqual([2,100,500]);
 expect(()=>reviewedOfflineStart({...raw,cash_seat_moves:[[1,2]]})).toThrow();
 expect(()=>verifyPriorOpening('g',{...following,opening:[['b',1,200],['a',2,100]]},prior,stacks,historyRows)).toThrow();
});

it('does not close a verified offline hand with only blind posts or an outstanding call',()=>{
 const partial=history.slice(0,3);
 const b=reviewedOfflineResult({...body,expected_pot_chips:120,expected_action_count:3,expected_last_action_id:'x',winner_choices:[['a']]});
 expect(()=>calculateOfflineResult(b,partial)).toThrow();
});

it('validates ordered zero-stack departures and keeps the complete prior chip evidence',()=>{
 const roster3=[['a',1,1,'A'],['b',2,1,'B'],['c',3,1,'C']];
 const opening3=[['a',1,100],['b',2,100],['c',3,100]];
 const history3=[{id:'s',user_id:'c',display_name:'C',street:'pre',action:'post',chips:10},{id:'b',user_id:'b',display_name:'B',street:'pre',action:'post',chips:20},{id:'x',user_id:'a',display_name:'A',street:'pre',action:'allin',chips:100},{id:'y',user_id:'c',display_name:'C',street:'pre',action:'allin',chips:90},{id:'z',user_id:'b',display_name:'B',street:'pre',action:'fold',chips:0}];
 const result=calculateOfflineResult(reviewedOfflineResult({...body,expected_roster:roster3,expected_sb:3,expected_bb:2,opening_stacks:opening3,expected_pot_chips:220,expected_action_count:5,expected_last_action_id:'z',winner_choices:[['a']]}),history3);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:3,bb_seat:2,straddle:0,board:'[]',pot_chips:220,mode:'full',voided:0,result_id:body.client_result_id,result_pot:220,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100},{user_id:'c',display_name:'C',seat_number:3,opening_chips:100}];
 const historyRows=history3.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id,
 expected_tournament_entries_revision:'a'.repeat(64),tournament_eliminations:[['c',3,'native-elimination-11111111-1111-4111-8111-111111111111']],opening_stacks:[['a',1,220],['b',2,80]]};
 const next=reviewedOfflineStart(raw),evidence=verifyPriorOpening('g',next,prior,stacks,historyRows),rows=offlineTournamentEliminationBindings('g',next,evidence);
 expect(rows[0]).toMatchObject({name:'C',place:3});
 expect(offlineTournamentEliminationSQL.match(/\?/g)?.length).toBe(rows[0].args.length);
 expect(()=>verifyPriorOpening('g',{...next,eliminations:[]},prior,stacks,historyRows)).toThrow();
 expect(()=>reviewedOfflineStart({...raw,expected_tournament_entries_revision:undefined})).toThrow();
 expect(()=>tournamentContinuation([['a',1],['b',2],['c',3]],[[1,220],[2,80],[3,0]],[['b',2,raw.tournament_eliminations[0][2]]])).toThrow();
});

it('verifies terminal finishing order from the exact prior result and zero closing counts',()=>{
 const result=calculateOfflineResult(reviewedOfflineResult({...body,winner_choices:[['a']]}),history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}],moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const payload={expected_hand_no:1,expected_capacity:9,expected_result_id:body.client_result_id,expected_tournament_entries_revision:'a'.repeat(64),expected_roster:roster,survivor_user_id:'a',tournament_eliminations:[['b',2,'native-elimination-22222222-1111-4111-8111-111111111111']]};
 const b=reviewedOfflineTournamentFinish(payload),e=verifyTournamentFinish('g',prior.hand_id,b,prior,stacks,moves);
 expect(e.remaining).toEqual([roster[0]]);expect(e.opening).toEqual([['a',1,200]]);
 expect(offlineTournamentFinishGuardSQL.match(/\?/g)?.length).toBe(tournamentFinishGuardBindings('g',prior.hand_id,b).length);
 expect(offlineTournamentEliminationBindings('g',{previous:1,roster:e.remaining,eliminations:b.eliminations},e)[0].place).toBe(2);
 expect(()=>reviewedOfflineTournamentFinish({...payload,tournament_eliminations:[]})).toThrow();
 expect(()=>verifyTournamentFinish('g',prior.hand_id,b,{...prior,result_id:'different'},stacks,moves)).toThrow();
 const wrong=reviewedOfflineTournamentFinish({...payload,survivor_user_id:'b',tournament_eliminations:[['a',1,payload.tournament_eliminations[0][2]]]});
 expect(()=>verifyTournamentFinish('g',prior.hand_id,wrong,prior,stacks,moves)).toThrow();
});

it('carries forward only explicitly observed additional chips with exact predecessor evidence',()=>{
 const result=calculateOfflineResult(reviewedOfflineResult({...body,winner_choices:[['a']]}),history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}],moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const entry=['native-entry-11111111-1111-4111-8111-111111111111','b',2,'rebuy',100,2000,1],policy=[1,100,1,4,1,50];
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id,expected_tournament_entries_revision:'a'.repeat(64),tournament_entry_policy:policy,tournament_entries:[entry],opening_stacks:[['a',1,200],['b',2,100]]};
 expect(verifyPriorOpening('g',reviewedOfflineStart(raw),prior,stacks,moves).closing).toEqual([[1,200],[2,0]]);
 expect(()=>reviewedOfflineStart({...raw,tournament_entry_policy:[5,100,1,4,1,50]})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,tournament_entry_prefix:[entry]})).toThrow();
 expect(()=>verifyPriorOpening('g',reviewedOfflineStart({...raw,opening_stacks:[['a',1,200],['b',2,101]]}),prior,stacks,moves)).toThrow();
});

import {tournamentGuestCreditSQL,tournamentGuestCreditBindings,offlineGuestInsertSQL,offlineGuestBindings} from './offline-guest-store';
it('initial tournament registration binds the configured chips and fee, rejects late or mismatched entry',()=>{
 const guest:[string,number,string,number,number]=['manual_offline_00000000-0000-4000-8000-000000000003',3,'New guest',100,1000];
 const raw={...start,sb_seat:3,bb_seat:2,expected_tournament_entries_revision:'a'.repeat(64),expected_roster:[...roster,[guest[0],3,1,guest[2]]],opening_stacks:[...start.opening_stacks,[guest[0],3,100]],tournament_guests:[guest],tournament_guest_terms:[100,1000]};
 const reviewed=reviewedOfflineStart(raw);
 expect(reviewed.tournamentGuests).toEqual([guest]);
 expect(tournamentGuestCreditSQL.match(/\?/g)?.length).toBe(tournamentGuestCreditBindings('g',[100,1000],2,[guest]).length);
 expect(offlineGuestInsertSQL.match(/\?/g)?.length).toBe(offlineGuestBindings('g',guest).length);
 expect(()=>reviewedOfflineStart({...raw,expected_hand_no:1})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,tournament_guest_terms:[100,999]})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,opening_stacks:[['a',1,101],['b',2,100],[guest[0],3,100]]})).toThrow();
});

import {tournamentLateGuestCreditSQL,tournamentLateGuestCreditBindings} from './offline-guest-store';
it('explicit first-level late registration preserves verified prior closing stacks',()=>{
 const result=calculateOfflineResult(reviewedOfflineResult(body),history);
 const prior:PriorHand={hand_id:start.client_hand_id,game_id:'g',hand_no:1,dealer_seat:1,sb_seat:1,bb_seat:2,straddle:0,board:'[]',pot_chips:200,mode:'full',voided:0,result_id:body.client_result_id,result_pot:200,winner_name:result.winner,winner_user_id:result.winnerId,hole_cards:result.stored,split_pot:result.split};
 const stacks=[{user_id:'a',display_name:'A',seat_number:1,opening_chips:100},{user_id:'b',display_name:'B',seat_number:2,opening_chips:100}],moves=history.map((h,i)=>({...h,ordinal:i+1,created_at:123}));
 const guest:[string,number,string,number,number]=['manual_offline_00000000-0000-4000-8000-000000000003',3,'New guest',100,0];
 const stage={levels:[[1,10,20,0,900,0],[2,20,40,0,900,0]],before:['running',1,1,0],after:['running',1,1,0]};
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,previous_hand_id:prior.hand_id,previous_result_id:prior.result_id,sb_seat:3,bb_seat:2,nominal_small_blind:10,nominal_big_blind:20,expected_tournament_entries_revision:'a'.repeat(64),expected_roster:[...roster,[guest[0],3,1,guest[2]]],opening_stacks:[...start.opening_stacks,[guest[0],3,100]],tournament_guests:[guest],tournament_guest_terms:[100,0],tournament_late_registration:true,tournament_hand_stage:stage};
 const b=reviewedOfflineStart(raw);expect(b.tournamentLateRegistration).toBe(true);
 expect(verifyPriorOpening('g',b,prior,stacks,moves).closing).toEqual([[1,100],[2,100]]);
 expect(tournamentLateGuestCreditSQL.match(/\?/g)?.length).toBe(tournamentLateGuestCreditBindings('g',[100,0],2,[guest],1).length);
 expect(()=>reviewedOfflineStart({...raw,tournament_late_registration:undefined})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,tournament_hand_stage:undefined})).toThrow();
 expect(()=>verifyPriorOpening('g',reviewedOfflineStart({...raw,opening_stacks:[['a',1,99],['b',2,101],[guest[0],3,100]]}),prior,stacks,moves)).toThrow();
});

it('configurable late cutoff must cover the immutable observed playing level',()=>{
 const guest:[string,number,string,number,number]=['manual_offline_00000000-0000-4000-8000-000000000003',3,'New guest',100,0];
 const stage={levels:[[1,5,10,0,900,0],[2,10,20,0,900,0]],before:['running',2,1,0],after:['running',2,1,0]};
 const raw={...start,client_hand_id:'native-hand-22222222-1111-4111-8111-111111111111',expected_hand_no:1,previous_hand_id:start.client_hand_id,previous_result_id:body.client_result_id,sb_seat:3,bb_seat:2,nominal_small_blind:10,nominal_big_blind:20,expected_tournament_entries_revision:'a'.repeat(64),expected_roster:[...roster,[guest[0],3,1,guest[2]]],opening_stacks:[...start.opening_stacks,[guest[0],3,100]],tournament_guests:[guest],tournament_guest_terms:[100,0],tournament_late_registration:true,tournament_hand_stage:stage,tournament_guest_cutoff:2};
 expect(reviewedOfflineStart(raw).tournamentGuestCutoff).toBe(2);
 expect(()=>reviewedOfflineStart({...raw,tournament_guest_cutoff:1})).toThrow();
 expect(()=>reviewedOfflineStart({...raw,tournament_guest_cutoff:0})).toThrow();
 expect(tournamentLateGuestCreditSQL.match(/\?/g)?.length).toBe(tournamentLateGuestCreditBindings('g',[100,0],2,[guest],1,2,2).length);
});
