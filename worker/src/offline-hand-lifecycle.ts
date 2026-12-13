import {readHandStage,stageTerms} from './hand-stage';
import {readTournamentEntries,readEntryPolicy,reviewEntryBatch} from './tournament-entry-observations';
import {readEliminations,tournamentContinuation} from './tournament-hand-transition';
import {readBlindTerms,type BlindTerms} from './hand-blind-terms';

import {reviewedHandContext,observedHandGuardSQL,observedGuardBindings} from './offline-hand';
import {validateHandStartLayout} from './hand-start-layout';
import {reviewRecordedCompletion} from './recorded-hand-completion';
import {calculateHandPots,distributeTiedPot} from './poker-pot-accounting';
import {auditHandStacks,type ChipAward} from './poker-stack-audit';
import {serializeHandCards,revealHandPotAllocations} from './hand-result-pots';
import {cashRows,observedRebuys,observedSeatMoves,projectCashRebuys,carriedOpening,projectCashGuests,guestOpening,readGuestPrefix,reviewTournamentGuests,readTournamentGuestTerms,type ObservedGuest,type CashRow,type ObservedRebuy,type SeatMove} from './cash-hand-transition';
type Context=ReturnType<typeof reviewedHandContext>;
type Opening=[string,number,number];
type Layout={capacity:number;dealer:number;sb:number;bb:number;straddle:0|1}&Partial<BlindTerms>;
type Move={id:string;user_id:string|null;display_name:string;street:string;action:string;chips:number};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const identifier=(v:unknown,prefix:string):v is string=>typeof v==='string'&&new RegExp('^'+prefix+'[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$').test(v);
function layout(raw:Record<string,unknown>,roster:Context['roster'],start:boolean):Layout{
 const capacity=raw.expected_capacity,dealer=start?raw.dealer_seat:raw.expected_dealer,sb=start?raw.sb_seat:raw.expected_sb,bb=start?raw.bb_seat:raw.expected_bb,straddle=start?raw.straddle:raw.expected_straddle;
 if(!n(capacity)||capacity<2||capacity>15||!n(dealer)||!n(sb)||!n(bb)||(straddle!==0&&straddle!==1))throw Error('Review the physical dealer and blind layout.');
 const check=validateHandStartLayout(capacity,roster.map(p=>({user_id:p[0],seat_number:p[1],display_name:p[3]})),{dealer_seat:dealer,sb_seat:sb,bb_seat:bb,straddle:!!straddle});
 if(!check.ok)throw Error(check.error);
 const terms=readBlindTerms(raw);
 return {capacity,dealer,sb,bb,straddle,...(terms??{})};
}
function opening(raw:unknown,roster:Context['roster']):Opening[]{
 if(!Array.isArray(raw)||raw.length!==roster.length||raw.some(p=>!Array.isArray(p)||p.length!==3||!roster.some(r=>r[0]===p[0]&&r[1]===p[1])||!n(p[2])||p[2]<1||p[2]>1000000000)||new Set(raw.map(p=>p[0])).size!==raw.length)throw Error('Confirm all physical opening counts for the exact roster.');
 return (raw as Opening[]).slice().sort((a,b)=>a[1]-b[1]);
}
export function reviewedOfflineStart(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Review the prepared hand.');
 const b=raw as Record<string,unknown>;
 if(!identifier(b.client_hand_id,'native-hand-')||!n(b.expected_hand_no)||b.expected_hand_no>=1000000)throw Error('Original hand counter and durable ID are required.');
 const ctx=reviewedHandContext({expected_mode:'full',expected_board:[],expected_pot_chips:0,expected_action_count:0,expected_last_action_id:null,expected_roster:b.expected_roster});
 const hasPrior=b.previous_hand_id!==undefined||b.previous_result_id!==undefined;
 if(hasPrior&&(typeof b.previous_hand_id!=='string'||!b.previous_hand_id||b.previous_hand_id.length>256||b.previous_hand_id===b.client_hand_id||!identifier(b.previous_result_id,'native-result-')||b.expected_hand_no<1))throw Error('Exact previous hand and result identities are required.');
 let cash:null|{before:CashRow[];after:CashRow[];rebuys:ObservedRebuy[];moves:SeatMove[];guests:ObservedGuest[]}=null;
 if(b.cash_before!==undefined||b.cash_rebuys!==undefined||b.cash_seat_moves!==undefined||b.cash_guests!==undefined){
  const before=cashRows(b.cash_before),rebuys=observedRebuys(b.cash_rebuys,before);
  const capacity=layout(b,ctx.roster,true).capacity,moves=observedSeatMoves(b.cash_seat_moves??[],before,capacity),guests=readGuestPrefix(b.cash_guests??[]),after=projectCashGuests(projectCashRebuys(before,rebuys,moves,capacity),guests,capacity);
  const stacks=opening(b.opening_stacks,ctx.roster);
  if(guests.some(g=>!ctx.roster.some(r=>r[0]===g[0]&&r[1]===g[1]&&r[2]===1&&r[3]===g[2])||!stacks.some(s=>s[0]===g[0]&&s[1]===g[1]&&s[2]===g[3])))throw Error('New guest identity and opening stack must match the observed entry.');
  if((rebuys.length||moves.length)&&!hasPrior)throw Error('Cash rebuys and seat changes require a completed previous hand.');
  if(JSON.stringify(after.map(r=>r.slice(0,3)))!==JSON.stringify(ctx.roster.slice().sort((a,b)=>a[1]-b[1]).map(r=>r.slice(0,3))))throw Error('Projected cash roster differs from the next hand.');
  cash={before,after,rebuys,moves,guests};
 }
 const eliminations=readEliminations(b.tournament_eliminations??[]),revision=b.expected_tournament_entries_revision;
 if(revision!==undefined&&(typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||cash))throw Error('Review the original tournament entry receipts.');
 if(eliminations.length&&(!hasPrior||!revision||cash||eliminations.some(e=>ctx.roster.some(p=>p[0]===e[0]||p[1]===e[1]))))throw Error('Tournament eliminations require the exact previous result and remaining active roster.');
 const prefix=readTournamentEntries(b.tournament_entry_prefix??[]),entries=readTournamentEntries(b.tournament_entries??[]);
 const policy=b.tournament_entry_policy===undefined?null:readEntryPolicy(b.tournament_entry_policy);
 if((prefix.length||entries.length||policy)&&(!revision||cash)||entries.length&&!hasPrior||prefix.length+entries.length>120||entries.some(e=>prefix.some(p=>p[0]===e[0])))throw Error('Additional entries require exact preceding tournament receipt evidence.');
 reviewEntryBatch(entries,policy,ctx.roster,eliminations.map(e=>e[0]));
 const tGuests=b.tournament_guests===undefined?[]:reviewTournamentGuests(b.tournament_guests,b.tournament_guest_terms,layout(b,ctx.roster,true).capacity);
 const guestTerms=tGuests.length?readTournamentGuestTerms(b.tournament_guest_terms):null;
 const late=b.tournament_late_registration===true,cutoff=b.tournament_guest_cutoff??1;
 if(!n(cutoff)||cutoff>100||b.tournament_guest_cutoff!==undefined&&!late)throw Error('Invalid saved registration cutoff.');
 if(b.tournament_late_registration!==undefined&&(!late||!tGuests.length||!hasPrior||b.expected_hand_no===0))throw Error('Explicit late registration requires a completed previous hand.');
 if(b.tournament_guest_terms!==undefined&&!tGuests.length)throw Error('No observed tournament registration.');
 if(tGuests.length&&(!revision||cash||(!late&&(hasPrior||b.expected_hand_no!==0))||eliminations.length||prefix.length||entries.length||ctx.roster.length-tGuests.length<2||tGuests.some(g=>!ctx.roster.some(r=>r[0]===g[0]&&r[1]===g[1]&&r[2]===1&&r[3]===g[2])||!opening(b.opening_stacks,ctx.roster).some(s=>s[0]===g[0]&&s[2]===g[3]))||!late&&opening(b.opening_stacks,ctx.roster).some(s=>s[2]!==guestTerms![0])))throw Error('Tournament registrations must match the verified boundary and opening stacks.');
 const stage=b.tournament_hand_stage===undefined?null:readHandStage(b.tournament_hand_stage);
 if(late&&(!stage||cutoff>stage.levels.length||stage.before[1]>cutoff||stage.after[1]>cutoff))throw Error('Late registration requires verified stage evidence within the configured cutoff.');
 if(stage){if(!revision||cash||policy&&policy[0]!==stage.after[1])throw Error('Observed stage and tournament entry evidence differ.');stageTerms(stage,layout(b,ctx.roster,true));if(tGuests.length&&!late&&(stage.before[1]!==1||stage.after[1]!==1))throw Error('Initial tournament registration closes before the first level advances.');}
 return {id:b.client_hand_id,previous:b.expected_hand_no,roster:ctx.roster,layout:layout(b,ctx.roster,true),opening:opening(b.opening_stacks,ctx.roster),predecessor:hasPrior?{hand:b.previous_hand_id as string,result:b.previous_result_id as string}:null,cash,eliminations,tournamentRevision:revision as string|undefined,prefix,entries,policy,stage,tournamentGuests:tGuests,tournamentGuestTerms:guestTerms,tournamentLateRegistration:late,tournamentGuestCutoff:cutoff};
}
export const offlineStartSQL=`
 INSERT INTO hands(id,game_id,hand_no,dealer_seat,sb_seat,bb_seat,straddle,board,pot_chips,mode)
 SELECT ?,?,?,?,?,?,?,'[]',0,'full' WHERE
 EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=? AND seats=?)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND seat_number IS NOT NULL AND buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=game_players.game_id AND te.player_name=game_players.display_name))=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]')
  AND p.seat_number=json_extract(j.value,'$[1]') AND p.buy_ins=json_extract(j.value,'$[2]') AND p.display_name=json_extract(j.value,'$[3]') AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=p.game_id AND te.player_name=p.display_name)))
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
 ON CONFLICT DO NOTHING
`;
export function offlineStartBindings(game:string,b:ReturnType<typeof reviewedOfflineStart>){
 const l=b.layout;return [b.id,game,b.previous+1,l.dealer,l.sb,l.bb,l.straddle,game,b.previous,l.capacity,game,game,b.roster.length,JSON.stringify(b.roster),game,game,game,game,game];
}
export const offlineOpeningSQL=`
 INSERT INTO hand_stack_baselines(hand_id,game_id,user_id,display_name,seat_number,opening_chips,verified_by)
 SELECT ?,?,p.user_id,p.display_name,p.seat_number,json_extract(j.value,'$[2]'),?
 FROM json_each(?) j JOIN game_players p ON p.game_id=? AND p.user_id=json_extract(j.value,'$[0]') AND p.seat_number=json_extract(j.value,'$[1]')
`;
export const offlineCountAuditSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,?,?,CASE WHEN changes()=? THEN ? ELSE 'conflict' END,actor_id,action,request_id,?,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
export function reviewedOfflineResult(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Review the observed result.');
 const b=raw as Record<string,unknown>,context=reviewedHandContext(raw),choices=b.winner_choices;
 if(context.mode!=='full'||context.pot<=0||!identifier(b.client_result_id,'native-result-')||!Array.isArray(choices)||!choices.length||choices.length>15||choices.some(row=>!Array.isArray(row)||!row.length||row.length>15||new Set(row).size!==row.length||row.some(id=>!context.roster.some(p=>p[0]===id))))throw Error('Each contested pot requires the actual eligible winners.');
 return {id:b.client_result_id,context,layout:layout(b,context.roster,false),opening:opening(b.opening_stacks,context.roster),choices:choices as string[][]};
}
export function calculateOfflineResult(b:ReturnType<typeof reviewedOfflineResult>,history:Move[]){
 const l=b.layout,roster=b.context.roster.map(p=>({user_id:p[0],seat_number:p[1],display_name:p[3]}));
 if(history.length!==b.context.count||(history[history.length-1]?.id??null)!==b.context.last||history.some(a=>!roster.some(p=>p.display_name===a.display_name&&(a.user_id===null||a.user_id===p.user_id))))throw Error('The saved action sequence or player changed.');
 const openingRows=b.opening.map(p=>({display_name:roster.find(r=>r.user_id===p[0])!.display_name,seat_number:p[1],opening_chips:p[2]}));
 const pots=calculateHandPots(history,openingRows);
 if(pots.grossChips!==b.context.pot||!pots.pots.length||pots.pots.length!==b.choices.length)throw Error('Saved contestable pots changed.');
 const awards:ChipAward[]=pots.pots.map((p,i)=>{
  const names=b.choices[i].map(id=>roster.find(r=>r.user_id===id)!.display_name);
  if(names.some(x=>!p.eligible.includes(x)))throw Error('A folded or ineligible player cannot win this pot.');
  if(names.length===1)return {potIdx:i,winnerName:names[0],chips:p.chips,label:p.label};
  const split=distributeTiedPot(p,names,roster,l.dealer,l.capacity).map(x=>({winnerName:x.display_name,chips:x.chips}));
  return {potIdx:i,winnerName:split.map(x=>x.winnerName).join(', '),chips:p.chips,label:p.label,split_winners:split};
 });
 const completion=reviewRecordedCompletion(l.capacity,{dealer_seat:l.dealer,sb_seat:l.sb,bb_seat:l.bb,straddle:l.straddle,...(readBlindTerms(l)??{})},openingRows,history);
 if(!completion.ready)throw Error(completion.reason);
 const audit=auditHandStacks(openingRows,history,{pot_winners:awards,uncalled_returns:pots.uncalledReturns},l.dealer,l.capacity),winner=awards.map(p=>p.winnerName).join(', ');
 if(winner.length>120)throw Error('Winner summary exceeds the supported record length.');
 const ids=new Set(b.choices.flat());
 return {winnerId:ids.size===1?[...ids][0]:null,winner,split:awards.some(x=>!!x.split_winners)?1:0,stored:serializeHandCards({},awards,b.context.pot,pots.uncalledReturns),awards,audit};
}
export const offlineResultSQL=`
 INSERT INTO hand_results(id,hand_id,game_id,winner_user_id,winner_name,pot_chips,hole_cards,split_pot)
 SELECT ?,?,?,?,?,?,?,? WHERE ${observedHandGuardSQL}
 AND EXISTS(SELECT 1 FROM games WHERE id=? AND seats=?)
 AND EXISTS(SELECT 1 FROM hands WHERE id=? AND game_id=? AND dealer_seat=? AND sb_seat=? AND bb_seat=? AND straddle=?)
 AND (SELECT COUNT(*) FROM hand_stack_baselines WHERE hand_id=? AND game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM hand_stack_baselines s JOIN game_players p ON p.game_id=s.game_id AND p.user_id=s.user_id
  WHERE s.hand_id=? AND s.game_id=? AND s.user_id=json_extract(j.value,'$[0]') AND s.seat_number=json_extract(j.value,'$[1]')
  AND s.opening_chips=json_extract(j.value,'$[2]') AND s.display_name=p.display_name AND s.seat_number=p.seat_number
 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=p.game_id AND te.player_name=p.display_name)))
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM hand_actions a WHERE a.hand_id=? AND a.game_id=? AND a.id=json_extract(j.value,'$[0]')
  AND a.user_id IS json_extract(j.value,'$[1]') AND a.display_name=json_extract(j.value,'$[2]')
  AND a.street=json_extract(j.value,'$[3]') AND a.action=json_extract(j.value,'$[4]') AND a.chips=json_extract(j.value,'$[5]')))
 ON CONFLICT DO NOTHING
`;
export function offlineResultBindings(game:string,hand:string,b:ReturnType<typeof reviewedOfflineResult>,history:Move[],r:ReturnType<typeof calculateOfflineResult>){
 const l=b.layout;
 return [b.id,hand,game,r.winnerId,r.winner,b.context.pot,r.stored,r.split,...observedGuardBindings(game,hand,b.context),game,l.capacity,hand,game,l.dealer,l.sb,l.bb,l.straddle,hand,game,b.opening.length,JSON.stringify(b.opening),hand,game,JSON.stringify(history.map(a=>[a.id,a.user_id,a.display_name,a.street,a.action,a.chips])),hand,game];
}

