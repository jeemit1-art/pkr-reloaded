import {readBlindTerms,expectedAnte,deadAnte} from './hand-blind-terms.ts';
/**
 * Server-side no-limit hold'em betting validation for complete, seated full hands.
 * Amounts are INCREMENTAL chips contributed by each action, matching hand_actions.
 *
 * This deliberately does not infer remaining player stacks. A persisted chip-stack
 * ledger is required before maximum-stack / true all-in verification is possible.
 */
export interface BettingSeat { display_name:string; seat_number:number; opening_chips?:number }
export interface BettingHand {
  dealer_seat:number; sb_seat:number|null; bb_seat:number; straddle?:number|boolean|null;
  /** Optional immutable nominal blind evidence, never inferred from a short post. */
  nominal_small_blind?:number|null; nominal_big_blind?:number|null; nominal_ante?:number|null; nominal_ante_mode?:'big_blind_first'|'individual'|null
}
export interface BettingAction {
  display_name:string; street:string; action:string; chips:number
}
export interface BettingRequest {
  seats:number; players:BettingSeat[]; hand:BettingHand;
  actions:BettingAction[]; proposed:BettingAction;
}
export type BettingDecision =
  | {ok:true; nextActor:string|null; toCall:number; minimumRaise:number; lastFullRaise:number}
  | {ok:false; code:string; error:string; nextActor?:string|null; toCall?:number; minimumRaise?:number};

const STREETS=['pre','flop','turn','river'] as const;
const AGGRESSIVE=new Set(['bet','raise','allin']);
const VOLUNTARY=new Set(['fold','check','call','bet','raise','allin']);
const MAX_PLAYERS=50;
function invalid(code:string,error:string, extra:Record<string,unknown>={}):BettingDecision{
  return {ok:false,code,error,...extra};
}

export function clockwiseSeats(count:number):number[]{
  if(!Number.isSafeInteger(count)||count<2||count>MAX_PLAYERS)throw Error('Invalid table size');
  const left=Math.ceil((count-2)/2),right=Math.floor((count-2)/2);
  const order=[1];
  for(let i=0;i<right;i++)order.push(left+3+i);
  order.push(left+2);
  for(let i=left-1;i>=0;i--)order.push(2+i);
  return order;
}

