
import {reviewedHandContext,observedHandGuardSQL,observedGuardBindings} from './offline-hand';
import {validateHandStartLayout} from './hand-start-layout';
import {calculateHandPots,distributeTiedPot} from './poker-pot-accounting';
import {auditHandStacks,type ChipAward} from './poker-stack-audit';
import {serializeHandCards,revealHandPotAllocations} from './hand-result-pots';
type Context=ReturnType<typeof reviewedHandContext>;
type Opening=[string,number,number];
type Layout={capacity:number;dealer:number;sb:number;bb:number;straddle:0|1};
type Move={id:string;user_id:string|null;display_name:string;street:string;action:string;chips:number};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const identifier=(v:unknown,prefix:string):v is string=>typeof v==='string'&&new RegExp('^'+prefix+'[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$').test(v);
function layout(raw:Record<string,unknown>,roster:Context['roster'],start:boolean):Layout{
 const capacity=raw.expected_capacity,dealer=start?raw.dealer_seat:raw.expected_dealer,sb=start?raw.sb_seat:raw.expected_sb,bb=start?raw.bb_seat:raw.expected_bb,straddle=start?raw.straddle:raw.expected_straddle;
 if(!n(capacity)||capacity<2||capacity>15||!n(dealer)||!n(sb)||!n(bb)||(straddle!==0&&straddle!==1))throw Error('Review the physical dealer and blind layout.');
 const check=validateHandStartLayout(capacity,roster.map(p=>({user_id:p[0],seat_number:p[1],display_name:p[3]})),{dealer_seat:dealer,sb_seat:sb,bb_seat:bb,straddle:!!straddle});
 if(!check.ok)throw Error(check.error);
 return {capacity,dealer,sb,bb,straddle};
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
 return {id:b.client_hand_id,previous:b.expected_hand_no,roster:ctx.roster,layout:layout(b,ctx.roster,true),opening:opening(b.opening_stacks,ctx.roster),predecessor:hasPrior?{hand:b.previous_hand_id as string,result:b.previous_result_id as string}:null};
}
export const offlineStartSQL=`
 INSERT INTO hands(id,game_id,hand_no,dealer_seat,sb_seat,bb_seat,straddle,board,pot_chips,mode)
 SELECT ?,?,?,?,?,?,?,'[]',0,'full' WHERE
 EXISTS(SELECT 1 FROM games WHERE id=? AND status='active' AND current_hand_no=? AND seats=?)
 AND NOT EXISTS(SELECT 1 FROM hands h WHERE h.game_id=? AND h.voided=0 AND NOT EXISTS(SELECT 1 FROM hand_results r WHERE r.hand_id=h.id))
 AND (SELECT COUNT(*) FROM game_players WHERE game_id=? AND seat_number IS NOT NULL AND buy_ins>0)=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
  SELECT 1 FROM game_players p WHERE p.game_id=? AND p.user_id=json_extract(j.value,'$[0]')
  AND p.seat_number=json_extract(j.value,'$[1]') AND p.buy_ins=json_extract(j.value,'$[2]') AND p.display_name=json_extract(j.value,'$[3]')))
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
 const pots=calculateHandPots(history,roster);
 if(pots.grossChips!==b.context.pot||!pots.pots.length||pots.pots.length!==b.choices.length)throw Error('Saved contestable pots changed.');
 const awards:ChipAward[]=pots.pots.map((p,i)=>{
  const names=b.choices[i].map(id=>roster.find(r=>r.user_id===id)!.display_name);
  if(names.some(x=>!p.eligible.includes(x)))throw Error('A folded or ineligible player cannot win this pot.');
  if(names.length===1)return {potIdx:i,winnerName:names[0],chips:p.chips,label:p.label};
  const split=distributeTiedPot(p,names,roster,l.dealer,l.capacity).map(x=>({winnerName:x.display_name,chips:x.chips}));
  return {potIdx:i,winnerName:split.map(x=>x.winnerName).join(', '),chips:p.chips,label:p.label,split_winners:split};
 });
 const openingRows=b.opening.map(p=>({display_name:roster.find(r=>r.user_id===p[0])!.display_name,seat_number:p[1],opening_chips:p[2]}));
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
  AND s.opening_chips=json_extract(j.value,'$[2]') AND s.display_name=p.display_name AND s.seat_number=p.seat_number))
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
export function verifyPriorOpening(game:string,b:ReturnType<typeof reviewedOfflineStart>,prior:PriorHand|null,stacks:PriorOpening[],history:PriorMove[]){
 const p=b.predecessor;
 if(!p||!prior||prior.game_id!==game||prior.hand_id!==p.hand||prior.result_id!==p.result||prior.hand_no!==b.previous||prior.mode!=='full'||prior.voided!==0||prior.result_pot!==prior.pot_chips||
  stacks.length!==b.roster.length||!b.roster.every(r=>stacks.some(s=>s.user_id===r[0]&&s.seat_number===r[1]&&s.display_name===r[3]))||
  history.some(a=>!stacks.some(s=>s.display_name===a.display_name&&(a.user_id===null||s.user_id===a.user_id))))throw Error('The previous confirmed hand or roster changed.');
 const result=revealHandPotAllocations({hole_cards:prior.hole_cards,pot_winners:undefined as ChipAward[]|undefined,uncalled_returns:undefined as {display_name:string;chips:number}[]|undefined});
 if(!result.pot_winners)throw Error('Previous result allocations are unavailable.');
 const audit=auditHandStacks(stacks,history,{pot_winners:result.pot_winners,uncalled_returns:result.uncalled_returns??[]},prior.dealer_seat,b.layout.capacity);
 if(audit.recorded_pot_chips!==prior.pot_chips||audit.unsettled_pot_chips!==0||!b.opening.every(o=>audit.stacks.some(s=>s.seat_number===o[1]&&s.closing_chips===o[2])))throw Error('Opening counts differ from the verified previous closing stacks. Reconcile chip changes first.');
 return {prior,stacks,history};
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
export function offlinePriorBindings(game:string,b:ReturnType<typeof reviewedOfflineStart>,e:ReturnType<typeof verifyPriorOpening>){
 const p=e.prior,h=p.hand_id;
 return [b.id,h,game,p.hand_no,p.dealer_seat,p.sb_seat,p.bb_seat,p.straddle,p.board,p.pot_chips,p.result_id,p.hole_cards,p.winner_name,p.winner_user_id,p.split_pot,
  h,game,e.stacks.length,JSON.stringify(e.stacks.map(s=>[s.user_id,s.display_name,s.seat_number,s.opening_chips])),h,game,
  h,game,e.history.length,JSON.stringify(e.history.map(a=>[a.id,a.user_id,a.display_name,a.street,a.action,a.chips,a.ordinal,a.created_at])),h,game,
  JSON.stringify({previous_hand_id:h,previous_result_id:p.result_id,opening:b.opening}),game];
}
