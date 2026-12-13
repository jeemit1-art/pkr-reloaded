
import {validateBettingAction,type BettingAction,type BettingHand} from './poker-betting-rules.ts';
import {auditHandStacks,type VerifiedOpeningStack} from './poker-stack-audit.ts';
import {validateHandStartLayout} from './hand-start-layout.ts';
export type Completion={ready:boolean;reason:string};
/** Read-only verification of a physically observed hand. No automated
 * winners, simulated actions or inferred chip/money values. */
export function reviewRecordedCompletion(capacity:number,hand:BettingHand,opening:VerifiedOpeningStack[],actions:BettingAction[]):Completion{
 const blocked=(reason:string):Completion=>({ready:false,reason});
 try{
  const layout=validateHandStartLayout(capacity,opening.map((p,i)=>({...p,user_id:String(i)})),{
   dealer_seat:hand.dealer_seat,sb_seat:hand.sb_seat??0,bb_seat:hand.bb_seat,straddle:!!hand.straddle});
  if(!layout.ok)return blocked(layout.error);
  const small=opening.find(p=>p.seat_number===hand.sb_seat)!,big=opening.find(p=>p.seat_number===hand.bb_seat)!;
  const posts=actions.filter(a=>a.action==='post'),straddles=actions.filter(a=>a.action==='straddle');
  if(posts.length!==2||!posts.some(a=>a.display_name===small.display_name&&a.street==='pre'&&a.chips>0)||!posts.some(a=>a.display_name===big.display_name&&a.street==='pre'&&a.chips>0)||straddles.length!==(hand.straddle?1:0))
   return blocked('Both opening blinds and any recorded straddle must be complete.');
  const audit=auditHandStacks(opening,actions,null,hand.dealer_seat,capacity);
  const folded=new Set(actions.filter(a=>a.action==='fold').map(a=>a.display_name));
  const allin=new Set(actions.filter(a=>a.action==='allin').map(a=>a.display_name));
  const live=audit.stacks.filter(p=>!folded.has(p.display_name));
  if(!live.length)return blocked('No recorded player remains eligible.');
  if(live.some(p=>p.closing_chips===0&&!allin.has(p.display_name)))
   return blocked('A zero-chip player has no explicit all-in record. Review short blinds or the recorded contribution before confirming winners.');
  if(!audit.recorded_pot_chips)return blocked('No recorded chips are available to allocate.');
  const last=actions[actions.length-1]?.street;
  if(!last||!['pre','flop','turn','river'].includes(last))return blocked('The recorded betting stage needs review.');
  // Ask the same betting validator whether the recorded street still
  // requires an observed action; the check probe is never written anywhere.
  const probe=validateBettingAction({seats:capacity,players:opening,hand,actions,proposed:{display_name:live[0].display_name,street:last,action:'check',chips:0}});
  if(!probe.ok&&probe.code!=='OUT_OF_TURN'&&probe.code!=='CHECK_NOT_ALLOWED')return blocked(probe.error);
  if(live.length===1)return {ready:true,reason:'One eligible player remains after recorded folds.'};
  const able=live.filter(p=>p.closing_chips>0&&!allin.has(p.display_name));
  if(!able.length)return {ready:true,reason:'All remaining players are recorded all-in.'};
  if(able.length===1){
   const contributions=opening.map(p=>({name:p.display_name,chips:actions.filter(a=>a.street===last&&a.display_name===p.display_name).reduce((s,a)=>s+a.chips,0)}));
   const amount=contributions.find(p=>p.name===able[0].display_name)!.chips;
   if(amount>=Math.max(...contributions.map(p=>p.chips)))return {ready:true,reason:'No further matched betting is possible; confirm the actual observed outcome.'};
  }
  if(probe.ok||probe.nextActor)return blocked('An observed action is still outstanding on the '+last+' street.');
  if(last!=='river')return blocked('Later betting streets have not been recorded. Record the completed physical hand first.');
  return {ready:true,reason:'The final betting street is complete.'};
 }catch(e){return blocked(e instanceof Error?e.message:'The recorded hand cannot be reconciled.');}
}
