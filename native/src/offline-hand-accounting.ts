import {readBlindTerms,sameBlindTerms,type BlindTerms} from './poker/hand-blind-terms.ts';

import {clockwiseSeats,validateBettingAction,type BettingAction} from './poker/poker-betting-rules.ts';
import {validateHandStartLayout} from './poker/hand-start-layout.ts';
import {reviewRecordedCompletion,type Completion} from './poker/recorded-hand-completion.ts';
import {calculateHandPots,distributeTiedPot} from './poker/poker-pot-accounting.ts';
import {auditHandStacks,type ChipAward} from './poker/poker-stack-audit.ts';
import type {HandJournal,Observation} from './offline-hand';
import type {NativeHand,StackBaseline} from './api';
import type {LiveDetail} from './host-records';
export type LocalLayout={capacity:number;dealer_seat:number;sb_seat:number;bb_seat:number;straddle:0|1}&Partial<BlindTerms>;
export type LocalOpening=[number,number];
type Move=[number,Observation['street'],Observation['action'],number];
export type StackEvidence={layout:LocalLayout;opening:LocalOpening[];history:Move[]};
export type LocalResult={id:string;choices:number[][]};
const n=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const name=(seat:number)=>'Seat '+seat;
const seats=(r:HandJournal)=>r.roster.map(p=>({user_id:p[0],display_name:name(p[1]),seat_number:p[1]}));
const moves=(r:HandJournal)=>[...(r.stack?.history??[]),...r.actions.map(a=>[a.seat,a.street,a.action,a.chips] as Move)].map(([seat,street,action,chips])=>({display_name:name(seat),street,action,chips}));
const opening=(r:HandJournal)=>r.stack!.opening.map(([seat,opening_chips])=>({display_name:name(seat),seat_number:seat,opening_chips}));
export const resultId=(v:unknown):v is string=>typeof v==='string'&&/^native-result-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function localLayout(r:HandJournal,capacity:number,dealer:number,straddle:0|1=0):LocalLayout{
 const ring=clockwiseSeats(capacity).filter(x=>r.roster.some(p=>p[1]===x)),at=ring.indexOf(dealer);
 if(at<0||ring.length<2)throw Error('Choose an occupied dealer seat.');
 const layout:LocalLayout={capacity,dealer_seat:dealer,sb_seat:ring[(at+(ring.length===2?0:1))%ring.length],bb_seat:ring[(at+(ring.length===2?1:2))%ring.length],straddle};
 const checked=validateHandStartLayout(capacity,seats(r),{...layout,straddle:!!straddle});
 if(!checked.ok)throw Error(checked.error);
 return layout;
}
export function validateStackEvidence(r:HandJournal){
 const s=r.stack;if(!s)return;
 const l=s.layout;
 if(r.mode!=='full'||!l||!n(l.capacity)||l.capacity<2||l.capacity>15||(l.straddle!==0&&l.straddle!==1))throw Error('Invalid local full-hand layout.');
 const terms=readBlindTerms(l);
 if(terms?.nominal_ante&&(!r.anteCapable||terms.nominal_ante_mode!=='big_blind_first'&&s.opening?.some(p=>p[1]<=terms.nominal_ante!)))throw Error('Equal per-player antes require each verified opening stack to exceed the ante.');
 if(r.start&&r.termsCapable&&!terms)throw Error('Confirm nominal blind amounts for the prepared hand.');
 const expected=localLayout(r,l.capacity,l.dealer_seat,l.straddle);
 if(l.sb_seat!==expected.sb_seat||l.bb_seat!==expected.bb_seat||r.start&&r.start.capacity!==l.capacity)throw Error('Physical dealer and blind seats changed.');
 if(!Array.isArray(s.opening)||s.opening.length!==r.roster.length||s.opening.some(x=>!Array.isArray(x)||x.length!==2||!r.roster.some(p=>p[1]===x[0])||!n(x[1])||x[1]<1||x[1]>1000000000)||new Set(s.opening.map(x=>x[0])).size!==s.opening.length)throw Error('Confirm every opening stack exactly once.');
 if(r.start?.continuation&&JSON.stringify(s.opening.slice().sort((a,b)=>a[0]-b[0]))!==JSON.stringify(r.start.continuation.opening.slice().sort((a,b)=>a[0]-b[0])))throw Error('Physical counts differ from the previous closing stacks. Reconnect to reconcile entries or chip changes before continuing.');
 if(!Array.isArray(s.history)||s.history.length!==r.base.count||s.history.some(x=>!Array.isArray(x)||x.length!==4||!r.roster.some(p=>p[1]===x[0])||!['pre','flop','turn','river'].includes(x[1])||!['ante','bbante','post','straddle','fold','check','call','bet','raise','allin'].includes(x[2])||!n(x[3])||(['fold','check'].includes(x[2])?x[3]!==0:x[3]===0))||s.history.reduce((sum,x)=>sum+x[3],0)!==r.base.pot)throw Error('Opening stack evidence does not match the original hand.');
 if((s.history[s.history.length-1]?.[1]??'pre')!==r.base.street)throw Error('Opening stack history street mismatch.');
 auditHandStacks(opening(r),moves(r),null,l.dealer_seat,l.capacity);
}
export function withVerifiedStacks(r:HandJournal,g:LiveDetail,h:NativeHand,b:StackBaseline):HandJournal{
 if(!b.enabled||!b.confirmed||h.mode!=='full')return r;
 if(b.players.length!==r.roster.length||!r.roster.every(p=>b.players.some(x=>x.user_id===p[0]&&x.seat_number===p[1]&&x.display_name===g.players.find(q=>q.user_id===p[0])?.display_name)))throw Error('Saved opening stacks do not match the roster.');
 const layout:LocalLayout={capacity:g.seats,dealer_seat:h.dealer_seat,sb_seat:h.sb_seat,bb_seat:h.bb_seat,straddle:h.straddle===1?1:0,...(readBlindTerms(h)??{})};
 const history:Move[]=h.actions.map(a=>{
  const p=g.players.find(p=>p.user_id===a.user_id&&p.display_name===a.display_name)??(a.user_id===null?g.players.find(p=>p.display_name===a.display_name):undefined);
  if(!p?.seat_number||!r.roster.some(x=>x[0]===p.user_id&&x[1]===p.seat_number))throw Error('Original action identity is ambiguous.');
  return [p.seat_number,a.street as Observation['street'],a.action as Observation['action'],a.chips];
 });
 const next={...r,stack:{layout,opening:b.players.map(p=>[p.seat_number,p.opening_chips!] as LocalOpening).sort((a,b)=>a[0]-b[0]),history}};
 validateStackEvidence(next);return next;
}
export function checkMove(r:HandJournal,a:Observation){
 if(r.result||r.start&&!r.stack)throw Error('The local hand is not open for more actions.');
 if(!r.stack){if(a.action==='ante'||a.action==='bbante')throw Error('An ante requires verified opening counts and immutable terms.');return;}
 const l=r.stack.layout,prior=moves(r),proposed:BettingAction={display_name:name(a.seat),street:a.street,action:a.action,chips:a.chips};
 const decision=validateBettingAction({seats:l.capacity,players:opening(r),hand:l,actions:prior,proposed});
 if(!decision.ok)throw Error(decision.error);
 auditHandStacks(opening(r),[...prior,proposed],null,l.dealer_seat,l.capacity);
}
export function localAccounting(r:HandJournal){
 if(!r.stack)throw Error('Verified opening counts are unavailable.');
 const l=r.stack.layout,history=moves(r),s=opening(r);
 return {pots:calculateHandPots(history,s),audit:auditHandStacks(s,history,null,l.dealer_seat,l.capacity)};
}
export function localCompletion(r:HandJournal):Completion{
 if(!r.stack)return {ready:false,reason:'Verified opening counts are required.'};
 return reviewRecordedCompletion(r.stack.layout.capacity,r.stack.layout,opening(r),moves(r));
}
export function resultAccounting(r:HandJournal,choices:number[][]){
 if(!r.stack)throw Error('Full-hand opening counts are required.');
 const {pots}=localAccounting(r),l=r.stack.layout,s=seats(r);
 if(!pots.pots.length||choices.length!==pots.pots.length)throw Error('Select actual winners for every contested pot.');
 const awards:ChipAward[]=pots.pots.map((p,i)=>{
  const names=choices[i].map(name);
  if(!names.length||new Set(names).size!==names.length||names.some(x=>!p.eligible.includes(x)))throw Error('Only eligible seats can win a pot.');
  if(names.length===1)return {potIdx:i,winnerName:names[0],chips:p.chips,label:p.label};
  const split=distributeTiedPot(p,names,s,l.dealer_seat,l.capacity).map(x=>({winnerName:x.display_name,chips:x.chips}));
  return {potIdx:i,winnerName:split.map(x=>x.winnerName).join(', '),chips:p.chips,label:p.label,split_winners:split};
 });
 const result={pot_winners:awards,uncalled_returns:pots.uncalledReturns};
 return {result,audit:auditHandStacks(opening(r),moves(r),result,l.dealer_seat,l.capacity)};
}
export function confirmedEvidence(r:HandJournal,g:LiveDetail,h:NativeHand,b:StackBaseline){
 if(!r.stack)return;
 const l=r.stack.layout;
 if(r.start&&r.stage&&h.tournament_stage!==r.stage.after[1])throw Error('Saved tournament hand stage differs from the observed stage.');
 if(!sameBlindTerms(h,l)||g.seats!==l.capacity||h.dealer_seat!==l.dealer_seat||h.sb_seat!==l.sb_seat||h.bb_seat!==l.bb_seat||(h.straddle??0)!==l.straddle||!b.enabled||!b.confirmed||b.players.length!==r.roster.length||!r.roster.every(p=>b.players.some(x=>x.user_id===p[0]&&x.seat_number===p[1]&&x.display_name===g.players.find(q=>q.user_id===p[0])?.display_name&&x.opening_chips===r.stack!.opening.find(o=>o[0]===p[1])?.[1])))throw Error('Saved hand layout or opening chips changed.');
}
export function resultMatches(r:HandJournal,g:LiveDetail,h:NativeHand){
 if(!r.result||!h.result||h.result.id!==r.result.id)return false;
 const {result}=resultAccounting(r,r.result.choices);
 const actual=(seatName:string)=>{const p=r.roster.find(p=>name(p[1])===seatName),player=g.players.find(x=>x.user_id===p?.[0]);if(!player)throw Error('Winner seat no longer matches.');return player.display_name;};
 const awards=result.pot_winners.map(p=>{const split=p.split_winners?.map(w=>({winnerName:actual(w.winnerName),chips:w.chips}));return {potIdx:p.potIdx,winnerName:split?split.map(w=>w.winnerName).join(', '):actual(p.winnerName),chips:p.chips,label:p.label,...(split?{split_winners:split}:{})};});
 const refunds=(result.uncalled_returns??[]).map(x=>({display_name:actual(x.display_name),chips:x.chips}));
 return h.result.winner_name===awards.map(p=>p.winnerName).join(', ')&&h.result.pot_chips===h.pot_chips&&JSON.stringify(h.result.pot_winners)===JSON.stringify(awards)&&JSON.stringify(h.result.uncalled_returns??[])===JSON.stringify(refunds);
}