export function validateBettingAction(req:BettingRequest):BettingDecision{
  const {seats,players,hand,actions,proposed}=req;
  if(!Array.isArray(players)||players.length<2||players.length>MAX_PLAYERS||
    !Array.isArray(actions)||actions.length>4000)
    return invalid('BETTING_STATE_UNAVAILABLE','A complete active player roster is required.');
  let order:number[];
  try {order=clockwiseSeats(seats);} catch {
    return invalid('BETTING_STATE_UNAVAILABLE','Invalid table capacity.');
  }
  const seatsSeen=new Set<number>(),names=new Set<string>();
  for(const player of players){
    const normalized=player.display_name?.toLowerCase().trim();
    if(!normalized||!Number.isSafeInteger(player.seat_number)||
      !order.includes(player.seat_number)||seatsSeen.has(player.seat_number)||names.has(normalized))
      return invalid('BETTING_STATE_UNAVAILABLE','Player seats or names are ambiguous.');
    seatsSeen.add(player.seat_number);names.add(normalized);
  }
  const playerMap=new Map(players.map(p=>[p.display_name,p]));
  const verified=players.every(p=>Number.isSafeInteger(p.opening_chips)&&p.opening_chips!>0);
  const spent=new Map(players.map(p=>[p.display_name,0]));
  if(verified){
    for(const a of actions){
      if(!spent.has(a.display_name)||!Number.isSafeInteger(a.chips)||a.chips<0)
        return invalid('HAND_HISTORY_INVALID','Invalid recorded chip contribution.');
      const total=spent.get(a.display_name)!+a.chips;
      if(!Number.isSafeInteger(total)||total>playerMap.get(a.display_name)!.opening_chips!)
        return invalid('STACK_LIMIT_CONFLICT','Recorded contributions exceed the verified opening stack.');
      spent.set(a.display_name,total);
    }
    const remaining=playerMap.get(proposed.display_name)?.opening_chips;
    if(remaining!==undefined){
      const available=remaining-(spent.get(proposed.display_name)??0);
      if(proposed.chips>available||(proposed.action==='allin'&&proposed.chips!==available))
        return invalid('STACK_LIMIT_CONFLICT','Record only the remaining physical chips; an all-in must exhaust the verified stack.');
    }
  }
  const ring=order.filter(seat=>seatsSeen.has(seat));
  const occupied=(seat:number|null|undefined)=>Number.isSafeInteger(seat)&&
    ring.includes(seat as number);
  if(!occupied(hand.dealer_seat)||!occupied(hand.sb_seat)||!occupied(hand.bb_seat))
    return invalid('BETTING_STATE_UNAVAILABLE','Dealer and both blinds must be seated.');
  const incomingIndex=STREETS.indexOf(proposed.street as typeof STREETS[number]);
  if(incomingIndex<0||!VOLUNTARY.has(proposed.action)&&
    proposed.action!=='post'&&proposed.action!=='straddle'&&!deadAnte(proposed.action))
    return invalid('INVALID_BETTING_ACTION','Invalid street or action.');
  if(!Number.isSafeInteger(proposed.chips)||proposed.chips<0||
    !playerMap.has(proposed.display_name))
    return invalid('INVALID_BETTING_ACTION','Player or chip amount is invalid.');

  let previousIndex=0;
  for(const action of actions){
    const index=STREETS.indexOf(action.street as typeof STREETS[number]);
    if(index<0||index<previousIndex||!playerMap.has(action.display_name)||
       !Number.isSafeInteger(action.chips)||action.chips<0)
      return invalid('HAND_HISTORY_INVALID','Recorded action order or player identity is inconsistent.');
    previousIndex=index;
  }
  if(incomingIndex<previousIndex)
    return invalid('STREET_OUT_OF_ORDER','Cannot record an action on an earlier street.');
  if(incomingIndex>previousIndex+1)
    return invalid('STREET_OUT_OF_ORDER','Complete the streets in sequence.');
  const lastStreet=STREETS[previousIndex];

  const bigBlindName=players.find(p=>p.seat_number===hand.bb_seat)?.display_name;
  const smallBlindName=players.find(p=>p.seat_number===hand.sb_seat)?.display_name;
  const straddleSeat=ring[(ring.indexOf(hand.bb_seat)+1)%ring.length];
  const straddlerName=players.find(p=>p.seat_number===straddleSeat)?.display_name;
  const bbPost=actions.find(a=>a.street==='pre'&&a.action==='post'&&a.display_name===bigBlindName);
  const sbPost=actions.find(a=>a.street==='pre'&&a.action==='post'&&a.display_name===smallBlindName);
  const recordedStraddle=actions.find(a=>a.street==='pre'&&a.action==='straddle');
  let terms:ReturnType<typeof readBlindTerms>;
  try{terms=readBlindTerms(hand)}catch(e){return invalid('INVALID_BLIND',e instanceof Error?e.message:'Invalid recorded blind amounts.');}
  const nominal=terms?.nominal_big_blind??null;
  // Ante amounts are dead contributions. Explicit BB-first reserves the
  // full live big blind (or its actual short post), then caps its ante.
  const ante=terms?.nominal_ante??0,bbAnte=terms?.nominal_ante_mode==='big_blind_first',anteAction=bbAnte?'bbante':'ante',antePosts=actions.filter(a=>deadAnte(a.action));
  const expected=new Map(players.map(p=>[p.display_name,verified?expectedAnte(terms,p.seat_number,hand.bb_seat,p.opening_chips!):0]));
  const required=[...expected].filter(([,amount])=>amount>0);
  if(ante||antePosts.length||deadAnte(proposed.action)){
    if(!ante||!verified)
      return invalid('ANTE_REVIEW_REQUIRED','Ante terms require verified positive opening stacks.');
    const firstOther=actions.findIndex(a=>!deadAnte(a.action));
    if(antePosts.some(a=>a.action!==anteAction||a.street!=='pre'||a.chips<1||a.chips!==expected.get(a.display_name))||
      new Set(antePosts.map(a=>a.display_name)).size!==antePosts.length||
      firstOther>=0&&(firstOther!==antePosts.length||antePosts.length!==required.length))
      return invalid('INVALID_ANTE','Record the agreed actual ante once for each required payer before blinds.');
    if(deadAnte(proposed.action)){
      if(proposed.action!==anteAction||proposed.street!=='pre'||firstOther>=0||antePosts.some(a=>a.display_name===proposed.display_name)||proposed.chips<1||proposed.chips!==expected.get(proposed.display_name))
        return invalid('INVALID_ANTE','Record the exact observed ante for the designated payer before blinds.');
      return {ok:true,nextActor:null,toCall:0,minimumRaise:terms!.nominal_big_blind,lastFullRaise:terms!.nominal_big_blind};
    }
    if(antePosts.length!==required.length)return invalid('HAND_ANTES_INCOMPLETE','Record each required observed ante before blinds and betting.');
  }
  const forcedAmount=(name:string,amount:number)=>verified?Math.min(amount,playerMap.get(name)!.opening_chips!-(expected.get(name)??0)):amount;
  if(terms&&((sbPost&&sbPost.chips!==forcedAmount(smallBlindName!,terms.nominal_small_blind))||
    (bbPost&&bbPost.chips!==forcedAmount(bigBlindName!,terms.nominal_big_blind))||
    (recordedStraddle&&recordedStraddle.chips!==2*terms.nominal_big_blind)))
    return invalid('INVALID_BLIND','Recorded blind posts do not match the immutable hand terms.');
  // An individual ante may exhaust a designated blind. Zero-chip posts are
  // never invented; the verified ante and immutable terms prove that nothing
  // remains to post. The nominal preflop reference remains unchanged.
  const sbSatisfied=!!sbPost||!!(terms&&verified&&forcedAmount(smallBlindName!,terms.nominal_small_blind)===0);
  const bbSatisfied=!!bbPost||!!(terms&&verified&&forcedAmount(bigBlindName!,terms.nominal_big_blind)===0);
  const bigBlind=nominal??bbPost?.chips??0;
  const currentPost=actions.filter(a=>a.street==='pre'&&(a.action==='post'||a.action==='straddle'));
  const baseRaise=Math.max(1,bigBlind);
  // If the posted big blind uses all of its stack, the post alone cannot
  // establish the nominal blind for a multiway side pot. Do not guess.
  const uncertainBigBlind=verified&&!!bbPost&&!nominal&&bbPost.chips===playerMap.get(bigBlindName!)?.opening_chips;
  const status=(street:string)=>{
    const contrib=new Map(players.map(p=>[p.display_name,0]));
    const folded=new Set<string>(),allIn=new Set<string>(),acted=new Set<string>();
    // The level faced when a player last acted is required for cumulative
    // short all-ins (2026 Poker TDA Rule 49). The old 'acted' flag alone
    // incorrectly blocked raising after two short all-ins combine into a full raise.
    const lastActedBet=new Map<string,number>();
    // A live straddle becomes the opening blind: a full preflop raise must
    // increase the straddle by at least the straddled amount (e.g. 4 -> 8).
    const straddlePost=currentPost.filter(a=>a.action==='straddle').slice(-1)[0];
    let bet=street==='pre'&&bbSatisfied?(nominal??0):0,lastFullRaise=street==='pre' ?
      Math.max(baseRaise,straddlePost?.chips||0):baseRaise,lastActor:string|null=null;
    const streetActions=actions.filter(a=>a.street===street);
    const paid=new Map(players.map(p=>[p.display_name,0]));
    for(const action of actions){
      if(STREETS.indexOf(action.street as typeof STREETS[number])>STREETS.indexOf(street as typeof STREETS[number]))break;
      if(action.action==='fold')folded.add(action.display_name);
      if(action.action==='allin')allIn.add(action.display_name);
      if(verified){
        const total=paid.get(action.display_name)!+action.chips;
        paid.set(action.display_name,total);
        if(total===playerMap.get(action.display_name)!.opening_chips)allIn.add(action.display_name);
      }
    }
    for(const action of streetActions){
      if(deadAnte(action.action))continue;
      const name=action.display_name;
      const previous=contrib.get(name)||0;
      const raisedTo=previous+action.chips;
      if(!Number.isSafeInteger(raisedTo))
        return {invalid:true,next:null,contrib,folded,allIn,acted,bet,lastFullRaise,lastActor};
      contrib.set(name,raisedTo);
      if(!VOLUNTARY.has(action.action)){
        bet=Math.max(bet,raisedTo);
        if(street==='pre'&&nominal&&action.action==='post'&&name===bigBlindName)bet=Math.max(bet,nominal);
        continue;
      }
      lastActor=name;
      const increase=raisedTo-bet;
      const fullRaise=increase>0&&
        (action.action==='bet'||action.action==='raise'||
         (action.action==='allin'&&increase>=lastFullRaise));
      if(fullRaise){
        lastFullRaise=increase;
        acted.clear();
      }
      acted.add(name);
      bet=Math.max(bet,raisedTo);
      lastActedBet.set(name,bet);
    }
    const live=players.filter(p=>!folded.has(p.display_name));
    const able=live.filter(p=>!allIn.has(p.display_name));
    let next:string|null=null;
    if(verified&&live.length>1&&able.length===1){
      // With nobody else able to wager, only an actual unmatched live
      // contribution requires a response. No phantom check or side bet.
      const only=able[0].display_name;
      const liveBet=Math.max(...live.map(p=>contrib.get(p.display_name)??0));
      bet=liveBet;
      if((contrib.get(only)??0)<liveBet)next=only;
    }else if(live.length>1&&able.length){
      const start=lastActor?playerMap.get(lastActor)?.seat_number:
        street==='pre'?
          (currentPost.filter(a=>a.action==='straddle').slice(-1)[0] &&
           playerMap.get(currentPost.filter(a=>a.action==='straddle').slice(-1)[0].display_name)?.seat_number || hand.bb_seat):
          hand.dealer_seat;
      const index=ring.indexOf(start||hand.bb_seat);
      for(let step=1;step<=ring.length;step++){
        const seat=ring[(index+step)%ring.length];
        const player=able.find(p=>p.seat_number===seat);
        if(player&&(!acted.has(player.display_name)|| (contrib.get(player.display_name)||0)<bet)){
          next=player.display_name;break;
        }
      }
    }
    return {invalid:false,next,contrib,folded,allIn,acted,bet,lastFullRaise,lastActor,lastActedBet,ableCount:able.length};
  };

  if(proposed.action==='post'||proposed.action==='straddle'){
    if(proposed.street!=='pre'||previousIndex>0||actions.some(a=>VOLUNTARY.has(a.action)))
      return invalid('INVALID_BLIND','Blinds and straddles must be posted before betting.');
    const seat=playerMap.get(proposed.display_name)!.seat_number;
    if(proposed.action==='post'&&seat!==hand.sb_seat&&seat!==hand.bb_seat)
      return invalid('INVALID_BLIND','Only the designated small or big blind may post.');
    if(proposed.action==='straddle'&&(!hand.straddle||seat!==straddleSeat||ring.length<3))
      return invalid('INVALID_BLIND','Only the next seat after the big blind may straddle.');
    if(proposed.action==='straddle'&&(!sbSatisfied||!bbSatisfied))
      return invalid('HAND_BLINDS_INCOMPLETE','Post both blinds before the straddle.');
    if(actions.some(a=>a.street==='pre'&&a.display_name===proposed.display_name&&
      (a.action==='post'||a.action==='straddle')))
      return invalid('INVALID_BLIND','The blind or straddle is already recorded.');
    if(proposed.chips<=0)
      return invalid('INVALID_BLIND','Posted chips must be positive.');
    if(terms){
      const expected=proposed.action==='straddle'?2*terms.nominal_big_blind:
        forcedAmount(proposed.display_name,seat===hand.sb_seat?terms.nominal_small_blind:terms.nominal_big_blind);
      if(proposed.chips!==expected)return invalid('INVALID_BLIND','Record the agreed blind, capped by the verified opening stack. A selected straddle must be posted in full.');
    }
    return {ok:true,nextActor:null,toCall:0,minimumRaise:baseRaise,lastFullRaise:baseRaise};
  }

  if(!sbSatisfied||!bbSatisfied)
    return invalid('HAND_BLINDS_INCOMPLETE','Post both blinds before recording betting actions.');
  if(hand.straddle&&(!recordedStraddle||recordedStraddle.display_name!==straddlerName))
    return invalid('HAND_BLINDS_INCOMPLETE','Post the nominated UTG straddle before betting.');
  if(incomingIndex>previousIndex){
    const prior=status(lastStreet);
    if(prior.invalid)return invalid('HAND_HISTORY_INVALID','Recorded chip totals exceed safe integer precision.');
    if(prior.next)
      return invalid('BETTING_ROUND_INCOMPLETE','The previous betting round is not complete.',
        {nextActor:prior.next});
  }

  const current=status(proposed.street);
  if(current.invalid)return invalid('HAND_HISTORY_INVALID','Recorded chip totals exceed safe integer precision.');
  if(uncertainBigBlind&&current.ableCount!>1)
    return invalid('BLIND_LEVEL_REQUIRED','The exhausted big blind needs a verified nominal blind before multiway betting can continue.');
  const name=proposed.display_name;
  const currentContribution=current.contrib.get(name)||0;
  const toCall=Math.max(0,current.bet-currentContribution);
  if(current.next!==name)
    return invalid('OUT_OF_TURN',current.next?
      'It is '+current.next+"'s turn to act.":'This betting round is complete.',
      {nextActor:current.next,toCall});
  const total=currentContribution+proposed.chips;
  if(!Number.isSafeInteger(total))
    return invalid('INVALID_BETTING_ACTION','Chip total is too large.');
  if(proposed.action==='check'&&toCall!==0)
    return invalid('CHECK_NOT_ALLOWED','Cannot check when chips are owed.',{toCall});
  if(proposed.action==='call'&&toCall!==proposed.chips)
    return invalid('INVALID_CALL','A call must match the exact amount owed; use All-in for a short call.',
      {toCall});
  if(proposed.action==='bet'&&current.bet>0&&
    !(toCall===0&&
      (playerMap.get(name)?.seat_number===hand.bb_seat||
       (hand.straddle&&currentPost.some(a=>a.action==='straddle'&&a.display_name===name)))))
    return invalid('BET_NOT_ALLOWED','Use Raise when there is already a wager.');
  if(proposed.action==='raise'&&total<=current.bet)
    return invalid('RAISE_NOT_ALLOWED','A raise must increase the amount to call.');
  const increases=AGGRESSIVE.has(proposed.action)&&total>current.bet;
  if(verified&&current.ableCount===1&&increases)
    return invalid('NO_CONTESTABLE_BET','Only the outstanding matched contribution can be recorded; no other player can contest a new wager.');
  if(increases&&current.acted.has(name)&&
     current.bet-(current.lastActedBet.get(name)||0)<current.lastFullRaise)
    return invalid('ACTION_NOT_REOPENED','The increase faced since your last action is less than a full raise.');
  const minimumRaise=Math.max(baseRaise,current.lastFullRaise);
  if((proposed.action==='raise'||proposed.action==='bet') &&
     total-current.bet<minimumRaise)
    return invalid('RAISE_TOO_SMALL','Minimum full raise is '+minimumRaise+' chips.',
      {minimumRaise,toCall});
  if(proposed.action==='allin'&&proposed.chips===0)
    return invalid('INVALID_BETTING_ACTION','All-in chips must be positive.');
  return {ok:true,nextActor:current.next,toCall,minimumRaise,
    lastFullRaise:current.lastFullRaise};
}