export type PriorHand={hand_id:string;game_id:string;hand_no:number;dealer_seat:number;sb_seat:number;bb_seat:number;straddle:number;board:string;pot_chips:number;mode:string;voided:number;result_id:string;result_pot:number;winner_name:string;winner_user_id:string|null;hole_cards:string;split_pot:number};
export type PriorOpening={user_id:string;display_name:string;seat_number:number;opening_chips:number};
export type PriorMove=Move&{ordinal:number;created_at:number};
export function auditPriorHand(game:string,p:{hand:string;result:string;number:number;capacity:number},prior:PriorHand|null,stacks:PriorOpening[],history:PriorMove[]){
 if(!prior||prior.game_id!==game||prior.hand_id!==p.hand||prior.result_id!==p.result||prior.hand_no!==p.number||prior.mode!=='full'||prior.voided!==0||prior.result_pot!==prior.pot_chips||
  stacks.length<2||stacks.length>p.capacity||new Set(stacks.map(s=>s.user_id)).size!==stacks.length||
  history.some(a=>!stacks.some(s=>s.display_name===a.display_name&&(a.user_id===null||s.user_id===a.user_id))))throw Error('The previous confirmed hand or roster changed.');
 const result=revealHandPotAllocations({hole_cards:prior.hole_cards,pot_winners:undefined as ChipAward[]|undefined,uncalled_returns:undefined as {display_name:string;chips:number}[]|undefined});
 if(!result.pot_winners)throw Error('Previous result allocations are unavailable.');
 const audit=auditHandStacks(stacks,history,{pot_winners:result.pot_winners,uncalled_returns:result.uncalled_returns??[]},prior.dealer_seat,p.capacity);
 if(audit.recorded_pot_chips!==prior.pot_chips||audit.unsettled_pot_chips!==0)throw Error('The saved result does not reconcile to the observed chips.');
 const closing=audit.stacks.map(s=>[s.seat_number,s.closing_chips] as [number,number]);
 return {prior,stacks,history,closing};
}
export function verifyPriorOpening(game:string,b:ReturnType<typeof reviewedOfflineStart>,prior:PriorHand|null,stacks:PriorOpening[],history:PriorMove[]){
 const p=b.predecessor,priorRoster=b.roster.filter(r=>!b.cash?.guests.some(g=>g[0]===r[0])&&!b.tournamentGuests.some(g=>g[0]===r[0]));
 if(!p||stacks.length!==priorRoster.length+b.eliminations.length||!priorRoster.every(r=>stacks.some(s=>s.user_id===r[0]&&s.seat_number===(b.cash?.before.find(p=>p[0]===r[0])?.[1]??r[1])&&s.display_name===r[3]))||
  !b.eliminations.every(e=>stacks.some(s=>s.user_id===e[0]&&s.seat_number===e[1])))throw Error('The previous confirmed hand or roster changed.');
 const evidence=auditPriorHand(game,{...p,number:b.previous,capacity:b.layout.capacity},prior,stacks,history),closing=evidence.closing;
 const expected=b.tournamentRevision?guestOpening(tournamentContinuation(stacks.map(s=>[s.user_id,s.seat_number] as [string,number]),closing,b.eliminations,false,b.entries).opening,b.tournamentGuests,b.layout.capacity,true):guestOpening(carriedOpening(closing,b.cash?.rebuys??[],b.cash?.moves??[]),b.cash?.guests??[],b.layout.capacity);
 if(expected.length!==b.opening.length||!b.opening.every(o=>expected.some(s=>s[0]===o[1]&&s[1]===o[2])))throw Error('Opening counts differ from verified closing stacks plus observed boundary records.');
 return evidence;
}
// The start batch must see the exact predecessor evidence used to verify
// closing chips; a corrected/voided result or changed actions aborts it.
export const offlinePriorGuardSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'hand_continuation',?,CASE WHEN
 EXISTS(SELECT 1 FROM hands h JOIN hand_results r ON r.hand_id=h.id AND r.game_id=h.game_id
 WHERE h.id=? AND h.game_id=? AND h.hand_no=? AND h.mode='full' AND h.voided=0
 AND h.dealer_seat=? AND h.sb_seat=? AND h.bb_seat=? AND h.straddle=? AND h.board=? AND h.pot_chips=?
 AND r.id=? AND r.pot_chips=h.pot_chips AND r.hole_cards=? AND r.winner_name=? AND r.winner_user_id IS ? AND r.split_pot=?)
 AND (SELECT COUNT(*) FROM hand_stack_baselines WHERE hand_id=? AND game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM hand_stack_baselines s WHERE s.hand_id=? AND s.game_id=?
 AND s.user_id=json_extract(j.value,'$[0]') AND s.display_name=json_extract(j.value,'$[1]') AND s.seat_number=json_extract(j.value,'$[2]') AND s.opening_chips=json_extract(j.value,'$[3]')))
 AND (SELECT COUNT(*) FROM hand_actions WHERE hand_id=? AND game_id=?)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM hand_actions a WHERE a.hand_id=? AND a.game_id=?
 AND a.id=json_extract(j.value,'$[0]') AND a.user_id IS json_extract(j.value,'$[1]') AND a.display_name=json_extract(j.value,'$[2]')
 AND a.street=json_extract(j.value,'$[3]') AND a.action=json_extract(j.value,'$[4]') AND a.chips=json_extract(j.value,'$[5]')
 AND a.rowid=json_extract(j.value,'$[6]') AND a.created_at=json_extract(j.value,'$[7]')))
 THEN 'insert' ELSE 'conflict' END,actor_id,action,request_id,NULL,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
export function offlinePriorBindings(game:string,b:{id:string;opening:Opening[]},e:ReturnType<typeof auditPriorHand>){
 const p=e.prior,h=p.hand_id;
 return [b.id,h,game,p.hand_no,p.dealer_seat,p.sb_seat,p.bb_seat,p.straddle,p.board,p.pot_chips,p.result_id,p.hole_cards,p.winner_name,p.winner_user_id,p.split_pot,
  h,game,e.stacks.length,JSON.stringify(e.stacks.map(s=>[s.user_id,s.display_name,s.seat_number,s.opening_chips])),h,game,
  h,game,e.history.length,JSON.stringify(e.history.map(a=>[a.id,a.user_id,a.display_name,a.street,a.action,a.chips,a.ordinal,a.created_at])),h,game,
  JSON.stringify({previous_hand_id:h,previous_result_id:p.result_id,opening:b.opening}),game];
}

/** Guard the original complete cash roster in the same audited D1 batch as
 * the new hand and opening stack rows. A conflict audit operation violates
 * the existing CHECK constraint, rolling back every financial change. */
export const offlineCashBoundarySQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'hand_cash_boundary',?,CASE WHEN
 EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=?)
 AND NOT EXISTS(SELECT 1 FROM tournament_state WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND seat_number IS NOT NULL AND buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations te WHERE te.game_id=game_players.game_id AND te.player_name=game_players.display_name))=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p JOIN game_player_revisions v ON v.game_id=p.game_id AND v.user_id=p.user_id
  WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]') AND p.seat_number=json_extract(j.value,'$[1]')
  AND p.buy_ins=json_extract(j.value,'$[2]') AND p.buy_in_total=json_extract(j.value,'$[3]') AND v.revision=json_extract(j.value,'$[4]')
  AND p.cashout IS NULL AND p.net IS NULL AND p.settled_at IS NULL))
 THEN 'insert' ELSE 'conflict' END,actor_id,action,request_id,?,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
export function offlineCashBoundaryBindings(game:string,b:ReturnType<typeof reviewedOfflineStart>){
 if(!b.cash)throw Error('Cash boundary evidence missing.');
 return [b.id,game,b.previous,game,game,game,game,game,game,game,b.cash.before.length,JSON.stringify(b.cash.before),game,
  JSON.stringify(b.cash.before),JSON.stringify({after:b.cash.after,rebuys:b.cash.rebuys,moves:b.cash.moves,guests:b.cash.guests}),game];
}
export const offlineRebuySQL=`
 UPDATE game_players SET buy_ins=?,buy_in_total=?
 WHERE game_id=? AND user_id=? AND seat_number=? AND buy_ins=? AND buy_in_total=?
 AND cashout IS NULL AND net IS NULL AND settled_at IS NULL
 AND EXISTS(SELECT 1 FROM game_player_revisions WHERE game_id=? AND user_id=? AND revision=?)
`;
export function offlineRebuyBindings(game:string,b:ReturnType<typeof reviewedOfflineStart>){
 if(!b.cash)return [];
 const cash=b.cash;
 return cash.rebuys.filter(rebuy=>!cash.moves.some(m=>m[0]===rebuy[0])).map(rebuy=>{
  const before=cash.before.find(p=>p[1]===rebuy[0])!,after=cash.after.find(p=>p[1]===rebuy[0])!;
  return {id:before[0],before,after,rebuy,args:[after[2],after[3],game,before[0],before[1],before[2],before[3],game,before[0],before[4]]};
 });
}

/** Two-phase movement within the SAME D1 batch supports swaps without
 * temporary duplicate seats. The revision increases for both changes.
 * Any destination occupied by an unmoved player (including a zero-buy-in
 * reservation) fails closed. No prior hand roster is ever modified. */
export const offlineSeatVacateSQL=`
 UPDATE game_players SET seat_number=NULL
 WHERE game_id=? AND user_id=? AND seat_number=? AND buy_ins=? AND buy_in_total=?
 AND cashout IS NULL AND net IS NULL AND settled_at IS NULL
 AND EXISTS(SELECT 1 FROM game_player_revisions WHERE game_id=? AND user_id=? AND revision=?)
`;
export const offlineSeatRestoreSQL=`
 UPDATE game_players SET seat_number=?,buy_ins=?,buy_in_total=?
 WHERE game_id=? AND user_id=? AND seat_number IS NULL AND buy_ins=? AND buy_in_total=?
 AND cashout IS NULL AND net IS NULL AND settled_at IS NULL
 AND EXISTS(SELECT 1 FROM game_player_revisions WHERE game_id=? AND user_id=? AND revision=?)
 AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND seat_number=? AND user_id<>?)
`;
export function offlineSeatMovementBindings(game:string,b:ReturnType<typeof reviewedOfflineStart>){
 if(!b.cash)return [];
 const cash=b.cash;
 return cash.moves.map(move=>{
  const before=cash.before.find(p=>p[1]===move[0])!,after=cash.after.find(p=>p[0]===before[0])!;
  return {id:before[0],before,after,move,rebuy:cash.rebuys.find(r=>r[0]===before[1])??null,
   vacate:[game,before[0],before[1],before[2],before[3],game,before[0],before[4]],
   restore:[after[1],after[2],after[3],game,before[0],before[2],before[3],game,before[0],before[4]+1,game,after[1],before[0]]};
 });
}

/** Only apply the host-confirmed order after exact predecessor evidence.
 * Count all registered, not-yet-eliminated entrants; do not delete seats,
 * change buy-ins or award payouts. A later start conflict aborts the batch. */
export const offlineTournamentEliminationSQL=`
 INSERT INTO tournament_eliminations(id,game_id,player_name,finishing_position,eliminated_at)
 SELECT ?,?,?,?,unixepoch()
 WHERE EXISTS(SELECT 1 FROM games g JOIN tournament_state t ON t.game_id=g.id WHERE g.id=? AND g.status='active' AND g.current_hand_no=? AND t.status IN ('running','paused'))
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM game_players p WHERE p.game_id=? AND p.buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations e WHERE e.game_id=p.game_id AND e.player_name=p.display_name))=?
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND display_name=? AND buy_ins>0)=1
 AND EXISTS(SELECT 1 FROM game_players WHERE game_id=? AND user_id=? AND seat_number=? AND display_name=? AND buy_ins>0)
 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations WHERE game_id=? AND (player_name=? OR finishing_position=?))
 ON CONFLICT DO NOTHING
`;
export function offlineTournamentEliminationBindings(game:string,b:Pick<ReturnType<typeof reviewedOfflineStart>,'previous'|'roster'|'eliminations'>,prior:ReturnType<typeof auditPriorHand>){
 return b.eliminations.map((e,i)=>{
  const player=prior.stacks.find(s=>s.user_id===e[0]&&s.seat_number===e[1]);
  if(!player)throw Error('Elimination identity changed.');
  const place=b.roster.length+b.eliminations.length-i,name=player.display_name;
  return {id:e[2],name,place,args:[e[2],game,name,place,game,b.previous,game,game,place,game,name,game,e[0],e[1],name,game,name,place]};
 });
}

/** Terminal observations do not create a new hand or settle a game. */
export function reviewedOfflineTournamentFinish(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Review the observed tournament finish.');
 const b=raw as Record<string,unknown>,revision=b.expected_tournament_entries_revision,number=b.expected_hand_no,capacity=b.expected_capacity,result=b.expected_result_id,survivor=b.survivor_user_id;
 const ctx=reviewedHandContext({expected_mode:'full',expected_board:[],expected_pot_chips:0,expected_action_count:0,expected_last_action_id:null,expected_roster:b.expected_roster});
 const eliminations=readEliminations(b.tournament_eliminations);
 if(!n(number)||number<1||number>1000000||!n(capacity)||capacity<2||capacity>15||ctx.roster.length>capacity||
  !identifier(result,'native-result-')||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||
  typeof survivor!=='string'||!ctx.roster.some(p=>p[0]===survivor)||eliminations.length!==ctx.roster.length-1||
  eliminations.some(e=>e[0]===survivor||!ctx.roster.some(p=>p[0]===e[0]&&p[1]===e[1])))throw Error('Confirm the final result, exact registered roster and complete observed finishing order.');
 const prefix=readTournamentEntries(b.tournament_entry_prefix??[]);
 return {number,capacity,result,revision,survivor,roster:ctx.roster,eliminations,prefix};
}
export function verifyTournamentFinish(game:string,hand:string,b:ReturnType<typeof reviewedOfflineTournamentFinish>,prior:PriorHand|null,stacks:PriorOpening[],history:PriorMove[]){
 if(stacks.length!==b.roster.length||!b.roster.every(p=>stacks.some(s=>s.user_id===p[0]&&s.seat_number===p[1]&&s.display_name===p[3])))throw Error('The final hand roster has changed.');
 const evidence=auditPriorHand(game,{hand,result:b.result,number:b.number,capacity:b.capacity},prior,stacks,history);
 const projected=tournamentContinuation(b.roster,evidence.closing,b.eliminations,true);
 if(projected.roster[0][0]!==b.survivor)throw Error('The observed remaining player differs from the verified closing stacks.');
 return {...evidence,remaining:projected.roster,opening:projected.roster.map(p=>[p[0],p[1],projected.opening[0][1]] as Opening)};
}
export const offlineTournamentFinishGuardSQL=`
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 SELECT game_id,'tournament_finish_roster',?,CASE WHEN
 EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=? AND seats=?)
 AND (SELECT COUNT(*) FROM game_players p WHERE p.game_id=? AND p.buy_ins>0 AND NOT EXISTS(SELECT 1 FROM tournament_eliminations e WHERE e.game_id=p.game_id AND e.player_name=p.display_name))=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]')
  AND p.seat_number=json_extract(j.value,'$[1]') AND p.buy_ins=json_extract(j.value,'$[2]') AND p.display_name=json_extract(j.value,'$[3]')
  AND NOT EXISTS(SELECT 1 FROM tournament_eliminations e WHERE e.game_id=p.game_id AND e.player_name=p.display_name)))
 AND NOT EXISTS(SELECT 1 FROM pkr_historical_imports WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlements WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM settlement_transfers WHERE game_id=?)
 AND NOT EXISTS(SELECT 1 FROM paid_carryover WHERE game_id=?)
 THEN 'insert' ELSE 'conflict' END,actor_id,action,request_id,NULL,?
 FROM pkr_financial_write_context WHERE game_id=?
`;
export function tournamentFinishGuardBindings(game:string,hand:string,b:ReturnType<typeof reviewedOfflineTournamentFinish>,after=false){
 const roster=after?b.roster.filter(p=>p[0]===b.survivor):b.roster;
 return [hand,game,b.number,b.capacity,game,roster.length,JSON.stringify(roster),game,game,game,game,game,JSON.stringify({after,remaining:roster.length}),game];
}
